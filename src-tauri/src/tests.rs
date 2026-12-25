use std::sync::atomic::{AtomicUsize, Ordering};

use async_trait::async_trait;
use player_engine::Settings;
use provider_core::{Artist, AudioQuality, Platform::*, SearchResult, StreamInfo, Track};

use super::*;

fn account(platform: Platform) -> AuthAccount {
    AuthAccount {
        platform,
        uid: "1".into(),
        nickname: "测试".into(),
        avatar_url: None,
        vip_label: None,
        is_logged_in: true,
    }
}

fn track(platform: Platform, id: &str) -> Track {
    Track {
        id: format!("{}:{id}", platform.as_str()),
        raw_id: id.into(),
        platform,
        title: "星光".into(),
        artists: vec![Artist {
            id: "1".into(),
            name: "小林".into(),
        }],
        album: None,
        cover_url: None,
        duration_ms: 123_000,
        playable: true,
        vip_required: false,
    }
}

#[tokio::test]
async fn providers_keep_sessions_separate_and_space_out_requests() -> AppResult<()> {
    let netease = NeteaseProvider::new()?;
    let qqmusic = QqMusicProvider::new()?;
    netease.load_session("id=1".into(), account(Netease));
    assert_eq!(
        netease.restore_cookie("id=1").await?,
        Some(account(Netease))
    );
    assert_eq!(netease.restore_cookie("id=2").await?, None);
    assert_eq!(netease.export_cookie().as_deref(), Some("id=2"));
    assert_eq!(
        qqmusic.restore_cookie("bad").await,
        Err(ProviderError::InvalidCookie)
    );
    assert!(qqmusic.export_cookie().is_none());
    assert_eq!(
        qqmusic.login_with_cookie("id=3").await,
        Err(ProviderError::InvalidCookie)
    );

    let start = tokio::time::Instant::now();
    let (netease_wait, qq_wait) = tokio::join!(
        async {
            netease.client().await;
            netease.client().await;
            start.elapsed()
        },
        async {
            qqmusic.client().await;
            qqmusic.client().await;
            start.elapsed()
        },
    );
    assert!(netease_wait.min(qq_wait) >= std::time::Duration::from_millis(350));
    Ok(())
}

#[tokio::test]
async fn restart_and_import_restore_real_sqlite_state() -> AppResult<()> {
    let dir = tempfile::tempdir()?;
    let state = AppState::open(dir.path()).await?;
    let settings = Settings {
        cache_limit_mb: 50,
        volume: 0.6,
        reduced_motion: true,
        ..Default::default()
    };
    state.store.save_settings(&settings)?;
    for platform in [Netease, QqMusic] {
        state
            .store
            .save_account(&account(platform), &format!("id={}", platform.as_str()))?;
    }
    let queue = state
        .change_queue(|q| q.set_queue(vec![track(Netease, "1"), track(QqMusic, "2")], Some(1)))?;
    assert!(state.change_queue(|q| q.remove(10)).is_err());
    assert_eq!(state.queue.lock().state(), &queue);
    let backup = state.store.export_backup_json_with_cookies(true)?;
    drop(state);

    let state = AppState::open(dir.path()).await?;
    assert_eq!(state.store.settings()?, settings);
    assert_eq!(state.store.cache_stats()?.cache_limit_mb, 50);
    assert_eq!(state.queue.lock().state(), &queue);
    for platform in [Netease, QqMusic] {
        let provider = state.provider(platform);
        assert_eq!(provider.platform(), platform);
        assert_eq!(provider.current_account(), Some(account(platform)));
        assert_eq!(
            provider.export_cookie(),
            Some(format!("id={}", platform.as_str()))
        );
        provider.logout();
        assert!(provider.export_cookie().is_none() && provider.current_account().is_none());
        state.store.remove_account(platform)?;
    }
    state.change_queue(|q| q.set_queue(Vec::new(), None))?;
    state.import_backup(&backup, false).await?;
    assert_eq!(state.queue.lock().state(), &queue);
    assert!(state.store.accounts()?.is_empty());
    state.import_backup(&backup, true).await?;
    assert_eq!(state.qqmusic.current_account(), Some(account(QqMusic)));
    assert_eq!(state.netease.export_cookie().as_deref(), Some("id=netease"));
    Ok(())
}

struct MockProvider {
    platform: Platform,
    logged_in: bool,
    searches: AtomicUsize,
}

impl MockProvider {
    fn new(platform: Platform) -> Self {
        Self {
            platform,
            logged_in: true,
            searches: AtomicUsize::new(0),
        }
    }
}

#[async_trait]
impl MusicProvider for MockProvider {
    fn platform(&self) -> Platform {
        self.platform
    }
    async fn restore_cookie(&self, _: &str) -> Result<Option<AuthAccount>, ProviderError> {
        Ok(None)
    }
    fn export_cookie(&self) -> Option<String> {
        None
    }
    fn current_account(&self) -> Option<AuthAccount> {
        self.logged_in.then(|| account(self.platform))
    }
    fn logout(&self) {}

    async fn search(
        &self,
        keyword: &str,
        _: usize,
        _: usize,
    ) -> Result<SearchResult, ProviderError> {
        assert_eq!(keyword, "星光 小林");
        self.searches.fetch_add(1, Ordering::Relaxed);
        let mut live = track(self.platform, "live");
        live.title.push_str(" (Live)");
        Ok(SearchResult {
            tracks: vec![live, track(self.platform, "best")],
            playlists: vec![],
            has_more: false,
        })
    }

    async fn resolve_stream(
        &self,
        raw_id: &str,
        _: AudioQuality,
    ) -> Result<StreamInfo, ProviderError> {
        match raw_id {
            "grey" => Err(ProviderError::Unavailable),
            "offline" => Err(ProviderError::Network),
            _ => Ok(StreamInfo {
                url: "https://example.test/track".into(),
                headers: Default::default(),
                quality: AudioQuality::High,
                format: "mp3".into(),
                bitrate_kbps: 320,
                expires_at_ms: None,
            }),
        }
    }
}

#[tokio::test]
async fn original_playback_and_network_errors_do_not_trigger_fallback() -> AppResult<()> {
    let dir = tempfile::tempdir()?;
    let state = AppState::open(dir.path()).await?;
    let origin = MockProvider::new(Netease);
    let mut other = MockProvider::new(QqMusic);
    let original = track(Netease, "ok");
    let play = playback::prepare(
        &state.store,
        &state.proxy,
        &origin,
        &other,
        original.clone(),
        AudioQuality::Lossless,
    )
    .await?;
    assert!(play.proxy_url.starts_with("http://127.0.0.1:"));
    assert_eq!(play.resolved_track, original);
    assert_eq!(play.fallback_match, None);
    assert_eq!(
        (play.quality, play.format.as_str(), play.bitrate_kbps),
        (AudioQuality::High, "mp3", 320)
    );
    let error = playback::prepare(
        &state.store,
        &state.proxy,
        &origin,
        &other,
        track(Netease, "offline"),
        AudioQuality::High,
    )
    .await;
    assert!(matches!(
        error,
        Err(AppError::Provider(ProviderError::Network))
    ));
    other.logged_in = false;
    let error = playback::prepare(
        &state.store,
        &state.proxy,
        &origin,
        &other,
        track(Netease, "grey"),
        AudioQuality::High,
    )
    .await;
    assert!(matches!(
        error,
        Err(AppError::Provider(ProviderError::NotLoggedIn))
    ));
    assert_eq!(other.searches.load(Ordering::Relaxed), 0);
    assert_eq!(state.store.recent_tracks()?, vec![original.clone()]);

    other.logged_in = true;
    let manual = playback::save_manual(&state.store, original.clone(), track(QqMusic, "chosen"))?;
    let overridden = playback::prepare(
        &state.store,
        &state.proxy,
        &origin,
        &other,
        original.clone(),
        AudioQuality::High,
    )
    .await?;
    assert_eq!(overridden.resolved_track.raw_id, "chosen");
    assert_eq!(overridden.fallback_match, Some(manual));
    state.store.clear_fallback(&original.id)?;
    let restored = playback::prepare(
        &state.store,
        &state.proxy,
        &origin,
        &other,
        original.clone(),
        AudioQuality::High,
    )
    .await?;
    assert_eq!(restored.resolved_track, original);
    assert_eq!(restored.fallback_match, None);
    Ok(())
}

#[tokio::test]
async fn grey_track_searches_once_then_reuses_saved_and_manual_choices() -> AppResult<()> {
    let dir = tempfile::tempdir()?;
    let state = AppState::open(dir.path()).await?;
    let origin = MockProvider::new(QqMusic);
    let other = MockProvider::new(Netease);
    let grey = track(QqMusic, "grey");
    let prepare = || {
        playback::prepare(
            &state.store,
            &state.proxy,
            &origin,
            &other,
            grey.clone(),
            AudioQuality::High,
        )
    };
    let first = prepare().await?;
    assert_eq!(first.resolved_track, track(Netease, "best"));
    assert_eq!(state.store.fallback(&grey.id)?, first.fallback_match);
    let mut stored = first.fallback_match.unwrap();
    assert!(!stored.manual);
    assert_eq!(prepare().await?.resolved_track, first.resolved_track);
    assert_eq!(other.searches.load(Ordering::Relaxed), 1);

    assert!(playback::save_manual(&state.store, grey.clone(), track(QqMusic, "same")).is_err());
    let manual = playback::save_manual(&state.store, grey.clone(), track(Netease, "chosen"))?;
    assert_eq!(prepare().await?.fallback_match, Some(manual));
    assert_eq!(other.searches.load(Ordering::Relaxed), 1);
    state.store.clear_fallback(&grey.id)?;
    assert_eq!(prepare().await?.resolved_track.raw_id, "best");
    assert_eq!(other.searches.load(Ordering::Relaxed), 2);

    stored.target_track = track(Netease, "grey");
    state.store.save_fallback(&stored)?;
    assert_eq!(prepare().await?.resolved_track.raw_id, "best");
    assert_eq!(other.searches.load(Ordering::Relaxed), 3);
    assert_eq!(
        state.store.fallback(&grey.id)?.unwrap().target_track.raw_id,
        "best"
    );
    Ok(())
}

#[tokio::test]
#[ignore]
async fn live_public_smoke() {
    let ne = NeteaseProvider::new().unwrap();
    let qq = QqMusicProvider::new().unwrap();

    println!("=== NETEASE ===");
    match ne.home_feed().await {
        Ok(f) => println!(
            "ne home_feed: daily={} listen={} rec_pl={} charts={}",
            f.daily_tracks.len(),
            f.everyone_listening.len(),
            f.recommended_playlists.len(),
            f.charts.len()
        ),
        Err(e) => println!("ne home_feed ERR: {e:?}"),
    }
    match ne.search("太聪明 陈绮贞", 5, 0).await {
        Ok(s) => {
            println!("ne search: tracks={} pl={}", s.tracks.len(), s.playlists.len());
            if let Some(t) = s.tracks.first() {
                println!("ne top1: {} ({}) cover={:?}", t.title, t.raw_id, t.cover_url);
                match ne.lyrics(&t.raw_id).await {
                    Ok(l) => println!("ne lyrics: lines={} word={} trans={}", l.lines.len(), l.has_word_timing, l.has_translation),
                    Err(e) => println!("ne lyrics ERR: {e:?}"),
                }
            }
        }
        Err(e) => println!("ne search ERR: {e:?}"),
    }
    match ne.start_qr_login().await {
        Ok(q) => println!("ne qr: key_len={} img_len={}", q.key.len(), q.qr_image_data_url.len()),
        Err(e) => println!("ne qr ERR: {e:?}"),
    }

    println!("=== QQMUSIC ===");
    match qq.home_feed().await {
        Ok(f) => println!(
            "qq home_feed: daily={} listen={} rec_pl={} charts={}",
            f.daily_tracks.len(),
            f.everyone_listening.len(),
            f.recommended_playlists.len(),
            f.charts.len()
        ),
        Err(e) => println!("qq home_feed ERR: {e:?}"),
    }
    match qq.search("太聪明 陈绮贞", 5, 0).await {
        Ok(s) => {
            println!("qq search: tracks={} pl={}", s.tracks.len(), s.playlists.len());
            if let Some(t) = s.tracks.first() {
                println!("qq top1: {} ({}) cover={:?}", t.title, t.raw_id, t.cover_url);
                match qq.lyrics(&t.raw_id).await {
                    Ok(l) => println!("qq lyrics: lines={} word={} trans={}", l.lines.len(), l.has_word_timing, l.has_translation),
                    Err(e) => println!("qq lyrics ERR: {e:?}"),
                }
            }
        }
        Err(e) => println!("qq search ERR: {e:?}"),
    }
    match qq.start_qr_login().await {
        Ok(q) => println!("qq qr: key_len={} img_len={}", q.key.len(), q.qr_image_data_url.len()),
        Err(e) => println!("qq qr ERR: {e:?}"),
    }
}
