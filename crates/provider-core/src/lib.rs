use std::collections::HashMap;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub mod lyrics;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Platform {
    Netease,
    #[serde(rename = "qqmusic")]
    QqMusic,
}

impl Platform {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Netease => "netease",
            Self::QqMusic => "qqmusic",
        }
    }

    pub fn other(self) -> Self {
        match self {
            Self::Netease => Self::QqMusic,
            Self::QqMusic => Self::Netease,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AudioQuality {
    Standard,
    High,
    Lossless,
    HiRes,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Artist {
    pub id: String,
    pub name: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Album {
    pub id: String,
    pub name: String,
    pub cover_url: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Track {
    pub id: String,
    pub platform: Platform,
    pub raw_id: String,
    pub title: String,
    pub artists: Vec<Artist>,
    pub album: Option<Album>,
    pub duration_ms: u64,
    pub cover_url: Option<String>,
    pub playable: bool,
    pub vip_required: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Playlist {
    pub id: String,
    pub platform: Platform,
    pub raw_id: String,
    pub name: String,
    pub cover_url: Option<String>,
    pub track_count: usize,
    pub play_count: u64,
    pub creator: String,
    pub description: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HomeFeed {
    pub platform: Platform,
    pub daily_tracks: Vec<Track>,
    pub everyone_listening: Vec<Track>,
    pub recommended_playlists: Vec<Playlist>,
    pub charts: Vec<Playlist>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub tracks: Vec<Track>,
    pub playlists: Vec<Playlist>,
    pub has_more: bool,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricWord {
    pub start_ms: u64,
    pub duration_ms: u64,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricLine {
    pub start_ms: u64,
    pub duration_ms: u64,
    pub text: String,
    pub translation: Option<String>,
    pub words: Vec<LyricWord>,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LyricDocument {
    pub lines: Vec<LyricLine>,
    pub has_word_timing: bool,
    pub has_translation: bool,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StreamInfo {
    pub url: String,
    pub headers: HashMap<String, String>,
    pub quality: AudioQuality,
    pub format: String,
    pub bitrate_kbps: u32,
    pub expires_at_ms: Option<u64>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuthAccount {
    pub platform: Platform,
    pub uid: String,
    pub nickname: String,
    pub avatar_url: Option<String>,
    pub vip_label: Option<String>,
    pub is_logged_in: bool,
}

#[derive(Default)]
pub struct ProviderSession {
    pub cookie: Option<String>,
    pub account: Option<AuthAccount>,
}

impl ProviderSession {
    pub fn validate_cookie(cookie: &str) -> Result<(), ProviderError> {
        if !cookie.contains('=') || cookie.contains(['\r', '\n']) {
            return Err(ProviderError::InvalidCookie);
        }
        Ok(())
    }

    pub fn restore_cookie(&mut self, cookie: &str) -> Result<Option<AuthAccount>, ProviderError> {
        Self::validate_cookie(cookie)?;
        if self.cookie.as_deref() != Some(cookie) {
            self.account = None;
            self.cookie = Some(cookie.to_owned());
        }
        Ok(self.account.clone())
    }
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QrLoginSession {
    pub platform: Platform,
    pub key: String,
    pub qr_image_data_url: String,
    pub qr_url: String,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "status", content = "data", rename_all = "camelCase")]
pub enum QrLoginStatus {
    Waiting,
    Scanned { nickname: Option<String> },
    Confirmed(AuthAccount),
    Expired,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FallbackMatch {
    pub source_platform: Platform,
    pub source_track_id: String,
    pub target_track: Track,
    pub score: f32,
    pub manual: bool,
}

#[derive(Debug, Error, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ProviderError {
    #[error("网络连接失败")]
    Network,
    #[error("请先登录")]
    NotLoggedIn,
    #[error("这首歌暂时无法播放")]
    Unavailable,
    #[error("操作太频繁，请稍后再试")]
    RateLimited,
    #[error("无法读取平台返回的内容")]
    Parse,
    #[error("登录信息无效")]
    InvalidCookie,
    #[error("此功能暂未开放")]
    NotImplemented,
}

#[async_trait]
pub trait MusicProvider: Send + Sync {
    fn platform(&self) -> Platform;
    async fn restore_cookie(&self, cookie: &str) -> Result<Option<AuthAccount>, ProviderError>;
    fn export_cookie(&self) -> Option<String>;
    fn current_account(&self) -> Option<AuthAccount>;
    fn logout(&self);

    async fn start_qr_login(&self) -> Result<QrLoginSession, ProviderError> {
        Err(ProviderError::NotImplemented)
    }
    async fn poll_qr_login(&self, _key: &str) -> Result<QrLoginStatus, ProviderError> {
        Err(ProviderError::NotImplemented)
    }
    async fn login_with_cookie(&self, _cookie: &str) -> Result<AuthAccount, ProviderError> {
        Err(ProviderError::NotImplemented)
    }
    async fn home_feed(&self) -> Result<HomeFeed, ProviderError> {
        Err(ProviderError::NotImplemented)
    }
    async fn user_playlists(&self) -> Result<Vec<Playlist>, ProviderError> {
        Err(ProviderError::NotImplemented)
    }
    async fn playlist_detail(
        &self,
        _raw_id: &str,
    ) -> Result<(Playlist, Vec<Track>), ProviderError> {
        Err(ProviderError::NotImplemented)
    }
    async fn search(
        &self,
        _keyword: &str,
        _limit: usize,
        _offset: usize,
    ) -> Result<SearchResult, ProviderError> {
        Err(ProviderError::NotImplemented)
    }
    async fn lyrics(&self, _raw_id: &str) -> Result<LyricDocument, ProviderError> {
        Err(ProviderError::NotImplemented)
    }
    async fn resolve_stream(
        &self,
        _raw_id: &str,
        _quality: AudioQuality,
    ) -> Result<StreamInfo, ProviderError> {
        Err(ProviderError::NotImplemented)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn ipc_spelling_and_login_discriminants() {
        assert_eq!(json!(Platform::QqMusic), "qqmusic");
        assert_eq!(json!(Platform::Netease), "netease");
        assert_eq!(json!(AudioQuality::HiRes), "hiRes");
        assert_eq!(json!(ProviderError::NotImplemented), "notImplemented");
        assert_eq!(
            json!(QrLoginStatus::Scanned { nickname: None }),
            json!({"status":"scanned","data":{"nickname":null}})
        );
    }
}
