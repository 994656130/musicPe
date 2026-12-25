# 任务单 M2：实现网易云音乐与 QQ 音乐双平台直连协议

> **前置条件**：M1 已完成且 `cargo test --workspace` / `cargo check --workspace` 全绿。  
> **工作目录**：`d:\musicPe`（执行 `cargo` 前如 PATH 未包含请先加 `$env:USERPROFILE\.cargo\bin`）。  
> **严格范围**：仅聚焦 `crates/provider-netease`、`crates/provider-qqmusic` 与 `src-tauri` 必要联调接线，不改动 M3 前端视觉页面。

---

## 一、交付清单

### 1. `crates/provider-netease`（网易云音乐直连完整实现）
- **加密与签名模块 (`crypto.rs`)**：
  - 实现 `weapi`（双重 AES-128-CBC + RSA 公钥加密）与 `eapi`（`nobody{url}use{json}md5forencrypt` + AES-128-ECB）加密。
  - 为 `weapi` 与 `eapi` 编写确定性 Rust 单元测试，验证加密格式、密钥长度与解密可逆性。
- **账号与 Cookie 管理**：
  - `start_qr_login`：请求 `/weapi/login/qrcode/unikey`，本地生成扫码图片 Data URL（可用轻量 `qrcode` crate 渲染 SVG/PNG Data URL，零重型图像依赖）。
  - `poll_qr_login`：轮询 `/weapi/login/qrcode/client/login`，处理 `800` 过期、`801` 等待、`802` 已扫待确认、`803` 登录成功（提取 `MUSIC_U` / `__csrf` Cookie 并拉取 `/weapi/nuser/account/get` 与会员状态）。
  - `login_with_cookie` / `restore_cookie`：支持直接粘贴含 `MUSIC_U` 的 Cookie 字符串并校验真实账号状态。
- **核心音乐接口**：
  - `home_feed`：拉取每日推荐歌曲（`/api/v3/discovery/recommend/songs`）、个性化推荐歌单（`/weapi/personalized/playlist`）、热门榜单摘要（`/api/toplist`）与大家都在听（取日推或热歌前段去重组合）。
  - `user_playlists`：拉取当前账号创建与收藏的歌单（`/api/user/playlist`），标注「我喜欢」首位歌单。
  - `playlist_detail`：拉取歌单详情与完整曲目列表（`/api/v6/playlist/detail` + 分批 `/api/v3/song/detail` 补全超出首屏的 trackIds）。
  - `search`：云搜索歌曲与歌单（`/api/cloudsearch/pc`）。
  - `lyrics`：拉取 `/api/song/lyric/v1`（请求 `yrc=true`, `tv=-1`, `lv=-1`, `rv=-1`），优先解析逐字 `yrc`，回退标准 `lrc`，合并中文翻译 `tlyric`。
  - `resolve_stream`：调用 `/api/song/enhance/player/url/v1`，按请求音质映射 `standard / exhigh / lossless / hires`；明确识别**无版权/试听受限灰歌**（如 `url` 为空、`freeTrialInfo` 非空或仅返回 30 秒试听片段），抛出 `ProviderError::Unavailable` 以触发引擎自动跨源替补！
- **风控保护**：内置轻量令牌桶/最小请求间隔限流，固定标准浏览器/桌面 `User-Agent` 与必要 Cookie 键（如 `os=pc`），绝不发起高频刷接口行为。

### 2. `crates/provider-qqmusic`（QQ 音乐直连完整实现）
- **签名与统一 RPC (`crypto.rs` & `rpc.rs`)**：
  - 实现 QQ 音乐 `zzc` 签名算法（`musics.fcg` 请求 `sign` 参数生成）与统一 JSON-RPC 批处理封装。
  - 为 `zzc` 签名编写确定性 Rust 单元测试。
- **账号与 Cookie 管理（扫码 + 手动 Cookie 双保险）**：
  - `start_qr_login` & `poll_qr_login`：实现 QQ 扫码登录链路（`ptqrshow` + `ptqrlogin` + `ptsigx` 换取 `qqmusic_key`/`uin`）；二维码直接转 base64 Data URL。
  - `login_with_cookie` / `restore_cookie`：重点做稳手动导入 Cookie（兼容解析 `uin` / `o_cookie` / `qqmusic_key` / `qm_keyst` / `p_uin`），拉取用户资料、头像与绿钻会员标识。
- **核心音乐接口**：
  - `home_feed`：拉取 QQ 音乐每日推荐/猜你喜欢、热门歌单与流行榜单摘要（通过 `musics.fcg` 模块调用）。
  - `user_playlists`：拉取用户「我喜欢」、自建歌单与收藏歌单。
  - `playlist_detail`：拉取歌单元数据与完整曲目列表（含 `songmid`、`album.mid` 拼接标准封面 URL `https://y.gtimg.cn/music/photo_new/T002R300x300M000{albummid}.jpg`）。
  - `search`：调用 `music.search.SearchCgiService`（`DoSearchForQQMusicDesktop`）搜索单曲与歌单，正确识别付费/无版权状态位。
  - `lyrics`：拉取歌词（`music.musichallSong.PlayLyricInfo` 或标准歌词接口，兼容 base64 解码、LRC/QRC 解析及译文合并）。
  - `resolve_stream`：调用 `music.vkey.GetVkey`（`CgiGetVkey`），按请求音质依次构造文件名前缀（`F000...flac` 无损 → `M800...mp3` 320k → `M500...mp3` 128k 自动降级尝试），附带必需的 `Referer: https://y.qq.com/` 与 `User-Agent`；若无有效 `purl` 或仅试听，返回 `ProviderError::Unavailable` 触发跨源灰歌替补。
- **风控保护**：内置最小请求间隔限流，保持合法正常客户端频次。

### 3. `src-tauri` 联调与跨源能力补全
- 核对 `prepare_track_playback` 完整链路：
  1. 先查 `Store` 是否有手动指定的灰歌替补映射；若有则优先走目标平台。
  2. 否则尝试原平台 `resolve_stream`。
  3. 若原平台返回 `ProviderError::Unavailable` 且另一平台已登录，自动查缓存或调用另一平台 `search("{title} {artist}")` → `player_engine::matcher::pick_best_fallback` → 解析目标流并落盘映射缓存 → 注册到 `StreamProxy` 返回 `proxyUrl` 与 `fallbackMatch`。
- 核对 `get_home_feed(platform_filter)`：支持单平台或双平台并行拉取（一方未登录或失败不拖垮另一方，明确返回各自状态）。
- 核对 `search_music(keyword, platform_filter)`：支持单平台或双平台聚合搜索（保留每首歌的 `platform` 标识）。

---

## 二、硬性约束
1. **音源来源约定**：内置 provider 只使用用户自己登录的网易云 / QQ 音乐账号态取流；第三方自定义音源仅通过用户主动导入的洛雪（LX Music）兼容脚本提供，作为取流兜底，不在安装包内内置任何第三方音源脚本。
2. **禁止过度防御与无效检查**：仅在 HTTP 响应 JSON 字段缺失、状态码异常和 Cookie 解析边界做必要错误处理，不堆叠无意义多层兼容死代码。
3. **严禁日志打印 Cookie / Token 敏感信息**。
4. **自然中文错误反馈**：如“请先登录账号”“该歌曲暂无版权，已尝试跨源匹配”“二维码已过期，请刷新”。

---

## 三、验收命令（完成后必须实测通过并附结果）
```powershell
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:PATH"
cargo test --workspace
cargo check --workspace
pnpm build
```
完成后汇报：两家平台已接入的接口清单、加解密/签名/灰歌单测结果、以及需要用户在真机上扫码验证的实测项。
