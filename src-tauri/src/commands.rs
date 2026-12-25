use std::collections::BTreeMap;

use player_engine::{CacheStats, QueueState, Settings, matcher::rank_candidates};
use provider_core::{
    AudioQuality, AuthAccount, FallbackMatch, HomeFeed, LyricDocument, Platform, Playlist,
    QrLoginSession, QrLoginStatus, SearchResult, Track,
};
use tauri::{AppHandle, State};
#[cfg(target_os = "android")]
use tauri::Manager;
#[cfg(desktop)]
use tauri::Window;

use crate::{
    AppResult, AppState,
    lx::{LxPlatformCaps, LxSourceMeta},
    mobile_audio::{
        LoopPayload, MobileAudio, NativeAudioState, NativeLoadPayload, SeekPayload, StatusBarPayload,
        VolumePayload,
    },
    playback::{self, PlaybackPayload},
    smtc::MediaBridge,
    updater::{self, UpdateCheckResult, UpdateInstallOutcome},
};

#[tauri::command]
pub fn get_accounts(state: State<'_, AppState>) -> Vec<AuthAccount> {
    [Platform::Netease, Platform::QqMusic]
        .into_iter()
        .filter_map(|platform| state.provider(platform).current_account())
        .collect()
}

#[tauri::command]
pub async fn start_qr_login(
    state: State<'_, AppState>,
    platform: Platform,
) -> AppResult<QrLoginSession> {
    Ok(state.provider(platform).start_qr_login().await?)
}

#[tauri::command]
pub async fn poll_qr_login(
    state: State<'_, AppState>,
    platform: Platform,
    key: String,
) -> AppResult<QrLoginStatus> {
    let status = state.provider(platform).poll_qr_login(&key).await?;
    if let QrLoginStatus::Confirmed(account) = &status {
        state.save_account(account)?;
    }
    Ok(status)
}

#[tauri::command]
pub async fn login_with_cookie(
    state: State<'_, AppState>,
    platform: Platform,
    cookie: String,
) -> AppResult<AuthAccount> {
    let account = state
        .provider(platform)
        .login_with_cookie(cookie.trim())
        .await?;
    state.save_account(&account)?;
    Ok(account)
}

#[tauri::command]
pub fn logout_account(state: State<'_, AppState>, platform: Platform) -> AppResult<()> {
    state.store.remove_account(platform)?;
    state.provider(platform).logout();
    Ok(())
}

#[tauri::command]
pub async fn get_home_feed(state: State<'_, AppState>, platform: Platform) -> AppResult<HomeFeed> {
    Ok(state.provider(platform).home_feed().await?)
}

#[tauri::command]
pub async fn get_user_playlists(
    state: State<'_, AppState>,
    platform: Platform,
) -> AppResult<Vec<Playlist>> {
    Ok(state.provider(platform).user_playlists().await?)
}

#[tauri::command]
pub async fn get_playlist_detail(
    state: State<'_, AppState>,
    platform: Platform,
    raw_id: String,
) -> AppResult<(Playlist, Vec<Track>)> {
    Ok(state.provider(platform).playlist_detail(&raw_id).await?)
}

#[tauri::command]
pub async fn search_music(
    state: State<'_, AppState>,
    platform: Platform,
    keyword: String,
    limit: usize,
    offset: usize,
) -> AppResult<SearchResult> {
    Ok(state
        .provider(platform)
        .search(&keyword, limit, offset)
        .await?)
}

#[tauri::command]
pub async fn get_lyrics(
    state: State<'_, AppState>,
    platform: Platform,
    raw_id: String,
) -> AppResult<LyricDocument> {
    Ok(state.provider(platform).lyrics(&raw_id).await?)
}

#[tauri::command]
pub async fn prepare_track_playback(
    state: State<'_, AppState>,
    track: Track,
    quality: AudioQuality,
) -> AppResult<PlaybackPayload> {
    playback::prepare(
        &state.store,
        &state.proxy,
        state.provider(track.platform),
        state.provider(track.platform.other()),
        track,
        quality,
    )
    .await
}

#[tauri::command]
pub async fn search_fallback_candidates(
    state: State<'_, AppState>,
    track: Track,
) -> AppResult<Vec<FallbackMatch>> {
    let tracks = playback::candidates(state.provider(track.platform.other()), &track).await?;
    Ok(rank_candidates(&track, &tracks))
}

#[tauri::command]
pub fn set_manual_fallback(
    state: State<'_, AppState>,
    source_track: Track,
    target_track: Track,
) -> AppResult<FallbackMatch> {
    playback::save_manual(&state.store, source_track, target_track)
}

#[tauri::command]
pub fn clear_fallback(state: State<'_, AppState>, source_track_id: String) -> AppResult<()> {
    Ok(state.store.clear_fallback(&source_track_id)?)
}

#[tauri::command]
pub fn get_queue(state: State<'_, AppState>) -> QueueState {
    state.queue.lock().state().clone()
}

#[tauri::command]
pub fn set_queue(
    state: State<'_, AppState>,
    items: Vec<Track>,
    current_index: Option<usize>,
) -> AppResult<QueueState> {
    state.change_queue(|q| q.set_queue(items, current_index))
}

#[tauri::command]
pub fn enqueue_next(state: State<'_, AppState>, track: Track) -> AppResult<QueueState> {
    state.change_queue(|q| {
        q.insert_next(track);
        Ok(())
    })
}

#[tauri::command]
pub fn append_queue(state: State<'_, AppState>, track: Track) -> AppResult<QueueState> {
    state.change_queue(|q| {
        q.append(track);
        Ok(())
    })
}

#[tauri::command]
pub fn remove_from_queue(state: State<'_, AppState>, index: usize) -> AppResult<QueueState> {
    state.change_queue(|q| q.remove(index))
}

#[tauri::command]
pub fn reorder_queue(state: State<'_, AppState>, from: usize, to: usize) -> AppResult<QueueState> {
    state.change_queue(|q| q.reorder(from, to))
}

#[tauri::command]
pub fn set_queue_index(state: State<'_, AppState>, index: usize) -> AppResult<QueueState> {
    state.change_queue(|q| q.set_current(index))
}

#[tauri::command]
pub fn queue_next(state: State<'_, AppState>, auto_advance: bool) -> AppResult<QueueState> {
    state.change_queue(|q| {
        q.next(auto_advance);
        Ok(())
    })
}

#[tauri::command]
pub fn queue_prev(state: State<'_, AppState>) -> AppResult<QueueState> {
    state.change_queue(|q| {
        q.prev();
        Ok(())
    })
}

#[tauri::command]
pub fn toggle_shuffle(state: State<'_, AppState>) -> AppResult<QueueState> {
    state.change_queue(|q| {
        q.toggle_shuffle();
        Ok(())
    })
}

#[tauri::command]
pub fn cycle_repeat(state: State<'_, AppState>) -> AppResult<QueueState> {
    state.change_queue(|q| {
        q.cycle_repeat();
        Ok(())
    })
}

#[tauri::command]
pub fn cycle_playback_mode(state: State<'_, AppState>) -> AppResult<QueueState> {
    state.change_queue(|q| {
        q.cycle_playback_mode();
        Ok(())
    })
}

#[tauri::command]
pub fn get_recent_tracks(state: State<'_, AppState>) -> AppResult<Vec<Track>> {
    Ok(state.store.recent_tracks()?)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppResult<Settings> {
    Ok(state.store.settings()?)
}

#[tauri::command]
pub async fn update_settings(
    state: State<'_, AppState>,
    settings: Settings,
) -> AppResult<Settings> {
    state.store.save_settings(&settings)?;
    state.proxy.trim_cache().await?;
    Ok(settings)
}

#[tauri::command]
pub fn get_cache_stats(state: State<'_, AppState>) -> AppResult<CacheStats> {
    Ok(state.store.cache_stats()?)
}

#[tauri::command]
pub async fn clear_cache(state: State<'_, AppState>) -> AppResult<()> {
    Ok(state.proxy.clear_cache().await?)
}

#[tauri::command]
pub fn list_lx_sources(state: State<'_, AppState>) -> Vec<LxSourceMeta> {
    state.lx_store.list()
}

#[tauri::command]
pub fn import_lx_source(state: State<'_, AppState>, script: String) -> AppResult<LxSourceMeta> {
    state.lx_store.import(&script)
}

#[tauri::command]
pub fn remove_lx_source(state: State<'_, AppState>, id: String) -> AppResult<()> {
    state.lx_store.remove(&id)
}

#[tauri::command]
pub fn set_lx_source_enabled(
    state: State<'_, AppState>,
    id: String,
    enabled: bool,
) -> AppResult<LxSourceMeta> {
    state.lx_store.set_enabled(&id, enabled)
}

#[tauri::command]
pub fn set_lx_source_platforms(
    state: State<'_, AppState>,
    id: String,
    platforms: BTreeMap<String, LxPlatformCaps>,
) -> AppResult<LxSourceMeta> {
    state.lx_store.set_platforms(&id, platforms)
}

#[tauri::command]
pub fn get_lx_runner_url(state: State<'_, AppState>, id: String) -> AppResult<String> {
    if state.lx_store.get(&id).is_none() {
        return Err(crate::AppError::Lx("音源不存在".into()));
    }
    Ok(state.lx_host.runner_url(&id))
}

#[tauri::command]
pub fn prepare_lx_playback(
    state: State<'_, AppState>,
    track: Track,
    url: String,
    quality_tag: String,
) -> AppResult<PlaybackPayload> {
    playback::prepare_lx(&state.store, &state.proxy, track, &url, &quality_tag)
}

#[tauri::command]
pub fn export_backup(
    state: State<'_, AppState>,
    include_cookies: Option<bool>,
) -> AppResult<String> {
    Ok(state
        .store
        .export_backup_json_with_cookies(include_cookies.unwrap_or(false))?)
}

#[tauri::command]
pub async fn import_backup(
    state: State<'_, AppState>,
    json: String,
    include_cookies: Option<bool>,
) -> AppResult<()> {
    state
        .import_backup(&json, include_cookies.unwrap_or(false))
        .await
}

#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub fn sync_media_metadata(
    media: State<'_, MediaBridge>,
    title: Option<String>,
    artist: Option<String>,
    album: Option<String>,
    cover_url: Option<String>,
    duration_ms: u64,
    is_playing: bool,
    position_ms: u64,
) -> AppResult<()> {
    media.sync(
        title.as_deref(),
        artist.as_deref(),
        album.as_deref(),
        cover_url.as_deref(),
        duration_ms,
        is_playing,
        position_ms,
    );
    Ok(())
}

#[tauri::command]
pub fn get_cover_proxy_url(state: State<'_, AppState>, url: String) -> String {
    state.proxy.cover_url(&url)
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_minimize(window: Window) -> AppResult<()> {
    Ok(window.minimize()?)
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn window_minimize() -> AppResult<()> {
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_toggle_maximize(window: Window) -> AppResult<()> {
    if window.is_maximized()? {
        window.unmaximize()?;
    } else {
        window.maximize()?;
    }
    Ok(())
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn window_toggle_maximize() -> AppResult<()> {
    Ok(())
}

#[cfg(desktop)]
#[tauri::command]
pub fn window_close(window: Window) -> AppResult<()> {
    Ok(window.close()?)
}

#[cfg(not(desktop))]
#[tauri::command]
pub fn window_close() -> AppResult<()> {
    Ok(())
}

#[tauri::command]
pub fn native_audio_available() -> bool {
    MobileAudio::<tauri::Wry>::is_available()
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_audio_load(app: AppHandle, payload: NativeLoadPayload) -> AppResult<()> {
    app.state::<MobileAudio<tauri::Wry>>()
        .load(payload)
        .await
        .map_err(crate::AppError::NativeAudio)
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub fn native_audio_load(payload: NativeLoadPayload) -> AppResult<()> {
    let _ = payload;
    Ok(())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_audio_play(app: AppHandle) -> AppResult<()> {
    app.state::<MobileAudio<tauri::Wry>>()
        .play()
        .await
        .map_err(crate::AppError::NativeAudio)
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub fn native_audio_play() -> AppResult<()> {
    Ok(())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_audio_pause(app: AppHandle) -> AppResult<()> {
    app.state::<MobileAudio<tauri::Wry>>()
        .pause()
        .await
        .map_err(crate::AppError::NativeAudio)
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub fn native_audio_pause() -> AppResult<()> {
    Ok(())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_audio_seek(app: AppHandle, payload: SeekPayload) -> AppResult<()> {
    app.state::<MobileAudio<tauri::Wry>>()
        .seek(payload)
        .await
        .map_err(crate::AppError::NativeAudio)
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub fn native_audio_seek(payload: SeekPayload) -> AppResult<()> {
    let _ = payload;
    Ok(())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_audio_set_volume(app: AppHandle, payload: VolumePayload) -> AppResult<()> {
    app.state::<MobileAudio<tauri::Wry>>()
        .set_volume(payload)
        .await
        .map_err(crate::AppError::NativeAudio)
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub fn native_audio_set_volume(payload: VolumePayload) -> AppResult<()> {
    let _ = payload;
    Ok(())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_audio_set_loop(app: AppHandle, payload: LoopPayload) -> AppResult<()> {
    app.state::<MobileAudio<tauri::Wry>>()
        .set_loop(payload)
        .await
        .map_err(crate::AppError::NativeAudio)
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub fn native_audio_set_loop(payload: LoopPayload) -> AppResult<()> {
    let _ = payload;
    Ok(())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_audio_get_state(app: AppHandle) -> AppResult<NativeAudioState> {
    app.state::<MobileAudio<tauri::Wry>>()
        .get_state()
        .await
        .map_err(crate::AppError::NativeAudio)
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub fn native_audio_get_state() -> AppResult<NativeAudioState> {
    Ok(NativeAudioState::default())
}

#[cfg(target_os = "android")]
#[tauri::command]
pub async fn native_set_status_bar_style(app: AppHandle, payload: StatusBarPayload) -> AppResult<()> {
    app.state::<MobileAudio<tauri::Wry>>()
        .set_status_bar_style(payload)
        .await
        .map_err(crate::AppError::NativeAudio)
}

#[cfg(not(target_os = "android"))]
#[tauri::command]
pub fn native_set_status_bar_style(payload: StatusBarPayload) -> AppResult<()> {
    let _ = payload;
    Ok(())
}

#[tauri::command]
pub fn get_app_version() -> String {
    updater::current_version()
}

#[tauri::command]
pub async fn check_app_update() -> AppResult<UpdateCheckResult> {
    updater::check_update().await
}

#[tauri::command]
pub async fn install_app_update(
    app: AppHandle,
    url: String,
    sha256: String,
    version: String,
) -> AppResult<UpdateInstallOutcome> {
    updater::install_update(&app, url, sha256, version).await
}
