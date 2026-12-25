use std::collections::HashMap;

use player_engine::{
    Store, StreamProxy,
    matcher::{pick_best_fallback, score_candidate},
};
use provider_core::{AudioQuality, FallbackMatch, MusicProvider, ProviderError, StreamInfo, Track};
use serde::Serialize;

use crate::{AppError, AppResult};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlaybackPayload {
    pub proxy_url: String,
    pub resolved_track: Track,
    pub fallback_match: Option<FallbackMatch>,
    pub quality: AudioQuality,
    pub format: String,
    pub bitrate_kbps: u32,
}

pub async fn candidates(other: &dyn MusicProvider, track: &Track) -> AppResult<Vec<Track>> {
    if !other
        .current_account()
        .is_some_and(|account| account.is_logged_in)
    {
        return Err(ProviderError::NotLoggedIn.into());
    }
    let mut query = track.title.clone();
    if let Some(artist) = track.artists.first() {
        query.push(' ');
        query.push_str(&artist.name);
    }
    Ok(other.search(&query, 30, 0).await?.tracks)
}

pub fn save_manual(store: &Store, source: Track, target: Track) -> AppResult<FallbackMatch> {
    if source.platform == target.platform || !target.playable {
        return Err(AppError::InvalidFallback);
    }
    let mapping = FallbackMatch {
        score: score_candidate(&source, &target),
        source_platform: source.platform,
        source_track_id: source.id,
        target_track: target,
        manual: true,
    };
    store.save_fallback(&mapping)?;
    Ok(mapping)
}

async fn fallback(
    store: &Store,
    other: &dyn MusicProvider,
    track: &Track,
    quality: AudioQuality,
) -> AppResult<(StreamInfo, FallbackMatch)> {
    if let Some(mapping) = store.fallback(&track.id)? {
        match other
            .resolve_stream(&mapping.target_track.raw_id, quality)
            .await
        {
            Ok(stream) => return Ok((stream, mapping)),
            Err(ProviderError::Unavailable) if !mapping.manual => {
                store.clear_fallback(&track.id)?
            }
            Err(error) => return Err(error.into()),
        }
    }
    let tracks = candidates(other, track).await?;
    let mapping = pick_best_fallback(track, &tracks).ok_or(ProviderError::Unavailable)?;
    let stream = other
        .resolve_stream(&mapping.target_track.raw_id, quality)
        .await?;
    store.save_fallback(&mapping)?;
    Ok((stream, mapping))
}

pub async fn prepare(
    store: &Store,
    proxy: &StreamProxy,
    source: &dyn MusicProvider,
    other: &dyn MusicProvider,
    track: Track,
    quality: AudioQuality,
) -> AppResult<PlaybackPayload> {
    let (stream, resolved_track, fallback_match) = if let Some(mapping) = store.fallback(&track.id)?
        && mapping.manual
    {
        let stream = other
            .resolve_stream(&mapping.target_track.raw_id, quality)
            .await?;
        (stream, mapping.target_track.clone(), Some(mapping))
    } else {
        let original = if track.playable {
            source.resolve_stream(&track.raw_id, quality).await
        } else {
            Err(ProviderError::Unavailable)
        };
        match original {
            Ok(stream) => (stream, track, None),
            Err(ProviderError::Unavailable) => {
                let (stream, mapping) = fallback(store, other, &track, quality).await?;
                (stream, mapping.target_track.clone(), Some(mapping))
            }
            Err(error) => return Err(error.into()),
        }
    };
    store.record_recent(&resolved_track)?;
    let key = format!(
        "{}:{}:{:?}",
        resolved_track.platform.as_str(),
        resolved_track.raw_id,
        stream.quality
    );
    Ok(PlaybackPayload {
        quality: stream.quality,
        format: stream.format.clone(),
        bitrate_kbps: stream.bitrate_kbps,
        proxy_url: proxy.register_stream(key, stream),
        resolved_track,
        fallback_match,
    })
}

/// 用洛雪（LX）自定义源返回的音频地址注册播放流。
pub fn prepare_lx(
    store: &Store,
    proxy: &StreamProxy,
    track: Track,
    url: &str,
    quality_tag: &str,
) -> AppResult<PlaybackPayload> {
    let (quality, format, bitrate_kbps) = match quality_tag {
        "128k" => (AudioQuality::Standard, "mp3", 128),
        "320k" => (AudioQuality::High, "mp3", 320),
        "flac" => (AudioQuality::Lossless, "flac", 999),
        "flac24bit" => (AudioQuality::HiRes, "flac", 2000),
        _ => return Err(AppError::Lx("音源返回了不支持的音质".into())),
    };
    let parsed = reqwest::Url::parse(url).map_err(|_| AppError::Lx("音源返回的链接无效".into()))?;
    if !matches!(parsed.scheme(), "http" | "https") || url.len() > 2048 {
        return Err(AppError::Lx("音源返回的链接无效".into()));
    }
    let mut headers = HashMap::new();
    headers.insert(
        "User-Agent".to_string(),
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"
            .to_string(),
    );
    let stream = StreamInfo {
        url: url.to_string(),
        headers,
        quality,
        format: format.to_string(),
        bitrate_kbps,
        expires_at_ms: None,
    };
    store.record_recent(&track)?;
    let key = format!("lx:{}:{}:{quality:?}", track.platform.as_str(), track.raw_id);
    Ok(PlaybackPayload {
        quality,
        format: format.to_string(),
        bitrate_kbps,
        proxy_url: proxy.register_stream(key, stream),
        resolved_track: track,
        fallback_match: None,
    })
}
