//! Android Media3 原生音频桥接：Android 转发到 Kotlin 插件，其余平台为空实现。

use serde::{Deserialize, Serialize};
use tauri::{Runtime, plugin::TauriPlugin};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeLoadPayload {
    pub url: String,
    pub title: String,
    pub artist: String,
    pub album: Option<String>,
    pub cover_url: Option<String>,
    pub duration_ms: u64,
    pub autoplay: bool,
    pub loop_one: bool,
    pub volume: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NativeAudioState {
    pub is_playing: bool,
    pub position_ms: u64,
    pub duration_ms: u64,
    pub volume: f32,
    pub loop_one: bool,
}

impl Default for NativeAudioState {
    fn default() -> Self {
        Self {
            is_playing: false,
            position_ms: 0,
            duration_ms: 0,
            volume: 1.0,
            loop_one: false,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SeekPayload {
    pub position_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumePayload {
    pub volume: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LoopPayload {
    pub loop_one: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StatusBarPayload {
    pub light_icons: bool,
}

#[cfg_attr(not(target_os = "android"), allow(dead_code))]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallApkPayload {
    pub path: String,
}

#[cfg_attr(not(target_os = "android"), allow(dead_code))]
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InstallApkResult {
    pub status: String,
    pub message: String,
}

#[cfg(target_os = "android")]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EmptyPayload {}

/// Android 下持有 Kotlin 插件句柄，其余平台不持有任何状态
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
pub struct MobileAudio<R: Runtime>(
    #[cfg(target_os = "android")] tauri::plugin::PluginHandle<R>,
    #[cfg(not(target_os = "android"))] std::marker::PhantomData<R>,
);

impl<R: Runtime> MobileAudio<R> {
    pub fn is_available() -> bool {
        cfg!(target_os = "android")
    }
}

#[cfg(target_os = "android")]
impl<R: Runtime> MobileAudio<R> {
    async fn call<T, P>(&self, command: &str, payload: P) -> Result<T, String>
    where
        T: serde::de::DeserializeOwned + Send,
        P: Serialize,
    {
        self.0
            .run_mobile_plugin_async(command, payload)
            .await
            .map_err(|error| error.to_string())
    }

    pub async fn load(&self, payload: NativeLoadPayload) -> Result<(), String> {
        self.call("load", payload).await
    }

    pub async fn play(&self) -> Result<(), String> {
        self.call("play", EmptyPayload {}).await
    }

    pub async fn pause(&self) -> Result<(), String> {
        self.call("pause", EmptyPayload {}).await
    }

    pub async fn seek(&self, payload: SeekPayload) -> Result<(), String> {
        self.call("seek", payload).await
    }

    pub async fn set_volume(&self, payload: VolumePayload) -> Result<(), String> {
        self.call("setVolume", payload).await
    }

    pub async fn set_loop(&self, payload: LoopPayload) -> Result<(), String> {
        self.call("setLoop", payload).await
    }

    pub async fn get_state(&self) -> Result<NativeAudioState, String> {
        self.call("getState", EmptyPayload {}).await
    }

    pub async fn set_status_bar_style(&self, payload: StatusBarPayload) -> Result<(), String> {
        self.call("setStatusBarStyle", payload).await
    }

    pub async fn install_apk(&self, payload: InstallApkPayload) -> Result<InstallApkResult, String> {
        self.call("installApk", payload).await
    }
}

#[cfg(target_os = "android")]
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    use tauri::Manager;

    tauri::plugin::Builder::new("media3")
        .setup(|app, api| {
            let handle = api.register_android_plugin("com.musicpe.app", "Media3Plugin")?;
            app.manage(MobileAudio(handle));
            Ok(())
        })
        .build()
}

#[cfg(not(target_os = "android"))]
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("media3").build()
}
