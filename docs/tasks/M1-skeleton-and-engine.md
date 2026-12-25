# 任务单 M1：搭建 Tauri v2 + Rust Cargo Workspace 与核心播放引擎

> **工作目录**：`d:\musicPe`（Windows，已初始化 Git `main` 分支）  
> **前置环境（已验证就位）**：`rustc 1.97.0` / `cargo 1.97.0` 位于 `$env:USERPROFILE\.cargo\bin`（执行 `cargo` 前如未在 PATH 中请先执行 `$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"`）；已装 `VS 2022 BuildTools (C++ x64)`、`WebView2 159`、`Node`、`pnpm`。  
> **严格范围**：仅完成 M1 骨架与核心引擎，**不要提前编写 M2 的平台加密逆向细节或 M3 的复杂视觉页面**。

---

## 一、交付清单

### 1. 仓库根目录与 Cargo Workspace
- 创建 `.gitignore`：忽略 `node_modules/`、`dist/`、`target/`、`*.db`、`*.sqlite*`、`.env*`、`.DS_Store`。
- 创建根 `Cargo.toml`：`[workspace] resolver = "2"`，包含 5 个成员：
  - `crates/provider-core`
  - `crates/provider-netease`
  - `crates/provider-qqmusic`
  - `crates/player-engine`
  - `src-tauri`
- 全局依赖约束：
  - `reqwest` 统一使用 `default-features = false, features = ["json", "cookies", "rustls-tls", "gzip", "stream"]`（不依赖系统 OpenSSL）。
  - `rusqlite` 启用 `features = ["bundled"]`（不依赖外部 SQLite DLL）。

### 2. `crates/provider-core`（纯领域模型 + 协议 Trait + 歌词解析）
- 所有跨 IPC 传输结构体统一 `#[serde(rename_all = "camelCase")]`：
  - `Platform`：`Netease`（`netease`）| `QqMusic`（`qqmusic`）
  - `AudioQuality`：`Standard` | `High` | `Lossless` | `HiRes`
  - `Artist { id, name }`、`Album { id, name, cover_url }`
  - `Track { id, platform, raw_id, title, artists, album, duration_ms, cover_url, playable, vip_required }`（`id` 格式建议 `"{platform}:{raw_id}"`）
  - `Playlist { id, platform, raw_id, name, cover_url, track_count, play_count, creator, description }`
  - `HomeFeed { platform, daily_tracks, everyone_listening, recommended_playlists, charts }`
  - `SearchResult { tracks, playlists, has_more }`
  - `LyricWord { start_ms, duration_ms, text }`、`LyricLine { start_ms, duration_ms, text, translation, words }`、`LyricDocument { lines, has_word_timing, has_translation }`
  - `StreamInfo { url, headers: HashMap<String, String>, quality, format, bitrate_kbps, expires_at_ms }`
  - `AuthAccount { platform, uid, nickname, avatar_url, vip_label, is_logged_in }`
  - `QrLoginSession { platform, key, qr_image_data_url, qr_url }`
  - `QrLoginStatus`：`Waiting` | `Scanned { nickname }` | `Confirmed(AuthAccount)` | `Expired`
  - `FallbackMatch { source_platform, source_track_id, target_track, score, manual }`
  - `ProviderError`（使用 `thiserror`：网络错误、未登录、无版权/灰歌、风控/限频、解析错误、未实现等）
- 定义 `#[async_trait] pub trait MusicProvider: Send + Sync`：
  - `platform(&self) -> Platform`
  - `restore_cookie(&self, cookie: &str) -> Result<Option<AuthAccount>, ProviderError>`
  - `export_cookie(&self) -> Option<String>`
  - `current_account(&self) -> Option<AuthAccount>`
  - `logout(&self)`
  - `start_qr_login(&self) -> Result<QrLoginSession, ProviderError>`
  - `poll_qr_login(&self, key: &str) -> Result<QrLoginStatus, ProviderError>`
  - `login_with_cookie(&self, cookie: &str) -> Result<AuthAccount, ProviderError>`
  - `home_feed(&self) -> Result<HomeFeed, ProviderError>`
  - `user_playlists(&self) -> Result<Vec<Playlist>, ProviderError>`
  - `playlist_detail(&self, raw_id: &str) -> Result<(Playlist, Vec<Track>), ProviderError>`
  - `search(&self, keyword: &str, limit: usize, offset: usize) -> Result<SearchResult, ProviderError>`
  - `lyrics(&self, raw_id: &str) -> Result<LyricDocument, ProviderError>`
  - `resolve_stream(&self, raw_id: &str, quality: AudioQuality) -> Result<StreamInfo, ProviderError>`
- `lyrics.rs`：实现标准 LRC、网易云 YRC（逐字 `[lineStart,lineDur](wordStart,wordDur,0)字`）、QQ 音乐 QRC（逐字 `[lineStart,lineDur]字(wordStart,wordDur)`）解析与译文时间轴对齐合并，并补齐单元测试。

### 3. `crates/provider-netease` 与 `crates/provider-qqmusic`（M1 编译就绪骨架）
- 各自独立 crate，封装 `reqwest::Client` 与轻量最小请求间隔限流器（防触发平台风控）。
- 实现 `MusicProvider` trait，M1 阶段先保留账号/Cookie 内存态与占位实现（未实现的平台接口返回 `ProviderError::NotImplemented`），确保整个 Workspace 无告警编译通过。

### 4. `crates/player-engine`（SQLite + 统一队列 + 灰歌匹配器 + 本地 HTTP 缓存代理）
- **`store.rs`（SQLite 持久化）**：
  - 建表：`accounts`（platform, cookie, account_json, updated_at）、`settings`（单行 JSON：`preferredQuality`, `cacheLimitMb`, `volume`, `reducedMotion`）、`queue_state`、`recent_tracks`（按播放时间倒序，保留最近 200 条）、`fallback_mappings`（source_track_id -> target_track_json, score, manual, updated_at）、`cache_entries`（cache_key, file_name, size_bytes, content_type, last_accessed_at）。
  - 提供 `export_backup_json()` / `import_backup_json()`（导出/导入设置、队列、最近播放与灰歌映射；不包含敏感 Cookie 除非显式传参）。
- **`queue.rs`（统一跨源队列）**：
  - `RepeatMode`：`List` | `Single` | `Off`
  - `QueueState { items: Vec<Track>, current_index: Option<usize>, repeat_mode, shuffle }`
  - 操作：`set_queue`, `append`, `insert_next`, `remove`, `reorder(from, to)`, `set_current(index)`, `next(auto_advance)`, `prev()`, `toggle_shuffle()`, `cycle_repeat()`，带完整单元测试。
- **`matcher.rs`（跨源灰歌替补打分器）**：
  - `score_candidate(origin: &Track, candidate: &Track) -> f32`、`rank_candidates`、`pick_best_fallback`。
  - 标准化歌名（大小写、全角半角、多余空格、常见括号附注），计算歌名匹配度 + 歌手集合交集 + 时长误差（`<= 3000ms` 高分，`<= 8000ms` 中等，`> 12000ms` 强惩罚）。
  - 若 `origin.title` 不含 `live / 现场 / 伴奏 / instrumental / dj / remix / 翻唱 / cover / karaoke`，则对候选命中这些词施加强降权。
  - 补齐覆盖正反案例的单元测试。
- **`proxy.rs`（本地环回流式缓存代理）**：
  - 绑定 `127.0.0.1:0`（自动随机端口），生成启动期随机 `token` 校验参数。
  - 路由：`GET /stream/{key}?token={token}`。
  - 注册流接口 `register_stream(key, StreamInfo) -> String` 返回完整本地播放 URL。
  - 命中本地 `<app_data>/audio_cache` 时：直接响应完整文件或标准 `206 Partial Content`（正确返回 `Accept-Ranges: bytes`、`Content-Range`、`Content-Length`、`Content-Type`），并更新 SQLite LRU 访问时间。
  - 未命中时：携带 `StreamInfo.headers`（`Referer` / `User-Agent` / `Cookie`）向上游请求；支持 `Range` 透传即时拖动；完整 `200` 拉取时流式转发的同时写入临时文件，完成后原子重命名入缓存并按 `cache_limit_mb` 淘汰最久未访问文件。
  - 编写集成测试：启动本地 mock HTTP 上游，验证自定义头透传、`200` 首播落盘缓存、二次命中缓存、`206 Partial Content` 分片 Seek 以及超过容量上限后的 LRU 淘汰。

### 5. `src-tauri`（Tauri v2 宿主与 IPC 命令）
- 完整 Tauri v2 配置：`Cargo.toml`、`build.rs`、`tauri.conf.json`、`capabilities/default.json`、`icons/`（生成有效的 PNG 与 ICO 占位图标确保编译通过）。
- 窗口设置：`title: "MusicPe"`、`decorations: false`、`width: 1180`、`height: 760`、`minWidth: 380`、`minHeight: 640`。
- `AppState` 装配 `Store`、`QueueManager`、`StreamProxy`、`NeteaseProvider`、`QqMusicProvider`，启动时自动从 SQLite 恢复双平台 Cookie、队列与设置。
- 暴露强类型 `#[tauri::command]`：
  - 账号：`get_accounts`, `start_qr_login`, `poll_qr_login`, `login_with_cookie`, `logout_account`
  - 音乐内容：`get_home_feed`, `get_user_playlists`, `get_playlist_detail`, `search_music`, `get_lyrics`
  - 播放与灰歌替补：`prepare_track_playback(track, quality)`（若原平台无版权则自动查本地映射或搜另一已登录平台并走 `matcher` 替补，注册本地代理并返回 `PlaybackPayload { proxyUrl, resolvedTrack, fallbackMatch, quality, format, bitrateKbps }`）、`search_fallback_candidates(track)`、`set_manual_fallback(sourceTrack, targetTrack)`、`clear_fallback(sourceTrackId)`
  - 队列与历史：`get_queue`, `set_queue`, `enqueue_next`, `append_queue`, `remove_from_queue`, `reorder_queue`, `set_queue_index`, `queue_next`, `queue_prev`, `toggle_shuffle`, `cycle_repeat`, `get_recent_tracks`
  - 设置与缓存：`get_settings`, `update_settings`, `get_cache_stats`, `clear_cache`, `export_backup`, `import_backup`
  - 窗口：`window_minimize`, `window_toggle_maximize`, `window_close`

### 6. 前端基础骨架（`pnpm` + React + TypeScript + Vite）
- 极简依赖：`react`、`react-dom`、`lucide-react`、`@tauri-apps/api` 及必要 devDependencies（`typescript`、`vite`、`@vitejs/plugin-react`、`@types/react`、`@types/react-dom`）。
- `src/types/music.ts` 与 `src/services/tauri.ts` 完整映射全部 Rust 数据结构与 IPC 命令。
- `src/App.tsx` 保持极简干净启动壳（M3 再实现完整视觉页面），无任何说明文案。

---

## 二、硬性约束（必须遵守）
1. **禁止过度防御与无效检查**：严格按范围最小实现，只在外部边界（用户输入、上游网络、文件/SQLite IO）校验，禁止冗余判空、无依据兜底和吞错 `try/catch`。
2. **界面零说明文案**：前端不写任何介绍文字、引导横幅或教学注释。
3. **运行路径零 `unwrap()`**：非测试代码妥善传播错误，无编译 warning 残留。
4. **自然中文**：所有错误文案简短直白，不出现技术黑话。

---

## 三、验收命令（完成后必须全部实测通过并附结果）
```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
pnpm install
pnpm build
cargo test --workspace
cargo check --workspace
```
完成后汇报：目录结构、关键接口摘要，以及每条验收命令的真实通过结果。
