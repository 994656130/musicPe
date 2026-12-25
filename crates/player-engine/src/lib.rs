use thiserror::Error;

pub mod matcher;
pub mod proxy;
pub mod queue;
pub mod store;

pub use proxy::StreamProxy;
pub use queue::{QueueManager, QueueState, RepeatMode};
pub use store::{CacheStats, Settings, Store};

#[derive(Debug, Error)]
pub enum EngineError {
    #[error("无法读写本地数据")]
    Database(#[from] rusqlite::Error),
    #[error("保存的数据格式不正确")]
    Json(#[from] serde_json::Error),
    #[error("无法读写缓存文件")]
    File(#[from] std::io::Error),
    #[error("无法启动本地播放服务")]
    Listen(#[source] std::io::Error),
    #[error("无法连接音乐服务")]
    Network(#[from] reqwest::Error),
    #[error("队列中没有这首歌")]
    InvalidIndex,
    #[error("音量必须在 0 到 1 之间")]
    InvalidVolume,
    #[error("备份内容不正确")]
    InvalidBackup,
}

pub type Result<T> = std::result::Result<T, EngineError>;

#[cfg(test)]
fn test_track(platform: provider_core::Platform, raw_id: &str) -> provider_core::Track {
    provider_core::Track {
        id: format!("{}:{raw_id}", platform.as_str()),
        platform,
        raw_id: raw_id.into(),
        title: "回声".into(),
        artists: vec![provider_core::Artist {
            id: "1".into(),
            name: "小林".into(),
        }],
        album: None,
        duration_ms: 180_000,
        cover_url: None,
        playable: true,
        vip_required: false,
    }
}
