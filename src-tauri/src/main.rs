#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod playback;
#[cfg(test)]
mod tests;

use std::{path::Path, process::ExitCode};

use parking_lot::Mutex;
use player_engine::{EngineError, QueueManager, QueueState, Store, StreamProxy};
use provider_core::{AuthAccount, MusicProvider, Platform, ProviderError};
use provider_netease::NeteaseProvider;
use provider_qqmusic::QqMusicProvider;
use serde::Serialize;
use tauri::Manager;
use thiserror::Error;

#[derive(Debug, Error)]
enum AppError {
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
}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

type AppResult<T> = Result<T, AppError>;

struct AppState {
    store: Store,
    queue: Mutex<QueueManager>,
    proxy: StreamProxy,
    netease: NeteaseProvider,
    qqmusic: QqMusicProvider,
}

impl AppState {
    async fn open(dir: &Path) -> AppResult<Self> {
        std::fs::create_dir_all(dir)?;
        let store = Store::open(dir.join("musicpe.db"))?;
        let state = Self {
            queue: Mutex::new(QueueManager::new(store.queue()?)?),
            proxy: StreamProxy::start(dir, store.clone()).await?,
            netease: NeteaseProvider::new()?,
            qqmusic: QqMusicProvider::new()?,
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

fn main() -> ExitCode {
    let result = tauri::Builder::default()
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(tauri::async_runtime::block_on(AppState::open(&dir))?);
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
            commands::get_recent_tracks,
            commands::get_settings,
            commands::update_settings,
            commands::get_cache_stats,
            commands::clear_cache,
            commands::export_backup,
            commands::import_backup,
            commands::window_minimize,
            commands::window_toggle_maximize,
            commands::window_close,
        ])
        .run(tauri::generate_context!());
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("MusicPe 启动失败：{error}");
            ExitCode::FAILURE
        }
    }
}
