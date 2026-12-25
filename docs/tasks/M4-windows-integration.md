# 任务单 M4：Windows 系统媒体控制（SMTC）、托盘、快捷键与全链路总验收

> **前置条件**：M1–M3 已完成，`pnpm build` 与 `cargo check --workspace` 全绿。  
> **工作目录**：`d:\musicPe`（执行 `cargo` 前如 PATH 未包含请先加 `$env:USERPROFILE\.cargo\bin`）。

---

## 一、交付清单

### 1. Windows 系统媒体控制（SMTC）
- 在 `src-tauri` 接入 `souvlaki`（仅 `#[cfg(target_os = "windows")]` 启用，保持跨端与 Phase 2 Android 编译干净）。
- 绑定原生窗口句柄，实现：
  - 实时同步当前播放曲目元数据（歌名、艺人、专辑、封面 URL、时长）与播放状态（Playing / Paused / Stopped）及进度。
  - 响应 Windows 锁屏/音量浮层/键盘媒体键事件（播放、暂停、切换、上一曲、下一曲），通过 Tauri Event（如 `media:control`）下发到前端驱动播放器无缝响应。

### 2. 系统托盘与全局媒体快捷键
- 使用 Tauri v2 原生 `TrayIconBuilder`：
  - 托盘左键单击显示/聚焦主窗口。
  - 托盘右键菜单（简洁中文）：`播放 / 暂停`、`上一首`、`下一首`、`显示主窗口`、`退出`。
  - 关闭窗口默认最小化到托盘还是直接退出，支持在设置中切换（默认优雅隐藏到托盘或在托盘菜单彻底退出）。
- 接入 `tauri-plugin-global-shortcut`（或 Windows 媒体键直连），支持常见全局播放/暂停、上/下一首控制，并避免热键冲突导致启动崩溃（冲突时静默记录并跳过）。

### 3. 全链路稳健性排查与清理
- 清理所有 Rust 与 TypeScript 编译警告、未使用的导入或死代码。
- 核对本地环回流式代理在切歌打断、连续快速切歌、拖动 Seek 时的取消与资源释放，确保不泄漏连接或留下残缺 `.tmp` 缓存文件。
- 核对音频缓存页的容量统计、单曲缓存命中和一键清理是否与磁盘完全一致。
- 核对所有弹窗与页面不存在任何多余说明文案或英文/技术黑话泄漏。

---

## 二、硬性约束
1. **最小改动、精准集成**：不要重构 M1–M3 已跑通的核心模块，仅补齐 Windows 系统集成与修复发现的真实缺陷。
2. **禁止过度防御与无效检查**：不塞冗余降级代码，不吞掉关键启动错误。
3. **Android 友好性**：所有 Windows 专属依赖与模块严格用 `#[cfg(target_os = "windows")]` 隔离，为 Phase 2 接 Android 留出干净路径。

---

## 三、最终验收命令（必须全部亲自实测通过并附日志摘要）
```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
pnpm exec tsc --noEmit
pnpm build
cargo test --workspace
cargo clippy --workspace --all-targets
cargo build -p musicpe-app   # 或实际 src-tauri crate 名，确认 Windows 二进制完整编译通过
```
完成后汇报：SMTC/托盘/快捷键实现与触发方式、所有验收命令实测结果，以及仍需用户扫码真机手测的清单。
