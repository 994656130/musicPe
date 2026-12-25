use provider_core::{AudioQuality, ProviderError};
use reqwest::Client;
use serde_json::{Value, json};

use crate::crypto;

pub(crate) const DESKTOP_UA: &str =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";
pub(crate) const REFERER: &str = "https://y.qq.com/";
pub(crate) const ORIGIN: &str = "https://y.qq.com";
const MUSICS_FCG: &str = "https://u6.y.qq.com/cgi-bin/musics.fcg";

/// 组装 `musics.fcg` 请求体：`comm` + 若干 `req_N`。
pub(crate) fn build_body(
    uin: &str,
    key: Option<&str>,
    requests: &[(&str, &str, &str, Value)],
) -> Value {
    let mut comm = json!({
        "uin": uin.parse::<u64>().unwrap_or(0),
        "format": "json",
        "ct": 19,
        "cv": 1859,
        "platform": "yqq.json",
        "needNewCode": 0,
    });
    if let Some(key) = key {
        comm["authst"] = json!(key);
        comm["qqmusic_key"] = json!(key);
        comm["qm_keyst"] = json!(key);
    }
    let mut body = json!({ "comm": comm });
    for (name, module, method, param) in requests {
        body[*name] = json!({ "module": module, "method": method, "param": param });
    }
    body
}

/// 签名后 POST `musics.fcg`，返回完整 JSON。
pub(crate) async fn post_musics(
    client: &Client,
    cookie: &str,
    body: &Value,
) -> Result<Value, ProviderError> {
    let payload = serde_json::to_string(body).map_err(|_| ProviderError::Parse)?;
    let sign = crypto::sign_payload(&payload);
    let url = format!("{MUSICS_FCG}?sign={sign}");
    let mut request = client
        .post(url)
        .header("User-Agent", DESKTOP_UA)
        .header("Referer", REFERER)
        .header("Origin", ORIGIN)
        .header("Content-Type", "application/json")
        .body(payload);
    if !cookie.is_empty() {
        request = request.header("Cookie", cookie);
    }
    let response = request.send().await.map_err(|_| ProviderError::Network)?;
    match response.status().as_u16() {
        429 => return Err(ProviderError::RateLimited),
        status if !(200..300).contains(&status) => return Err(ProviderError::Network),
        _ => {}
    }
    let text = response.text().await.map_err(|_| ProviderError::Network)?;
    serde_json::from_str(&text).map_err(|_| ProviderError::Parse)
}

/// `req_N` 的 `data` 字段（顺带检查子请求的 `code`）。
pub(crate) fn response_data<'a>(response: &'a Value, name: &str) -> Option<&'a Value> {
    let node = response.get(name)?;
    let code = node.get("code").and_then(Value::as_i64).unwrap_or(0);
    if code != 0 {
        return None;
    }
    node.get("data")
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct PtuiCallback {
    pub code: String,
    pub url: Option<String>,
    pub message: String,
    pub nickname: Option<String>,
}

/// 解析 `ptuiCB('66','0','url','0','消息','昵称')`。
pub(crate) fn parse_ptui_cb(text: &str) -> Option<PtuiCallback> {
    let start = text.find("ptuiCB(")? + "ptuiCB(".len();
    let rest = &text[start..];
    let end = rest.find(')')?;
    let fields: Vec<String> = rest[..end]
        .split(',')
        .map(|field| {
            field
                .trim()
                .trim_matches('\'')
                .trim_matches('"')
                .to_string()
        })
        .collect();
    let code = fields.first()?.clone();
    if code.is_empty() {
        return None;
    }
    let url = fields
        .get(2)
        .filter(|value| value.starts_with("http"))
        .cloned();
    let message = fields.get(4).cloned().unwrap_or_default();
    let nickname = fields
        .get(5)
        .filter(|value| !value.is_empty())
        .cloned();
    Some(PtuiCallback {
        code,
        url,
        message,
        nickname,
    })
}

/// 解析 `Set-Cookie` 头列表为键值对。
pub(crate) fn set_cookie_pairs(headers: &reqwest::header::HeaderMap) -> Vec<(String, String)> {
    let mut pairs = Vec::new();
    for value in headers.get_all("set-cookie") {
        let Ok(raw) = value.to_str() else { continue };
        let head = raw.split(';').next().unwrap_or_default().trim();
        if let Some((name, value)) = head.split_once('=') {
            let name = name.trim();
            if !name.is_empty() {
                pairs.push((name.to_string(), value.trim().to_string()));
            }
        }
    }
    pairs
}

/// 跟随登录检查链收集 Cookie（手动处理 3xx，避免跨域丢失）。
pub(crate) async fn follow_login_cookies(
    start_url: &str,
    seed_cookie: &str,
) -> Result<String, ProviderError> {
    let plain = Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|_| ProviderError::Network)?;
    let mut pairs = crypto::parse_cookies(seed_cookie);
    let mut current = start_url.to_string();
    for _ in 0..5 {
        let response = plain
            .get(&current)
            .header("User-Agent", DESKTOP_UA)
            .header("Referer", REFERER)
            .header("Cookie", crypto::build_cookie(&pairs))
            .send()
            .await
            .map_err(|_| ProviderError::Network)?;
        for pair in set_cookie_pairs(response.headers()) {
            merge_pair(&mut pairs, pair);
        }
        let location = response
            .headers()
            .get("location")
            .and_then(|value| value.to_str().ok())
            .map(|value| value.to_string());
        let Some(location) = location else { break };
        current = resolve_location(&current, &location);
    }
    let merged = crypto::build_cookie(&pairs);
    if merged.is_empty() {
        return Err(ProviderError::Parse);
    }
    Ok(merged)
}

fn merge_pair(pairs: &mut Vec<(String, String)>, pair: (String, String)) {
    if pair.1.is_empty() {
        return;
    }
    if let Some(existing) = pairs.iter_mut().find(|(name, _)| *name == pair.0) {
        existing.1 = pair.1;
    } else {
        pairs.push(pair);
    }
}

fn resolve_location(base: &str, location: &str) -> String {
    if location.starts_with("http://") || location.starts_with("https://") {
        return location.to_string();
    }
    let origin = base
        .split_once("://")
        .and_then(|(scheme, rest)| rest.split_once('/').map(|(host, _)| format!("{scheme}://{host}")))
        .unwrap_or_else(|| "https://ssl.ptlogin2.qq.com".to_string());
    if location.starts_with('/') {
        format!("{origin}{location}")
    } else {
        format!("{origin}/{location}")
    }
}

/// 音质候选（按降级顺序）。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct StreamCandidate {
    pub prefix: &'static str,
    pub ext: &'static str,
    pub quality: AudioQuality,
    pub bitrate_kbps: u32,
}

const LOSSLESS: StreamCandidate = StreamCandidate {
    prefix: "F000",
    ext: "flac",
    quality: AudioQuality::Lossless,
    bitrate_kbps: 999,
};
const HIGH: StreamCandidate = StreamCandidate {
    prefix: "M800",
    ext: "mp3",
    quality: AudioQuality::High,
    bitrate_kbps: 320,
};
const STANDARD: StreamCandidate = StreamCandidate {
    prefix: "M500",
    ext: "mp3",
    quality: AudioQuality::Standard,
    bitrate_kbps: 128,
};

/// 按请求音质返回降级尝试序列：`F000{mid}.flac` → `M800{mid}.mp3` → `M500{mid}.mp3`。
pub(crate) fn stream_candidates(quality: AudioQuality) -> Vec<StreamCandidate> {
    match quality {
        AudioQuality::HiRes | AudioQuality::Lossless => vec![LOSSLESS, HIGH, STANDARD],
        AudioQuality::High => vec![HIGH, STANDARD],
        AudioQuality::Standard => vec![STANDARD],
    }
}

pub(crate) fn candidate_filename(candidate: &StreamCandidate, mid: &str) -> String {
    format!("{}{}.{}", candidate.prefix, mid, candidate.ext)
}

/// 从 `midurlinfo` 里取出对应候选的播放地址；空 `purl`、`errtype != 0`、
/// 返回文件名与请求不符（试听片段）或含 `RS02` 标记时视为不可用。
pub(crate) fn pick_stream_url(
    candidate: &StreamCandidate,
    mid: &str,
    midurlinfo: &Value,
    sip: &[String],
) -> Option<String> {
    let entries = midurlinfo.as_array()?;
    let expected = candidate_filename(candidate, mid);
    let matches = |entry: &Value| {
        entry
            .get("filename")
            .and_then(Value::as_str)
            .map(|name| name.trim() == expected)
            .unwrap_or(false)
    };
    let entry = entries.iter().find(|entry| matches(entry)).or_else(|| {
        let only = entries.first()?;
        let unnamed = only
            .get("filename")
            .and_then(Value::as_str)
            .map(|name| name.trim().is_empty())
            .unwrap_or(true);
        if entries.len() == 1 && unnamed {
            Some(only)
        } else {
            None
        }
    })?;
    let errtype = entry.get("errtype").and_then(Value::as_i64).unwrap_or(0);
    if errtype != 0 {
        return None;
    }
    let purl = entry.get("purl").and_then(Value::as_str).unwrap_or("").trim();
    if purl.is_empty() {
        return None;
    }
    if purl.to_uppercase().contains("RS02") {
        return None;
    }
    if purl.starts_with("http://") || purl.starts_with("https://") {
        return Some(purl.to_string());
    }
    let host = sip
        .iter()
        .map(|item| item.trim())
        .find(|item| !item.is_empty())?;
    let base = if host.ends_with('/') {
        host.to_string()
    } else {
        format!("{host}/")
    };
    Some(format!("{base}{}", purl.trim_start_matches('/')))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn builds_comm_with_auth() {
        let body = build_body(
            "123456",
            Some("Q_KEY"),
            &[(
                "req_0",
                "music.search.SearchCgiService",
                "DoSearchForQQMusicDesktop",
                json!({"query": "周杰伦"}),
            )],
        );
        assert_eq!(body["comm"]["ct"], 19);
        assert_eq!(body["comm"]["cv"], 1859);
        assert_eq!(body["comm"]["uin"], 123456);
        assert_eq!(body["comm"]["authst"], "Q_KEY");
        assert_eq!(body["comm"]["qqmusic_key"], "Q_KEY");
        assert_eq!(body["req_0"]["method"], "DoSearchForQQMusicDesktop");
        let anonymous = build_body("0", None, &[]);
        assert_eq!(anonymous["comm"]["uin"], 0);
        assert!(anonymous["comm"].get("authst").is_none());
    }

    #[test]
    fn parses_ptui_callback_states() {
        let waiting = parse_ptui_cb("ptuiCB('66','0','','0','二维码未失效。', '')").expect("waiting");
        assert_eq!(waiting.code, "66");
        assert_eq!(waiting.url, None);

        let scanned =
            parse_ptui_cb("ptuiCB('67','0','','0','二维码认证中。','小明');").expect("scanned");
        assert_eq!(scanned.code, "67");
        assert_eq!(scanned.nickname.as_deref(), Some("小明"));

        let expired = parse_ptui_cb("ptuiCB('65','0','','0','二维码已失效。', '')").expect("expired");
        assert_eq!(expired.code, "65");

        let confirmed = parse_ptui_cb(
            "ptuiCB('0','0','https://ssl.ptlogin2.qq.com/check_sig?ptsig=abc','0','登录成功！','小明')",
        )
        .expect("confirmed");
        assert_eq!(confirmed.code, "0");
        assert_eq!(
            confirmed.url.as_deref(),
            Some("https://ssl.ptlogin2.qq.com/check_sig?ptsig=abc")
        );
        assert_eq!(confirmed.nickname.as_deref(), Some("小明"));

        assert_eq!(parse_ptui_cb("garbage"), None);
    }

    #[test]
    fn resolves_relative_locations() {
        assert_eq!(
            resolve_location("https://ssl.ptlogin2.qq.com/ptqrlogin", "https://x.y/z"),
            "https://x.y/z"
        );
        assert_eq!(
            resolve_location("https://ssl.ptlogin2.qq.com/ptqrlogin", "/check_sig?x=1"),
            "https://ssl.ptlogin2.qq.com/check_sig?x=1"
        );
    }

    #[test]
    fn downgrades_quality_in_order() {
        let lossless: Vec<_> = stream_candidates(AudioQuality::Lossless)
            .iter()
            .map(|c| candidate_filename(c, "mid1"))
            .collect();
        assert_eq!(
            lossless,
            vec!["F000mid1.flac", "M800mid1.mp3", "M500mid1.mp3"]
        );
        let hires: Vec<_> = stream_candidates(AudioQuality::HiRes)
            .iter()
            .map(|c| candidate_filename(c, "mid1"))
            .collect();
        assert_eq!(hires, lossless);
        let high: Vec<_> = stream_candidates(AudioQuality::High)
            .iter()
            .map(|c| candidate_filename(c, "mid1"))
            .collect();
        assert_eq!(high, vec!["M800mid1.mp3", "M500mid1.mp3"]);
        let standard: Vec<_> = stream_candidates(AudioQuality::Standard)
            .iter()
            .map(|c| candidate_filename(c, "mid1"))
            .collect();
        assert_eq!(standard, vec!["M500mid1.mp3"]);
    }

    #[test]
    fn detects_gray_and_trial_streams() {
        let candidate = LOSSLESS;
        let sip = vec!["https://dl.stream.qqmusic.qq.com/".to_string()];
        let good = json!([{
            "purl": "F000mid1.flac?vkey=abc&guid=1",
            "filename": "F000mid1.flac",
            "errtype": 0
        }]);
        assert_eq!(
            pick_stream_url(&candidate, "mid1", &good, &sip).as_deref(),
            Some("https://dl.stream.qqmusic.qq.com/F000mid1.flac?vkey=abc&guid=1")
        );

        let gray = json!([{"purl": "", "filename": "", "errtype": 0}]);
        assert_eq!(pick_stream_url(&candidate, "mid1", &gray, &sip), None);

        let errtype = json!([{"purl": "F000mid1.flac?vkey=abc", "filename": "F000mid1.flac", "errtype": 1}]);
        assert_eq!(pick_stream_url(&candidate, "mid1", &errtype, &sip), None);

        let trial = json!([{"purl": "M500mid1.mp3?vkey=abc", "filename": "M500mid1.mp3", "errtype": 0}]);
        assert_eq!(pick_stream_url(&candidate, "mid1", &trial, &sip), None);

        let rs02 = json!([{"purl": "RS02mid1.mp3?vkey=abc", "filename": "", "errtype": 0}]);
        assert_eq!(pick_stream_url(&candidate, "mid1", &rs02, &sip), None);

        let absolute = json!([{"purl": "https://cdn.example.com/a.flac", "filename": "F000mid1.flac", "errtype": 0}]);
        assert_eq!(
            pick_stream_url(&candidate, "mid1", &absolute, &sip).as_deref(),
            Some("https://cdn.example.com/a.flac")
        );

        let empty = json!([]);
        assert_eq!(pick_stream_url(&candidate, "mid1", &empty, &sip), None);
    }
}
