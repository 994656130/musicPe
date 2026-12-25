//! 系统媒体控制桥接：Windows 走 SMTC，其余平台为空实现。

#[cfg(target_os = "windows")]
mod platform {
    use std::time::Duration;

    use parking_lot::Mutex;
    use souvlaki::{
        MediaControlEvent, MediaControls, MediaMetadata, MediaPlayback, MediaPosition,
        PlatformConfig,
    };
    use tauri::{AppHandle, Emitter, Manager};

    pub struct MediaBridge {
        controls: Mutex<Option<MediaControls>>,
    }

    impl MediaBridge {
        pub fn new(app: &AppHandle) -> Self {
            Self {
                controls: Mutex::new(Self::build(app)),
            }
        }

        /// 绑定主窗口句柄并挂接事件；初始化失败时降级为空，不阻断启动
        fn build(app: &AppHandle) -> Option<MediaControls> {
            let hwnd = app.get_webview_window("main")?.hwnd().ok()?;
            let mut controls = MediaControls::new(PlatformConfig {
                display_name: "MusicPe",
                dbus_name: "musicpe",
                hwnd: Some(hwnd.0),
            })
            .ok()?;
            let handle = app.clone();
            controls
                .attach(move |event| {
                    if let Some(action) = action_name(event) {
                        let _ = handle.emit("media:control", action);
                    }
                })
                .ok()?;
            Some(controls)
        }

        #[allow(clippy::too_many_arguments)]
        pub fn sync(
            &self,
            title: Option<&str>,
            artist: Option<&str>,
            album: Option<&str>,
            cover_url: Option<&str>,
            duration_ms: u64,
            is_playing: bool,
            position_ms: u64,
        ) {
            let mut guard = self.controls.lock();
            let Some(controls) = guard.as_mut() else {
                return;
            };
            let Some(title) = title else {
                let _ = controls.set_playback(MediaPlayback::Stopped);
                return;
            };
            let progress = MediaPosition(Duration::from_millis(position_ms));
            let playback = if is_playing {
                MediaPlayback::Playing {
                    progress: Some(progress),
                }
            } else {
                MediaPlayback::Paused {
                    progress: Some(progress),
                }
            };
            if controls.set_playback(playback).is_err() {
                return;
            }
            let duration = Some(Duration::from_millis(duration_ms));
            let metadata = MediaMetadata {
                title: Some(title),
                artist,
                album,
                cover_url,
                duration,
            };
            if controls.set_metadata(metadata).is_err() {
                // 封面地址不可用时退回纯文本，保证标题与时长照常显示
                let _ = controls.set_metadata(MediaMetadata {
                    title: Some(title),
                    artist,
                    album,
                    cover_url: None,
                    duration,
                });
            }
        }
    }

    fn action_name(event: MediaControlEvent) -> Option<&'static str> {
        match event {
            MediaControlEvent::Play => Some("play"),
            MediaControlEvent::Pause => Some("pause"),
            MediaControlEvent::Toggle => Some("toggle"),
            MediaControlEvent::Next => Some("next"),
            MediaControlEvent::Previous => Some("prev"),
            MediaControlEvent::Stop => Some("stop"),
            _ => None,
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod platform {
    pub struct MediaBridge;

    impl MediaBridge {
        pub fn new(_app: &tauri::AppHandle) -> Self {
            Self
        }

        #[allow(clippy::too_many_arguments)]
        pub fn sync(
            &self,
            _title: Option<&str>,
            _artist: Option<&str>,
            _album: Option<&str>,
            _cover_url: Option<&str>,
            _duration_ms: u64,
            _is_playing: bool,
            _position_ms: u64,
        ) {
        }
    }
}

pub use platform::MediaBridge;
