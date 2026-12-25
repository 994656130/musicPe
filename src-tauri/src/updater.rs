//! 应用更新：GitHub Releases 清单检测、流式下载、SHA-256 校验与原生安装。

use std::time::{Duration, Instant};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use tauri::{Emitter, Manager};
use tokio::io::{AsyncReadExt, AsyncWriteExt};

use crate::{AppError, AppResult};

pub const UPDATE_MANIFEST_URL: &str =
    "https://github.com/994656130/musicPe/releases/latest/download/latest.json";

const DOWNLOAD_FAILED: &str = "下载更新失败，请重试";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseAsset {
    pub url: String,
    pub sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReleaseManifest {
    pub version: String,
    #[serde(default)]
    pub notes: String,
    pub published_at: Option<String>,
    pub android: Option<ReleaseAsset>,
    pub windows: Option<ReleaseAsset>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub has_update: bool,
    pub notes: String,
    pub published_at: Option<String>,
    pub download_url: Option<String>,
    pub sha256: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgress {
    pub downloaded: u64,
    pub total: Option<u64>,
    pub percent: u8,
    pub stage: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInstallOutcome {
    pub status: String,
    pub message: String,
}

pub fn current_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let core = raw
        .trim()
        .trim_start_matches(['v', 'V'])
        .split(['-', '+'])
        .next()?;
    let mut parts = core.split('.');
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next()?.parse().ok()?;
    let patch = parts.next()?.parse().ok()?;
    Some((major, minor, patch))
}

fn is_newer(latest: &str, current: &str) -> bool {
    match (parse_semver(latest), parse_semver(current)) {
        (Some(latest), Some(current)) => latest > current,
        _ => false,
    }
}

fn validate_sha256(hex_str: &str) -> bool {
    hex_str.len() == 64 && hex_str.bytes().all(|b| b.is_ascii_hexdigit())
}

fn progress(downloaded: u64, total: Option<u64>, stage: &str) -> UpdateProgress {
    let percent = match total {
        Some(total) if total > 0 => (downloaded.saturating_mul(100) / total).min(100) as u8,
        _ => 0,
    };
    UpdateProgress {
        downloaded,
        total,
        percent,
        stage: stage.to_string(),
    }
}

fn package_extension() -> &'static str {
    if cfg!(target_os = "android") {
        "apk"
    } else if cfg!(target_os = "windows") {
        "exe"
    } else {
        "bin"
    }
}

pub async fn check_update() -> AppResult<UpdateCheckResult> {
    let current = current_version();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(format!("MusicPe/{current}"))
        .build()
        .map_err(|_| AppError::Update("检查更新失败，请检查网络连接".into()))?;
    let response = client
        .get(UPDATE_MANIFEST_URL)
        .send()
        .await
        .map_err(|_| AppError::Update("检查更新失败，请检查网络连接".into()))?;

    // 仓库还没有发布 Release 时视为无更新，避免首次使用就报错
    if response.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(UpdateCheckResult {
            current_version: current.clone(),
            latest_version: current,
            has_update: false,
            notes: String::new(),
            published_at: None,
            download_url: None,
            sha256: None,
        });
    }

    let manifest: ReleaseManifest = response
        .json()
        .await
        .map_err(|_| AppError::Update("检查更新失败，请检查网络连接".into()))?;

    // 按编译目标平台选择对应安装包资产
    let asset = if cfg!(target_os = "android") {
        manifest.android.as_ref()
    } else if cfg!(target_os = "windows") {
        manifest.windows.as_ref()
    } else {
        None
    };

    let asset = asset.filter(|a| a.url.starts_with("https://") && validate_sha256(&a.sha256));
    let has_update = is_newer(&manifest.version, &current) && asset.is_some();
    let asset = if has_update { asset } else { None };
    let download_url = asset.map(|a| a.url.clone());
    let sha256 = asset.map(|a| a.sha256.clone());

    Ok(UpdateCheckResult {
        current_version: current,
        latest_version: manifest.version,
        has_update,
        notes: manifest.notes,
        published_at: manifest.published_at,
        download_url,
        sha256,
    })
}

async fn file_matches_sha256(path: &std::path::Path, expected: &str) -> bool {
    let Ok(mut file) = tokio::fs::File::open(path).await else {
        return false;
    };
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        match file.read(&mut buf).await {
            Ok(0) => break,
            Ok(n) => hasher.update(&buf[..n]),
            Err(_) => return false,
        }
    }
    hex::encode(hasher.finalize()).eq_ignore_ascii_case(expected)
}

pub async fn install_update(
    app: &tauri::AppHandle,
    url: String,
    sha256: String,
    version: String,
) -> AppResult<UpdateInstallOutcome> {
    if !url.starts_with("https://") || !validate_sha256(&sha256) {
        return Err(AppError::Update("更新包信息无效".into()));
    }

    let dir = app.path().app_cache_dir()?.join("updates");
    tokio::fs::create_dir_all(&dir).await?;

    let safe_version: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        .collect();
    let file_name = format!("MusicPe-v{safe_version}.{}", package_extension());
    let final_path = dir.join(&file_name);
    let part_path = dir.join(format!("{file_name}.part"));

    // 首次授权后二次点击安装时，直接复用已校验通过的本地缓存包避免重复下载
    let cached_ready = file_matches_sha256(&final_path, &sha256).await;
    let (downloaded, total) = if cached_ready {
        let size = tokio::fs::metadata(&final_path)
            .await
            .map(|m| m.len())
            .unwrap_or(0);
        (size, Some(size))
    } else {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(15))
            .user_agent(format!("MusicPe/{}", current_version()))
            .build()
            .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
        let response = client
            .get(url.as_str())
            .send()
            .await
            .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
        if !response.status().is_success() {
            return Err(AppError::Update(DOWNLOAD_FAILED.into()));
        }

        let total = response.content_length();
        let mut hasher = Sha256::new();
        let mut downloaded: u64 = 0;
        let mut last_emit = Instant::now();
        {
            // 写入结束后立即关闭文件，保证下面可以原子重命名
            let mut file = tokio::fs::File::create(&part_path)
                .await
                .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
            let mut stream = std::pin::pin!(response.bytes_stream());
            while let Some(chunk) = stream.next().await {
                let chunk = chunk.map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
                hasher.update(&chunk[..]);
                downloaded += chunk.len() as u64;
                file.write_all(&chunk)
                    .await
                    .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
                if last_emit.elapsed() >= Duration::from_millis(100) {
                    let _ = app.emit("update:progress", progress(downloaded, total, "downloading"));
                    last_emit = Instant::now();
                }
            }
            file.flush()
                .await
                .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
        }
        let _ = app.emit("update:progress", progress(downloaded, total, "downloading"));

        let _ = app.emit(
            "update:progress",
            UpdateProgress {
                downloaded,
                total,
                percent: 100,
                stage: "verifying".into(),
            },
        );
        if !hex::encode(hasher.finalize()).eq_ignore_ascii_case(&sha256) {
            let _ = tokio::fs::remove_file(&part_path).await;
            return Err(AppError::Update("安装包校验失败，请重试".into()));
        }

        tokio::fs::rename(&part_path, &final_path)
            .await
            .map_err(|_| AppError::Update(DOWNLOAD_FAILED.into()))?;
        (downloaded, total)
    };
    let _ = app.emit(
        "update:progress",
        UpdateProgress {
            downloaded,
            total,
            percent: 100,
            stage: "installing".into(),
        },
    );

    #[cfg(target_os = "android")]
    {
        let outcome = app
            .state::<crate::mobile_audio::MobileAudio<tauri::Wry>>()
            .install_apk(crate::mobile_audio::InstallApkPayload {
                path: final_path.to_string_lossy().into_owned(),
            })
            .await
            .map_err(AppError::Update)?;
        Ok(UpdateInstallOutcome {
            status: outcome.status,
            message: outcome.message,
        })
    }

    #[cfg(target_os = "windows")]
    {
        launch_windows_self_update(app, &final_path)?;
        Ok(UpdateInstallOutcome {
            status: "installing".into(),
            message: "正在更新并重启".into(),
        })
    }

    #[cfg(not(any(target_os = "android", target_os = "windows")))]
    {
        Err(AppError::Update("当前平台暂不支持应用内自动安装".into()))
    }
}

/// 用后台脚本等待旧进程退出后替换可执行文件并重新启动
#[cfg(target_os = "windows")]
#[allow(clippy::zombie_processes)] // 更新脚本需在旧进程退出后独立运行，不等待其结束
fn launch_windows_self_update(app: &tauri::AppHandle, package: &std::path::Path) -> AppResult<()> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let current_exe = std::env::current_exe()
        .map_err(|_| AppError::Update("无法定位当前程序，请手动重启后重试".into()))?;
    let pid = std::process::id();
    let dir = package
        .parent()
        .ok_or_else(|| AppError::Update(DOWNLOAD_FAILED.into()))?;
    let script_path = dir.join("apply-update.cmd");
    std::fs::write(&script_path, windows_update_script(&current_exe, package, pid))
        .map_err(|_| AppError::Update("无法写入更新脚本，请重试".into()))?;

    std::process::Command::new("cmd")
        .arg("/C")
        .arg(&script_path)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|_| AppError::Update("无法启动更新程序，请重试".into()))?;

    // 先让 IPC 正常返回结果，再退出进程交给脚本替换文件
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_millis(350)).await;
        handle.exit(0);
    });
    Ok(())
}

#[cfg(target_os = "windows")]
fn windows_update_script(
    target: &std::path::Path,
    package: &std::path::Path,
    pid: u32,
) -> String {
    let target = target.display();
    let package = package.display();
    format!(
        "@echo off\r\n\
         chcp 65001 >nul\r\n\
         set \"TARGET={target}\"\r\n\
         set \"PKG={package}\"\r\n\
         set \"BAK=%TARGET%.bak\"\r\n\
         set \"TRY=0\"\r\n\
         :wait\r\n\
         tasklist /FI \"PID eq {pid}\" /NH 2>nul | find \"{pid}\" >nul\r\n\
         if errorlevel 1 goto ready\r\n\
         set /a TRY+=1\r\n\
         if %TRY% GEQ 30 goto ready\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         goto wait\r\n\
         :ready\r\n\
         copy /Y \"%TARGET%\" \"%BAK%\" >nul\r\n\
         set \"TRY=0\"\r\n\
         :copy\r\n\
         copy /Y \"%PKG%\" \"%TARGET%\" >nul\r\n\
         if not errorlevel 1 goto done\r\n\
         set /a TRY+=1\r\n\
         if %TRY% GEQ 30 goto rollback\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         goto copy\r\n\
         :rollback\r\n\
         copy /Y \"%BAK%\" \"%TARGET%\" >nul\r\n\
         del \"%BAK%\" >nul 2>&1\r\n\
         del \"%PKG%\" >nul 2>&1\r\n\
         goto end\r\n\
         :done\r\n\
         del \"%BAK%\" >nul 2>&1\r\n\
         del \"%PKG%\" >nul 2>&1\r\n\
         start \"\" \"%TARGET%\"\r\n\
         :end\r\n\
         (goto) 2>nul & del \"%~f0\"\r\n"
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_semver_handles_prefix_and_suffix() {
        assert_eq!(parse_semver("1.2.3"), Some((1, 2, 3)));
        assert_eq!(parse_semver("v2.0.0"), Some((2, 0, 0)));
        assert_eq!(parse_semver("V0.1.10"), Some((0, 1, 10)));
        assert_eq!(parse_semver("1.4.2-beta.1"), Some((1, 4, 2)));
        assert_eq!(parse_semver("1.4.2+build.7"), Some((1, 4, 2)));
        assert_eq!(parse_semver("1.4"), None);
        assert_eq!(parse_semver("abc"), None);
    }

    #[test]
    fn detects_newer_versions() {
        assert!(is_newer("0.1.1", "0.1.0"));
        assert!(is_newer("1.0.0", "0.9.9"));
        assert!(is_newer("v2.0.0", "1.9.9"));
        assert!(!is_newer("0.1.0", "0.1.0"));
        assert!(!is_newer("0.1.0", "0.2.0"));
        assert!(!is_newer("bad", "0.1.0"));
    }

    #[test]
    fn validates_sha256_shape() {
        let hex_digest = "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08";
        assert!(validate_sha256(hex_digest));
        assert!(validate_sha256(&hex_digest.to_uppercase()));
        assert!(!validate_sha256(&hex_digest[..63]));
        assert!(!validate_sha256(&"z".repeat(64)));
    }

    #[test]
    fn deserializes_manifest() {
        let json = r#"{
            "version": "0.2.0",
            "notes": "修复若干问题",
            "publishedAt": "2026-01-01T00:00:00Z",
            "android": {
                "url": "https://example.com/MusicPe.apk",
                "sha256": "9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08"
            },
            "windows": null
        }"#;
        let manifest: ReleaseManifest = serde_json::from_str(json).expect("manifest");
        assert_eq!(manifest.version, "0.2.0");
        assert_eq!(manifest.notes, "修复若干问题");
        assert_eq!(manifest.android.expect("android").url, "https://example.com/MusicPe.apk");
        assert!(manifest.windows.is_none());

        let minimal: ReleaseManifest =
            serde_json::from_str(r#"{ "version": "1.0.0" }"#).expect("minimal");
        assert!(minimal.notes.is_empty());
        assert!(minimal.published_at.is_none());
    }
}
