//! 网易云音乐直连协议（weapi / eapi）。

mod crypto;
mod parse;

use std::{collections::HashMap, time::Duration};

use async_trait::async_trait;
use parking_lot::RwLock;
use provider_core::{
    AudioQuality, AuthAccount, HomeFeed, LyricDocument, MusicProvider, Platform, Playlist,
    ProviderError, ProviderSession, QrLoginSession, QrLoginStatus, SearchResult, StreamInfo, Track,
    lyrics::{merge_translation, parse_lrc, parse_yrc},
};
use qrcode::QrCode;
use reqwest::{Client, Response, header};
use serde_json::{Value, json};
use tokio::{
    sync::Mutex,
    time::{Instant, sleep_until},
};

const BASE: &str = "https://music.163.com";
const EAPI_ORIGIN: &str = "https://interface3.music.163.com";
const USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
const REFERER: &str = "https://music.163.com/";
const ORIGIN: &str = "https://music.163.com";
const MAX_TRACKS: usize = 1000;
const DETAIL_BATCH: usize = 400;

pub struct NeteaseProvider {
    client: Client,
    next_request: Mutex<Instant>,
    session: RwLock<ProviderSession>,
}

impl Default for NeteaseProvider {
    fn default() -> Self {
        Self {
            client: Client::new(),
            next_request: Mutex::new(Instant::now()),
            session: RwLock::default(),
        }
    }
}

fn is_logged_in(cookie: &str) -> bool {
    crypto::cookie_value(cookie, "MUSIC_U").is_some()
}

fn weapi_body(payload: Value, cookie: &str) -> String {
    let mut payload = payload;
    if let Value::Object(map) = &mut payload {
        map.insert(
            "csrf_token".to_owned(),
            Value::String(crypto::csrf_token(cookie)),
        );
    }
    crypto::weapi(&payload.to_string())
}

fn check_code(value: &Value) -> Result<(), ProviderError> {
    match value.get("code").and_then(Value::as_i64).unwrap_or(200) {
        200 => Ok(()),
        301 => Err(ProviderError::NotLoggedIn),
        429 | 405 | -462 => Err(ProviderError::RateLimited),
        _ => Err(ProviderError::Parse),
    }
}

fn qr_image_data_url(content: &str) -> Result<String, ProviderError> {
    use base64::{Engine, engine::general_purpose::STANDARD};
    let code = QrCode::new(content.as_bytes()).map_err(|_| ProviderError::Parse)?;
    let svg = code
        .render::<qrcode::render::svg::Color>()
        .min_dimensions(240, 240)
        .quiet_zone(true)
        .build();
    Ok(format!(
        "data:image/svg+xml;base64,{}",
        STANDARD.encode(svg)
    ))
}

impl NeteaseProvider {
    pub fn new() -> Result<Self, ProviderError> {
        let client = Client::builder()
            .build()
            .map_err(|_| ProviderError::Network)?;
        Ok(Self {
            client,
            next_request: Mutex::new(Instant::now()),
            session: RwLock::default(),
        })
    }

    pub async fn client(&self) -> &Client {
        let mut next = self.next_request.lock().await;
        sleep_until(*next).await;
        *next = Instant::now() + Duration::from_millis(350);
        &self.client
    }

    pub fn load_session(&self, cookie: String, account: AuthAccount) {
        *self.session.write() = ProviderSession {
            cookie: Some(cookie),
            account: Some(account),
        };
    }

    fn cookie(&self) -> String {
        crypto::normalize_cookie(self.session.read().cookie.as_deref().unwrap_or_default())
    }

    async fn post_form(
        &self,
        url: &str,
        body: String,
        cookie: &str,
    ) -> Result<Response, ProviderError> {
        let mut req = self
            .client()
            .await
            .post(url)
            .header(header::USER_AGENT, USER_AGENT)
            .header(header::REFERER, REFERER)
            .header(header::ORIGIN, ORIGIN)
            .header(header::CONTENT_TYPE, "application/x-www-form-urlencoded");
        if !cookie.is_empty() {
            req = req.header(header::COOKIE, cookie);
        }
        let response = req
            .body(body)
            .send()
            .await
            .map_err(|_| ProviderError::Network)?;
        match response.status().as_u16() {
            200..=299 => Ok(response),
            429 => Err(ProviderError::RateLimited),
            _ => Err(ProviderError::Network),
        }
    }

    async fn weapi(&self, path: &str, payload: Value) -> Result<Value, ProviderError> {
        let cookie = self.cookie();
        self.weapi_with_cookie(path, payload, &cookie).await
    }

    async fn weapi_with_cookie(
        &self,
        path: &str,
        payload: Value,
        cookie: &str,
    ) -> Result<Value, ProviderError> {
        let body = weapi_body(payload, cookie);
        let url = format!("{BASE}{path}");
        let response = self.post_form(&url, body, cookie).await?;
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        Ok(value)
    }

    async fn eapi(&self, url: &str, path: &str, payload: Value) -> Result<Value, ProviderError> {
        let cookie = self.cookie();
        let body = crypto::eapi(path, &payload.to_string());
        let response = self.post_form(url, body, &cookie).await?;
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        Ok(value)
    }

    async fn fetch_account(&self, cookie: &str) -> Result<AuthAccount, ProviderError> {
        let value = self
            .weapi_with_cookie("/weapi/nuser/account/get", json!({}), cookie)
            .await
            .map_err(|error| match error {
                ProviderError::NotLoggedIn => ProviderError::InvalidCookie,
                other => other,
            })?;
        parse::account(&value).ok_or(ProviderError::InvalidCookie)
    }

    async fn collect(&self, path: &str, payload: Value, keys: &[&str]) -> Vec<Value> {
        match self.weapi(path, payload).await {
            Ok(value) => parse::array_at(&value, keys),
            Err(_) => Vec::new(),
        }
    }

    async fn song_detail(&self, ids: &[String]) -> Result<Vec<Track>, ProviderError> {
        let mut tracks = Vec::with_capacity(ids.len());
        for batch in ids.chunks(DETAIL_BATCH) {
            let slots: Vec<Value> = batch.iter().map(|id| json!({ "id": id })).collect();
            let slots = serde_json::to_string(&slots).map_err(|_| ProviderError::Parse)?;
            let value = self
                .weapi(
                    "/weapi/v3/song/detail",
                    json!({ "c": slots, "ids": format!("[{}]", batch.join(",")) }),
                )
                .await?;
            tracks.extend(parse::tracks(&parse::array_at(&value, &["songs"])));
        }
        Ok(tracks)
    }
}

#[async_trait]
impl MusicProvider for NeteaseProvider {
    fn platform(&self) -> Platform {
        Platform::Netease
    }

    async fn restore_cookie(&self, cookie: &str) -> Result<Option<AuthAccount>, ProviderError> {
        self.session.write().restore_cookie(cookie)
    }

    fn export_cookie(&self) -> Option<String> {
        self.session.read().cookie.clone()
    }

    fn current_account(&self) -> Option<AuthAccount> {
        self.session.read().account.clone()
    }

    fn logout(&self) {
        *self.session.write() = ProviderSession::default();
    }

    async fn start_qr_login(&self) -> Result<QrLoginSession, ProviderError> {
        let response = self
            .post_form(
                &format!("{BASE}/api/login/qrcode/unikey?type=1"),
                String::new(),
                "",
            )
            .await?;
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        let key = parse::text(&value, "unikey").ok_or(ProviderError::Parse)?;
        let qr_url = format!("https://music.163.com/login?codekey={key}");
        Ok(QrLoginSession {
            platform: Platform::Netease,
            key,
            qr_image_data_url: qr_image_data_url(&qr_url)?,
            qr_url,
        })
    }

    async fn poll_qr_login(&self, key: &str) -> Result<QrLoginStatus, ProviderError> {
        let cookie = self.cookie();
        let url = format!(
            "{BASE}/api/login/qrcode/client/login?key={}&type=1",
            urlencoding::encode(key)
        );
        let response = self.post_form(&url, String::new(), "").await?;
        let set_cookies: Vec<String> = response
            .headers()
            .get_all(header::SET_COOKIE)
            .iter()
            .filter_map(|raw| raw.to_str().ok().map(str::to_owned))
            .collect();
        let value: Value = response.json().await.map_err(|_| ProviderError::Parse)?;
        match value.get("code").and_then(Value::as_i64) {
            Some(800) => Ok(QrLoginStatus::Expired),
            Some(801) => Ok(QrLoginStatus::Waiting),
            Some(802) => Ok(QrLoginStatus::Scanned {
                nickname: parse::text(&value, "nickname"),
            }),
            Some(803) => {
                let additions = set_cookies
                    .iter()
                    .filter_map(|raw| crypto::parse_set_cookie(raw))
                    .map(|(name, value)| format!("{name}={value}"))
                    .collect::<Vec<_>>()
                    .join("; ");
                let merged = crypto::merge_cookie(&cookie, &additions);
                if !is_logged_in(&merged) {
                    return Err(ProviderError::InvalidCookie);
                }
                let account = self.fetch_account(&merged).await?;
                self.load_session(merged, account.clone());
                Ok(QrLoginStatus::Confirmed(account))
            }
            _ => Err(ProviderError::Parse),
        }
    }

    async fn login_with_cookie(&self, cookie: &str) -> Result<AuthAccount, ProviderError> {
        ProviderSession::validate_cookie(cookie)?;
        let cookie = crypto::normalize_cookie(cookie);
        if !is_logged_in(&cookie) {
            return Err(ProviderError::InvalidCookie);
        }
        let account = self.fetch_account(&cookie).await?;
        self.load_session(cookie, account.clone());
        Ok(account)
    }

    async fn home_feed(&self) -> Result<HomeFeed, ProviderError> {
        let daily_tracks = if is_logged_in(&self.cookie()) {
            let daily = self
                .collect(
                    "/weapi/v3/discovery/recommend/songs",
                    json!({}),
                    &["data", "dailySongs"],
                )
                .await;
            parse::tracks(&daily)
        } else {
            Vec::new()
        };
        Ok(HomeFeed {
            platform: Platform::Netease,
            daily_tracks,
            everyone_listening: parse::tracks(
                &self
                    .collect("/weapi/personalized/newsong", json!({ "limit": 20 }), &["result"])
                    .await,
            ),
            recommended_playlists: parse::playlists(
                &self
                    .collect(
                        "/weapi/personalized/playlist",
                        json!({ "limit": 12, "offset": 0, "total": true }),
                        &["result"],
                    )
                    .await,
            ),
            charts: parse::playlists(
                &self
                    .collect("/weapi/toplist", json!({}), &["list"])
                    .await,
            ),
        })
    }

    async fn user_playlists(&self) -> Result<Vec<Playlist>, ProviderError> {
        let uid = self
            .session
            .read()
            .account
            .as_ref()
            .map(|account| account.uid.clone())
            .ok_or(ProviderError::NotLoggedIn)?;
        let value = self
            .weapi(
                "/weapi/user/playlist",
                json!({ "uid": uid, "limit": 100, "offset": 0, "includeVideo": true }),
            )
            .await?;
        Ok(parse::playlists(&parse::array_at(&value, &["playlist"])))
    }

    async fn playlist_detail(
        &self,
        raw_id: &str,
    ) -> Result<(Playlist, Vec<Track>), ProviderError> {
        let value = self
            .weapi(
                "/weapi/v6/playlist/detail",
                json!({ "id": raw_id, "n": 1000, "s": 0 }),
            )
            .await?;
        let node = value.get("playlist").ok_or(ProviderError::Parse)?;
        let playlist = parse::playlist(node).ok_or(ProviderError::Parse)?;
        let mut tracks = parse::tracks(&parse::array_at(node, &["tracks"]));
        let ids: Vec<String> = parse::array_at(node, &["trackIds"])
            .iter()
            .filter_map(|item| parse::text(item, "id"))
            .collect();
        let wanted = ids.len().min(MAX_TRACKS);
        if wanted > tracks.len() {
            let detail = self.song_detail(&ids[..wanted]).await?;
            let mut by_id: HashMap<String, Track> = detail
                .into_iter()
                .map(|track| (track.raw_id.clone(), track))
                .collect();
            let ordered: Vec<Track> = ids[..wanted]
                .iter()
                .filter_map(|id| by_id.remove(id))
                .collect();
            if !ordered.is_empty() {
                tracks = ordered;
            }
        }
        Ok((playlist, tracks))
    }

    async fn search(
        &self,
        keyword: &str,
        limit: usize,
        offset: usize,
    ) -> Result<SearchResult, ProviderError> {
        let cookie = self.cookie();
        let query = urlencoding::encode(keyword);
        let song_resp = self
            .post_form(
                &format!("{BASE}/api/cloudsearch/pc?s={query}&type=1&limit={limit}&offset={offset}&total=true"),
                String::new(),
                &cookie,
            )
            .await?;
        let value: Value = song_resp.json().await.map_err(|_| ProviderError::Parse)?;
        check_code(&value)?;
        let result = match value.get("result") {
            Some(result) => result,
            None => &Value::Null,
        };
        let tracks = parse::tracks(&parse::array_at(result, &["songs"]));
        let total = parse::count_at(result, &["songCount"]);
        let playlists = if offset == 0 {
            let pl_resp = self
                .post_form(
                    &format!("{BASE}/api/cloudsearch/pc?s={query}&type=1000&limit=12&offset=0&total=true"),
                    String::new(),
                    &cookie,
                )
                .await?;
            let extra: Value = pl_resp.json().await.map_err(|_| ProviderError::Parse)?;
            check_code(&extra)?;
            parse::playlists(&parse::array_at(&extra, &["result", "playlists"]))
        } else {
            Vec::new()
        };
        Ok(SearchResult {
            has_more: total > (offset + tracks.len()) as u64,
            tracks,
            playlists,
        })
    }

    async fn lyrics(&self, raw_id: &str) -> Result<LyricDocument, ProviderError> {
        let value = self
            .eapi(
                &format!("{EAPI_ORIGIN}/eapi/song/lyric/v1"),
                "/api/song/lyric/v1",
                json!({
                    "id": raw_id,
                    "cp": false,
                    "tv": 0,
                    "lv": 0,
                    "rv": 0,
                    "kv": 0,
                    "yv": 0,
                    "ytv": 0,
                    "yrv": 0
                }),
            )
            .await?;
        let line = |keys: &[&str]| {
            parse::at(&value, keys)
                .and_then(Value::as_str)
                .unwrap_or_default()
                .to_owned()
        };
        let yrc = line(&["yrc", "lyric"]);
        let lrc = line(&["lrc", "lyric"]);
        let mut document = if !yrc.trim().is_empty() {
            let parsed = parse_yrc(&yrc);
            if parsed.lines.is_empty() {
                parse_lrc(&lrc)
            } else {
                parsed
            }
        } else {
            parse_lrc(&lrc)
        };
        let translation = line(&["tlyric", "lyric"]);
        if !translation.trim().is_empty() {
            merge_translation(&mut document, &parse_lrc(&translation));
        }
        Ok(document)
    }

    async fn resolve_stream(
        &self,
        raw_id: &str,
        quality: AudioQuality,
    ) -> Result<StreamInfo, ProviderError> {
        let level = match quality {
            AudioQuality::Standard => "standard",
            AudioQuality::High => "exhigh",
            AudioQuality::Lossless => "lossless",
            AudioQuality::HiRes => "hires",
        };
        let value = self
            .eapi(
                &format!("{EAPI_ORIGIN}/eapi/song/enhance/player/url/v1"),
                "/api/song/enhance/player/url/v1",
                json!({ "ids": format!("[{raw_id}]"), "level": level, "encodeType": "flac" }),
            )
            .await?;
        let entry = value
            .get("data")
            .and_then(Value::as_array)
            .and_then(|items| items.first())
            .ok_or(ProviderError::Unavailable)?;
        let url = parse::text(entry, "url").unwrap_or_default();
        if url.is_empty() || parse::trial_blocked(entry) {
            return Err(ProviderError::Unavailable);
        }
        let actual_quality = match parse::text(entry, "level").as_deref() {
            Some("hires" | "jyeffect" | "sky" | "jymaster") => AudioQuality::HiRes,
            Some("lossless") => AudioQuality::Lossless,
            Some("exhigh") => AudioQuality::High,
            Some("standard" | "higher") => AudioQuality::Standard,
            _ => quality,
        };
        let bitrate_kbps = (entry.get("br").and_then(Value::as_u64).unwrap_or(0) / 1000) as u32;
        let format = parse::text(entry, "type")
            .map(|kind| kind.to_lowercase())
            .unwrap_or_else(|| "mp3".to_owned());
        let mut headers = HashMap::new();
        headers.insert("Referer".to_owned(), REFERER.to_owned());
        headers.insert("User-Agent".to_owned(), USER_AGENT.to_owned());
        Ok(StreamInfo {
            url: parse::https(&url),
            headers,
            quality: actual_quality,
            format,
            bitrate_kbps,
            expires_at_ms: entry
                .get("expi")
                .and_then(Value::as_u64)
                .map(|seconds| seconds * 1000),
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn qr_image_is_svg_data_url() {
        let url = qr_image_data_url("https://music.163.com/login?codekey=abc").expect("二维码");
        let encoded = url
            .strip_prefix("data:image/svg+xml;base64,")
            .expect("data url 前缀");
        let svg = base64::Engine::decode(&base64::engine::general_purpose::STANDARD, encoded)
            .expect("base64");
        let svg = String::from_utf8(svg).expect("utf8");
        assert!(svg.contains("<svg"), "SVG 根元素");
        assert!(svg.contains("</svg>"));
        assert!(svg.contains("viewBox"));
    }

    #[test]
    fn weapi_body_carries_csrf_and_hides_payload() {
        let body = weapi_body(json!({ "id": "1" }), "MUSIC_U=tok; __csrf=tok2");
        assert!(body.starts_with("params="));
        assert!(body.contains("&encSecKey="));
        assert!(!body.contains("MUSIC_U"));
    }

    #[test]
    fn error_codes_map_to_provider_errors() {
        assert_eq!(check_code(&json!({})), Ok(()));
        assert_eq!(check_code(&json!({"code": 200})), Ok(()));
        assert_eq!(check_code(&json!({"code": 301})), Err(ProviderError::NotLoggedIn));
        assert_eq!(check_code(&json!({"code": 429})), Err(ProviderError::RateLimited));
        assert_eq!(check_code(&json!({"code": 404})), Err(ProviderError::Parse));
    }
}
