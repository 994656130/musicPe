mod commands;
mod lx;
mod mobile_audio;
mod playback;
mod smtc;
mod updater;
#[cfg(test)]
mod tests;
#[cfg(desktop)]
mod tray;

use std::path::Path;
use std::sync::Arc;

use parking_lot::Mutex;
use player_engine::{EngineError, QueueManager, QueueState, Store, StreamProxy};
use provider_core::{AuthAccount, MusicProvider, Platform, ProviderError};
use provider_netease::NeteaseProvider;
use provider_qqmusic::QqMusicProvider;
use serde::Serialize;
use tauri::Manager;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error(transparent)]
    Engine(#[from] EngineError),
    #[error(transparent)]
    Provider(#[from] ProviderError),
    #[error("窗口操作失败")]
    Window(#[from] tauri::Error),
    #[error("请选择另一平台上可播放的歌曲")]
    InvalidFallback,
    #[error("无法创建应用目录")]
    Directory(#[from] std::io::Error),
    #[error("音频引擎错误：{0}")]
    NativeAudio(String),
    #[error("{0}")]
    Update(String),
    #[error("{0}")]
    Lx(String),
}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

pub type AppResult<T> = Result<T, AppError>;

pub struct AppState {
    store: Store,
    queue: Mutex<QueueManager>,
    proxy: StreamProxy,
    netease: NeteaseProvider,
    qqmusic: QqMusicProvider,
    lx_store: Arc<lx::LxStore>,
    lx_host: lx::LxHost,
}

impl AppState {
    async fn open(dir: &Path) -> AppResult<Self> {
        std::fs::create_dir_all(dir)?;
        let store = Store::open(dir.join("musicpe.db"))?;
        let lx_store = Arc::new(lx::LxStore::open(dir)?);
        let lx_host = lx::LxHost::start(lx_store.clone()).await?;
        let state = Self {
            queue: Mutex::new(QueueManager::new(store.queue()?)?),
            proxy: StreamProxy::start(dir, store.clone()).await?,
            netease: NeteaseProvider::new()?,
            qqmusic: QqMusicProvider::new()?,
            lx_store,
            lx_host,
            store,
        };
        state.restore_accounts()?;
        Ok(state)
    }

    fn provider(&self, platform: Platform) -> &dyn MusicProvider {
        match platform {
            Platform::Netease => &self.netease,
            Platform::QqMusic => &self.qqmusic,
        }
    }

    fn restore_accounts(&self) -> AppResult<()> {
        let saved = self.store.accounts()?;
        self.netease.logout();
        self.qqmusic.logout();
        for entry in saved {
            match entry.account.platform {
                Platform::Netease => self.netease.load_session(entry.cookie, entry.account),
                Platform::QqMusic => self.qqmusic.load_session(entry.cookie, entry.account),
            }
        }
        Ok(())
    }

    fn save_account(&self, account: &AuthAccount) -> AppResult<()> {
        let cookie = self
            .provider(account.platform)
            .export_cookie()
            .ok_or(ProviderError::InvalidCookie)?;
        self.store.save_account(account, &cookie)?;
        Ok(())
    }

    fn change_queue(
        &self,
        change: impl FnOnce(&mut QueueManager) -> player_engine::Result<()>,
    ) -> AppResult<QueueState> {
        let mut queue = self.queue.lock();
        let mut updated = queue.clone();
        change(&mut updated)?;
        self.store.save_queue(updated.state())?;
        *queue = updated;
        Ok(queue.state().clone())
    }

    async fn import_backup(&self, json: &str, include_cookies: bool) -> AppResult<()> {
        {
            let mut queue = self.queue.lock();
            self.store
                .import_backup_json_with_cookies(json, include_cookies)?;
            *queue = QueueManager::new(self.store.queue()?)?;
        }
        if include_cookies {
            self.restore_accounts()?;
        }
        self.proxy.trim_cache().await?;
        Ok(())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default().plugin(mobile_audio::init());
    #[cfg(desktop)]
    let builder = builder.plugin(
        tauri_plugin_global_shortcut::Builder::new()
            .with_handler(on_global_shortcut)
            .build(),
    );
    let result = builder
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(tauri::async_runtime::block_on(AppState::open(&dir))?);
            app.manage(smtc::MediaBridge::new(app.handle()));
            #[cfg(desktop)]
            {
                tray::setup(app)?;
                register_close_behaviour(app)?;
                register_media_shortcuts(app.handle());
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_accounts,
            commands::start_qr_login,
            commands::poll_qr_login,
            commands::login_with_cookie,
            commands::logout_account,
            commands::get_home_feed,
            commands::get_user_playlists,
            commands::get_playlist_detail,
            commands::search_music,
            commands::get_lyrics,
            commands::prepare_track_playback,
            commands::search_fallback_candidates,
            commands::set_manual_fallback,
            commands::clear_fallback,
            commands::get_queue,
            commands::set_queue,
            commands::enqueue_next,
            commands::append_queue,
            commands::remove_from_queue,
            commands::reorder_queue,
            commands::set_queue_index,
            commands::queue_next,
            commands::queue_prev,
            commands::toggle_shuffle,
            commands::cycle_repeat,
            commands::cycle_playback_mode,
            commands::get_recent_tracks,
            commands::get_settings,
            commands::update_settings,
            commands::get_cache_stats,
            commands::clear_cache,
            commands::list_lx_sources,
            commands::import_lx_source,
            commands::remove_lx_source,
            commands::set_lx_source_enabled,
            commands::set_lx_source_platforms,
            commands::get_lx_runner_url,
            commands::prepare_lx_playback,
            commands::export_backup,
            commands::import_backup,
            commands::sync_media_metadata,
            commands::get_cover_proxy_url,
            commands::window_minimize,
            commands::window_toggle_maximize,
            commands::window_close,
            commands::native_audio_available,
            commands::native_audio_load,
            commands::native_audio_play,
            commands::native_audio_pause,
            commands::native_audio_seek,
            commands::native_audio_set_volume,
            commands::native_audio_set_loop,
            commands::native_audio_get_state,
            commands::native_set_status_bar_style,
            commands::get_app_version,
            commands::check_app_update,
            commands::install_app_update,
        ])
        .run(tauri::generate_context!());
    if let Err(error) = result {
        eprintln!("MusicPe 启动失败：{error}");
    }
}

/// 关闭窗口时按设置隐藏到托盘或直接退出
#[cfg(desktop)]
fn register_close_behaviour(app: &tauri::App) -> tauri::Result<()> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(());
    };
    let handle = app.handle().clone();
    window.on_window_event(move |event| {
        let tauri::WindowEvent::CloseRequested { api, .. } = event else {
            return;
        };
        let minimize = handle
            .state::<AppState>()
            .store
            .settings()
            .map(|s| s.minimize_to_tray)
            .unwrap_or(true);
        if !minimize {
            return;
        }
        api.prevent_close();
        if let Some(window) = handle.get_webview_window("main") {
            let _ = window.hide();
        }
    });
    Ok(())
}

#[cfg(desktop)]
fn register_media_shortcuts(app: &tauri::AppHandle) {
    use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Shortcut};
    for code in [
        Code::MediaPlayPause,
        Code::MediaTrackPrevious,
        Code::MediaTrackNext,
    ] {
        // 热键被其他程序占用时静默跳过，不影响启动
        let _ = app.global_shortcut().register(Shortcut::new(None, code));
    }
}

#[cfg(desktop)]
fn on_global_shortcut(
    app: &tauri::AppHandle,
    shortcut: &tauri_plugin_global_shortcut::Shortcut,
    event: tauri_plugin_global_shortcut::ShortcutEvent,
) {
    use tauri::Emitter;
    use tauri_plugin_global_shortcut::{Code, ShortcutState};
    if event.state != ShortcutState::Pressed {
        return;
    }
    let action = match shortcut.key {
        Code::MediaPlayPause => "toggle",
        Code::MediaTrackPrevious => "prev",
        Code::MediaTrackNext => "next",
        _ => return,
    };
    let _ = app.emit("media:control", action);
}
