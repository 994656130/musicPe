//! 洛雪（LX Music）自定义源兼容层。
//!
//! - `LxStore`：导入的源脚本与启用状态，保存在应用数据目录 `lx_sources/`。
//! - `LxHost`：本地 HTTP 宿主，为隔离 iframe 提供 runner 页面、源脚本、
//!   `lx.request` 代理以及 `lx.utils.crypto` / `zlib` 能力。
//!
//! 源脚本只在 iframe 里运行，拿不到 Tauri IPC 与主窗口上下文；宿主对脚本
//! 发起的 HTTP 请求做了协议、内网地址与响应大小限制。

use std::{
    collections::{BTreeMap, HashMap},
    io::{Read, Write},
    net::IpAddr,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use aes::{Aes128, Aes192, Aes256};
use axum::{
    Router,
    body::{Body, Bytes},
    extract::{Path as RoutePath, Query, State},
    http::{HeaderValue, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::STANDARD};
use cipher::{BlockEncrypt, BlockSizeUser, KeyInit, consts::U16};
use futures_util::StreamExt;
use md5::{Digest, Md5};
use num_bigint::BigUint;
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::task::JoinHandle;

use crate::{AppError, AppResult};

const ALLOWED_SOURCES: [&str; 6] = ["kw", "kg", "tx", "wy", "mg", "local"];
const ALLOWED_ACTIONS: [&str; 3] = ["musicUrl", "lyric", "pic"];
const ALLOWED_QUALITYS: [&str; 4] = ["128k", "320k", "flac", "flac24bit"];
const MAX_SCRIPT_BYTES: usize = 4 * 1024 * 1024;
const MAX_RESPONSE_BYTES: usize = 6 * 1024 * 1024;
const MAX_INFLATE_BYTES: u64 = 16 * 1024 * 1024;
const MAX_TIMEOUT_MS: u64 = 60_000;

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LxPlatformCaps {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub actions: Vec<String>,
    #[serde(default)]
    pub qualitys: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LxSourceMeta {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub author: String,
    #[serde(default)]
    pub homepage: String,
    pub enabled: bool,
    #[serde(default)]
    pub platforms: BTreeMap<String, LxPlatformCaps>,
}

#[derive(Debug, Default)]
struct LxHeader {
    name: String,
    description: String,
    version: String,
    author: String,
    homepage: String,
}

/// 解析 LX 自定义源头部注释里的 `@name / @description / @version / @author / @homepage`。
fn parse_header(script: &str) -> Option<LxHeader> {
    let trimmed = script.trim_start_matches('\u{feff}').trim_start();
    let rest = trimmed.strip_prefix("/*")?;
    let end = rest.find("*/")?;
    let block = &rest[..end];
    let mut header = LxHeader::default();
    for line in block.lines() {
        let line = line.trim().trim_start_matches('*').trim();
        let Some(field) = line.strip_prefix('@') else {
            continue;
        };
        let (key, value) = match field.split_once(char::is_whitespace) {
            Some((key, value)) => (key, value.trim()),
            None => (field, ""),
        };
        if value.is_empty() {
            continue;
        }
        match key {
            "name" => header.name = value.to_string(),
            "description" => header.description = value.to_string(),
            "version" => header.version = value.to_string(),
            "author" => header.author = value.to_string(),
            "homepage" => header.homepage = value.to_string(),
            _ => {}
        }
    }
    if header.name.is_empty() {
        return None;
    }
    Some(header)
}

pub struct LxStore {
    dir: PathBuf,
    index_path: PathBuf,
    sources: Mutex<Vec<LxSourceMeta>>,
}

impl LxStore {
    pub fn open(dir: &Path) -> AppResult<Self> {
        let dir = dir.join("lx_sources");
        std::fs::create_dir_all(&dir)?;
        let index_path = dir.join("index.json");
        let sources = match std::fs::read_to_string(&index_path) {
            Ok(text) => serde_json::from_str::<Vec<LxSourceMeta>>(&text).unwrap_or_default(),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Vec::new(),
            Err(error) => return Err(error.into()),
        };
        Ok(Self {
            dir,
            index_path,
            sources: Mutex::new(sources),
        })
    }

    fn save(&self, sources: &[LxSourceMeta]) -> AppResult<()> {
        let text = serde_json::to_string_pretty(sources)
            .map_err(|error| AppError::Lx(format!("无法保存音源配置：{error}")))?;
        std::fs::write(&self.index_path, text)?;
        Ok(())
    }

    pub fn list(&self) -> Vec<LxSourceMeta> {
        self.sources.lock().clone()
    }

    pub fn get(&self, id: &str) -> Option<LxSourceMeta> {
        self.sources
            .lock()
            .iter()
            .find(|source| source.id == id)
            .cloned()
    }

    fn script_path(&self, id: &str) -> Option<PathBuf> {
        // id 只允许 UUID 字符，避免路径穿越
        if id.is_empty() || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-') {
            return None;
        }
        Some(self.dir.join(format!("{id}.js")))
    }

    pub fn script(&self, id: &str) -> Option<String> {
        let path = self.script_path(id)?;
        std::fs::read_to_string(path).ok()
    }

    pub fn import(&self, script: &str) -> AppResult<LxSourceMeta> {
        if script.len() > MAX_SCRIPT_BYTES {
            return Err(AppError::Lx("音源脚本过大".into()));
        }
        let header =
            parse_header(script).ok_or_else(|| AppError::Lx("脚本头部缺少 @name 信息".into()))?;
        let mut sources = self.sources.lock();
        let existing = sources.iter().position(|source| source.name == header.name);
        let id = match existing {
            Some(index) => sources[index].id.clone(),
            None => uuid::Uuid::new_v4().simple().to_string(),
        };
        let path = self
            .script_path(&id)
            .ok_or_else(|| AppError::Lx("音源 ID 无效".into()))?;
        std::fs::write(&path, script)?;
        let mut meta = LxSourceMeta {
            id,
            name: header.name.chars().take(64).collect(),
            description: header.description.chars().take(160).collect(),
            version: header.version.chars().take(32).collect(),
            author: header.author.chars().take(64).collect(),
            homepage: header.homepage.chars().take(256).collect(),
            enabled: true,
            platforms: BTreeMap::new(),
        };
        match existing {
            Some(index) => {
                meta.enabled = sources[index].enabled;
                sources[index] = meta.clone();
            }
            None => sources.push(meta.clone()),
        }
        self.save(sources.as_slice())?;
        Ok(meta)
    }

    pub fn remove(&self, id: &str) -> AppResult<()> {
        let mut sources = self.sources.lock();
        let Some(index) = sources.iter().position(|source| source.id == id) else {
            return Err(AppError::Lx("音源不存在".into()));
        };
        if let Some(path) = self.script_path(id) {
            match std::fs::remove_file(path) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
                Err(error) => return Err(error.into()),
            }
        }
        sources.remove(index);
        self.save(sources.as_slice())?;
        Ok(())
    }

    pub fn set_enabled(&self, id: &str, enabled: bool) -> AppResult<LxSourceMeta> {
        let mut sources = self.sources.lock();
        let source = sources
            .iter_mut()
            .find(|source| source.id == id)
            .ok_or_else(|| AppError::Lx("音源不存在".into()))?;
        source.enabled = enabled;
        let updated = source.clone();
        self.save(sources.as_slice())?;
        Ok(updated)
    }

    pub fn set_platforms(
        &self,
        id: &str,
        platforms: BTreeMap<String, LxPlatformCaps>,
    ) -> AppResult<LxSourceMeta> {
        let sanitized: BTreeMap<String, LxPlatformCaps> = platforms
            .into_iter()
            .filter(|(key, _)| ALLOWED_SOURCES.contains(&key.as_str()))
            .map(|(key, caps)| {
                let actions = caps
                    .actions
                    .into_iter()
                    .filter(|action| ALLOWED_ACTIONS.contains(&action.as_str()))
                    .collect();
                let qualitys = caps
                    .qualitys
                    .into_iter()
                    .filter(|quality| ALLOWED_QUALITYS.contains(&quality.as_str()))
                    .collect();
                (
                    key,
                    LxPlatformCaps {
                        name: caps.name.map(|name| name.chars().take(64).collect()),
                        actions,
                        qualitys,
                    },
                )
            })
            .collect();
        let mut sources = self.sources.lock();
        let source = sources
            .iter_mut()
            .find(|source| source.id == id)
            .ok_or_else(|| AppError::Lx("音源不存在".into()))?;
        source.platforms = sanitized;
        let updated = source.clone();
        self.save(sources.as_slice())?;
        Ok(updated)
    }
}

struct HostInner {
    token: String,
    store: Arc<LxStore>,
    client: reqwest::Client,
}

pub struct LxHost {
    port: u16,
    token: String,
    server: JoinHandle<()>,
}

impl LxHost {
    pub async fn start(store: Arc<LxStore>) -> AppResult<Self> {
        let listener = tokio::net::TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .map_err(|error| AppError::Lx(format!("无法启动音源宿主：{error}")))?;
        let port = listener
            .local_addr()
            .map_err(|error| AppError::Lx(format!("无法启动音源宿主：{error}")))?
            .port();
        let token = uuid::Uuid::new_v4().simple().to_string();
        let client = reqwest::Client::builder()
            .build()
            .map_err(|error| AppError::Lx(format!("无法初始化音源请求客户端：{error}")))?;
        let inner = Arc::new(HostInner {
            token: token.clone(),
            store,
            client,
        });
        let router = Router::new()
            .route("/lx/runner", get(runner_page))
            .route("/lx/runner.js", get(runner_script))
            .route("/lx/meta/{id}", get(meta_script))
            .route("/lx/source/{id}", get(source_script))
            .route("/lx/http", post(http_proxy))
            .route("/lx/crypto", post(crypto_op))
            .with_state(inner);
        let server = tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                eprintln!("洛雪音源宿主已停止：{error}");
            }
        });
        Ok(Self {
            port,
            token,
            server,
        })
    }

    pub fn runner_url(&self, id: &str) -> String {
        format!(
            "http://127.0.0.1:{}/lx/runner?token={}&id={}",
            self.port, self.token, id
        )
    }
}

impl Drop for LxHost {
    fn drop(&mut self) {
        self.server.abort();
    }
}

fn check_token(query: &HashMap<String, String>, token: &str) -> bool {
    query.get("token").is_some_and(|value| value == token)
}

fn json_response(status: StatusCode, body: Value) -> Response {
    let mut response = Response::new(Body::from(body.to_string()));
    *response.status_mut() = status;
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/json; charset=utf-8"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

fn js_response(body: impl Into<String>) -> Response {
    let mut response = Response::new(Body::from(body.into()));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("application/javascript; charset=utf-8"),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

async fn runner_page(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(id) = query.get("id") else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    if inner.store.script(id).is_none() {
        return StatusCode::NOT_FOUND.into_response();
    }
    let token = &inner.token;
    let html = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>MusicPe LX Source</title></head><body>\
         <script src=\"/lx/meta/{id}?token={token}\"></script>\
         <script src=\"/lx/runner.js?token={token}\"></script>\
         <script src=\"/lx/source/{id}?token={token}\"></script>\
         </body></html>"
    );
    let mut response = Response::new(Body::from(html));
    response.headers_mut().insert(
        header::CONTENT_TYPE,
        HeaderValue::from_static("text/html; charset=utf-8"),
    );
    response.headers_mut().insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(
            "default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'",
        ),
    );
    response
        .headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    response
}

async fn runner_script(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    js_response(include_str!("lx_runner.js"))
}

async fn meta_script(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
    RoutePath(id): RoutePath<String>,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(source) = inner.store.get(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let Some(script) = inner.store.script(&id) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let meta = json!({
        "name": source.name,
        "description": source.description,
        "version": source.version,
        "author": source.author,
        "homepage": source.homepage,
        "rawScript": script,
    });
    let json = serde_json::to_string(&meta)
        .unwrap_or_else(|_| "{}".into())
        .replace('<', "\\u003c");
    js_response(format!("window.__LX_META__ = {json};"))
}

async fn source_script(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
    RoutePath(id): RoutePath<String>,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    match inner.store.script(&id) {
        Some(script) => js_response(script),
        None => StatusCode::NOT_FOUND.into_response(),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct HttpPayload {
    url: String,
    #[serde(default)]
    method: String,
    #[serde(default)]
    headers: BTreeMap<String, String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    body_type: Option<String>,
    #[serde(default)]
    body_base64: Option<bool>,
    #[serde(default)]
    form: Option<BTreeMap<String, Value>>,
    #[serde(default)]
    form_data: Option<BTreeMap<String, Value>>,
    #[serde(default)]
    timeout_ms: Option<u64>,
}

fn push_form_value(
    serializer: &mut url::form_urlencoded::Serializer<'_, String>,
    key: &str,
    value: &Value,
) {
    match value {
        Value::Null => {
            serializer.append_pair(key, "");
        }
        Value::Array(items) => {
            for item in items {
                push_form_value(serializer, key, item);
            }
        }
        Value::String(text) => {
            serializer.append_pair(key, text);
        }
        other => {
            serializer.append_pair(key, &other.to_string());
        }
    }
}

fn is_private_ip(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(ip) => {
            ip.is_private()
                || ip.is_loopback()
                || ip.is_link_local()
                || ip.is_unspecified()
                || ip.is_broadcast()
                || ip.is_documentation()
                || ip.octets()[0] == 0
        }
        IpAddr::V6(ip) => {
            ip.is_loopback()
                || ip.is_unspecified()
                || ip.is_unique_local()
                || ip.is_unicast_link_local()
        }
    }
}

/// 只允许公网 http/https 地址，避免源脚本借宿主访问本机或内网服务。
async fn validate_target(raw: &str) -> Result<reqwest::Url, String> {
    let parsed = reqwest::Url::parse(raw).map_err(|_| "链接格式无效".to_string())?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err("只支持 http/https 链接".into());
    }
    let host = parsed
        .host_str()
        .ok_or_else(|| "链接缺少主机名".to_string())?;
    let port = parsed.port_or_known_default().unwrap_or(80);
    if let Ok(ip) = host.parse::<IpAddr>() {
        if is_private_ip(ip) {
            return Err("不允许访问本机或内网地址".into());
        }
        return Ok(parsed);
    }
    let addrs: Vec<_> = tokio::net::lookup_host((host, port))
        .await
        .map_err(|_| "无法解析域名".to_string())?
        .collect();
    if addrs.is_empty() {
        return Err("无法解析域名".into());
    }
    if addrs.iter().any(|addr| is_private_ip(addr.ip())) {
        return Err("不允许访问本机或内网地址".into());
    }
    Ok(parsed)
}

async fn http_proxy(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
    body: Bytes,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let payload: HttpPayload = match serde_json::from_slice(&body) {
        Ok(payload) => payload,
        Err(_) => {
            return json_response(StatusCode::BAD_REQUEST, json!({ "error": "请求参数无效" }));
        }
    };
    let url = match validate_target(&payload.url).await {
        Ok(url) => url,
        Err(message) => return json_response(StatusCode::BAD_REQUEST, json!({ "error": message })),
    };
    let method = reqwest::Method::from_bytes(payload.method.to_ascii_uppercase().as_bytes())
        .unwrap_or(reqwest::Method::GET);
    let timeout = Duration::from_millis(
        payload
            .timeout_ms
            .unwrap_or(MAX_TIMEOUT_MS)
            .clamp(1, MAX_TIMEOUT_MS),
    );
    let mut request = inner.client.request(method, url).timeout(timeout);
    let mut has_content_type = false;
    for (name, value) in &payload.headers {
        let (Ok(name), Ok(value)) = (
            reqwest::header::HeaderName::from_bytes(name.as_bytes()),
            HeaderValue::from_str(value),
        ) else {
            continue;
        };
        if name == header::CONTENT_TYPE {
            has_content_type = true;
        }
        request = request.header(name, value);
    }

    if let Some(form) = &payload.form {
        let mut serializer = url::form_urlencoded::Serializer::new(String::new());
        for (key, value) in form {
            push_form_value(&mut serializer, key, value);
        }
        if !has_content_type {
            request = request.header(header::CONTENT_TYPE, "application/x-www-form-urlencoded");
        }
        request = request.body(serializer.finish());
    } else if let Some(form_data) = &payload.form_data {
        let boundary = format!("----musicpe{}", uuid::Uuid::new_v4().simple());
        let mut multipart = Vec::new();
        for (key, value) in form_data {
            let text = match value {
                Value::String(text) => text.clone(),
                other => other.to_string(),
            };
            multipart.extend_from_slice(
                format!(
                    "--{boundary}\r\nContent-Disposition: form-data; name=\"{}\"\r\n\r\n",
                    key.replace('"', "")
                )
                .as_bytes(),
            );
            multipart.extend_from_slice(text.as_bytes());
            multipart.extend_from_slice(b"\r\n");
        }
        multipart.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());
        request = request
            .header(
                header::CONTENT_TYPE,
                format!("multipart/form-data; boundary={boundary}"),
            )
            .body(multipart);
    } else if let Some(body) = &payload.body {
        let bytes = if payload.body_base64 == Some(true) {
            match STANDARD.decode(body) {
                Ok(bytes) => bytes,
                Err(_) => {
                    return json_response(
                        StatusCode::BAD_REQUEST,
                        json!({ "error": "请求体编码无效" }),
                    );
                }
            }
        } else {
            body.clone().into_bytes()
        };
        if payload.body_type.as_deref() == Some("json") && !has_content_type {
            request = request.header(header::CONTENT_TYPE, "application/json");
        }
        request = request.body(bytes);
    }

    let response = match request.send().await {
        Ok(response) => response,
        Err(error) => {
            return json_response(
                StatusCode::BAD_GATEWAY,
                json!({ "error": format!("请求失败：{error}") }),
            );
        }
    };
    let status = response.status();
    let status_message = status.canonical_reason().unwrap_or_default().to_string();
    let headers: BTreeMap<String, String> = response
        .headers()
        .iter()
        .filter_map(|(name, value)| {
            value
                .to_str()
                .ok()
                .map(|value| (name.as_str().to_string(), value.to_string()))
        })
        .collect();
    let mut raw = Vec::new();
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = match chunk {
            Ok(chunk) => chunk,
            Err(error) => {
                return json_response(
                    StatusCode::BAD_GATEWAY,
                    json!({ "error": format!("读取响应失败：{error}") }),
                );
            }
        };
        if raw.len() + chunk.len() > MAX_RESPONSE_BYTES {
            return json_response(StatusCode::BAD_GATEWAY, json!({ "error": "响应内容过大" }));
        }
        raw.extend_from_slice(&chunk);
    }
    json_response(
        StatusCode::OK,
        json!({
            "statusCode": status.as_u16(),
            "statusMessage": status_message,
            "headers": headers,
            "rawBase64": STANDARD.encode(&raw),
        }),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CryptoPayload {
    op: String,
    #[serde(default)]
    data: Option<String>,
    #[serde(default)]
    data_base64: Option<bool>,
    #[serde(default)]
    mode: Option<String>,
    #[serde(default)]
    key: Option<String>,
    #[serde(default)]
    iv: Option<String>,
    #[serde(default)]
    size: Option<usize>,
}

fn decode_b64(value: Option<&str>) -> Result<Vec<u8>, String> {
    STANDARD
        .decode(value.unwrap_or_default())
        .map_err(|_| "Base64 数据无效".to_string())
}

async fn crypto_op(
    State(inner): State<Arc<HostInner>>,
    Query(query): Query<HashMap<String, String>>,
    body: Bytes,
) -> Response {
    if !check_token(&query, &inner.token) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let payload: CryptoPayload = match serde_json::from_slice(&body) {
        Ok(payload) => payload,
        Err(_) => {
            return json_response(StatusCode::BAD_REQUEST, json!({ "error": "请求参数无效" }));
        }
    };
    let result: Result<Value, String> = match payload.op.as_str() {
        "md5" => (|| {
            let data = if payload.data_base64 == Some(true) {
                decode_b64(payload.data.as_deref())?
            } else {
                payload
                    .data
                    .as_deref()
                    .unwrap_or_default()
                    .as_bytes()
                    .to_vec()
            };
            Ok(json!({ "hex": hex::encode(Md5::digest(&data)) }))
        })(),
        "aesEncrypt" => (|| {
            let data = decode_b64(payload.data.as_deref())?;
            let key = decode_b64(payload.key.as_deref())?;
            let iv = payload
                .iv
                .as_deref()
                .map(|iv| decode_b64(Some(iv)))
                .transpose()?;
            let mode = payload.mode.as_deref().unwrap_or("aes-128-cbc");
            let out = aes_encrypt(&data, mode, &key, iv.as_deref())?;
            Ok(json!({ "base64": STANDARD.encode(out) }))
        })(),
        "rsaEncrypt" => (|| {
            let data = decode_b64(payload.data.as_deref())?;
            let key = payload.key.as_deref().unwrap_or_default();
            let out = rsa_encrypt(&data, key)?;
            Ok(json!({ "base64": STANDARD.encode(out) }))
        })(),
        "randomBytes" => (|| {
            let size = payload.size.unwrap_or(16).clamp(1, 4096);
            let mut buffer = vec![0u8; size];
            getrandom::fill(&mut buffer).map_err(|error| format!("随机数生成失败：{error}"))?;
            Ok(json!({ "base64": STANDARD.encode(buffer) }))
        })(),
        "inflate" => (|| {
            let data = decode_b64(payload.data.as_deref())?;
            let mut decoder =
                flate2::read::ZlibDecoder::new(data.as_slice()).take(MAX_INFLATE_BYTES);
            let mut out = Vec::new();
            decoder
                .read_to_end(&mut out)
                .map_err(|error| format!("解压失败：{error}"))?;
            Ok(json!({ "base64": STANDARD.encode(out) }))
        })(),
        "deflate" => (|| {
            let data = decode_b64(payload.data.as_deref())?;
            let mut encoder =
                flate2::write::ZlibEncoder::new(Vec::new(), flate2::Compression::default());
            encoder
                .write_all(&data)
                .map_err(|error| format!("压缩失败：{error}"))?;
            let out = encoder
                .finish()
                .map_err(|error| format!("压缩失败：{error}"))?;
            Ok(json!({ "base64": STANDARD.encode(out) }))
        })(),
        other => Err(format!("不支持的工具操作：{other}")),
    };
    match result {
        Ok(value) => json_response(StatusCode::OK, value),
        Err(message) => json_response(StatusCode::BAD_REQUEST, json!({ "error": message })),
    }
}

fn aes_encrypt(data: &[u8], mode: &str, key: &[u8], iv: Option<&[u8]>) -> Result<Vec<u8>, String> {
    let mode = mode.to_ascii_lowercase();
    let parts: Vec<&str> = mode.split('-').collect();
    let (bits, block_mode) = match parts.as_slice() {
        ["aes", bits, block_mode] => (*bits, *block_mode),
        _ => return Err(format!("不支持的加密模式：{mode}")),
    };
    let expected_key_len = match bits {
        "128" => 16,
        "192" => 24,
        "256" => 32,
        _ => return Err(format!("不支持的加密模式：{mode}")),
    };
    if key.len() != expected_key_len {
        return Err("AES 密钥长度不匹配".into());
    }
    let iv = match block_mode {
        "cbc" => Some(iv.ok_or_else(|| "AES-CBC 缺少 IV".to_string())?),
        "ecb" => None,
        _ => return Err(format!("不支持的加密模式：{mode}")),
    };
    if let Some(iv) = iv
        && iv.len() != 16
    {
        return Err("AES IV 长度无效".into());
    }
    Ok(match bits {
        "128" => encrypt_blocks::<Aes128>(key, data, iv),
        "192" => encrypt_blocks::<Aes192>(key, data, iv),
        _ => encrypt_blocks::<Aes256>(key, data, iv),
    })
}

fn encrypt_blocks<C>(key: &[u8], data: &[u8], iv: Option<&[u8]>) -> Vec<u8>
where
    C: BlockEncrypt + KeyInit + BlockSizeUser<BlockSize = U16>,
{
    let cipher = C::new_from_slice(key).expect("AES 密钥长度已校验");
    let mut padded = data.to_vec();
    let pad = 16 - data.len() % 16;
    padded.resize(data.len() + pad, pad as u8);
    let mut out = Vec::with_capacity(padded.len());
    let mut prev = [0u8; 16];
    if let Some(iv) = iv {
        prev.copy_from_slice(iv);
    }
    for chunk in padded.chunks_exact(16) {
        let mut block = cipher::Block::<C>::default();
        for (index, byte) in chunk.iter().enumerate() {
            block[index] = if iv.is_some() {
                byte ^ prev[index]
            } else {
                *byte
            };
        }
        cipher.encrypt_block(&mut block);
        out.extend_from_slice(&block);
        if iv.is_some() {
            prev.copy_from_slice(&block);
        }
    }
    out
}

fn read_tlv(input: &[u8]) -> Option<(u8, &[u8], &[u8])> {
    let (&tag, rest) = input.split_first()?;
    let (&length_byte, mut rest) = rest.split_first()?;
    let length = if length_byte & 0x80 == 0 {
        length_byte as usize
    } else {
        let count = (length_byte & 0x7f) as usize;
        if count == 0 || count > 4 || rest.len() < count {
            return None;
        }
        let mut length = 0usize;
        for byte in &rest[..count] {
            length = (length << 8) | *byte as usize;
        }
        rest = &rest[count..];
        length
    };
    if rest.len() < length {
        return None;
    }
    Some((tag, &rest[..length], &rest[length..]))
}

fn strip_leading_zero(bytes: &[u8]) -> Vec<u8> {
    match bytes.iter().position(|byte| *byte != 0) {
        Some(index) => bytes[index..].to_vec(),
        None => vec![0],
    }
}

fn parse_pkcs1(der: &[u8]) -> Result<(Vec<u8>, Vec<u8>), String> {
    let (tag, value, _) = read_tlv(der).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    if tag != 0x30 {
        return Err("RSA 公钥格式无效".into());
    }
    let (modulus_tag, modulus, rest) =
        read_tlv(value).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    let (exponent_tag, exponent, _) =
        read_tlv(rest).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    if modulus_tag != 0x02 || exponent_tag != 0x02 {
        return Err("RSA 公钥格式无效".into());
    }
    Ok((strip_leading_zero(modulus), strip_leading_zero(exponent)))
}

fn parse_rsa_public_key(der: &[u8]) -> Result<(Vec<u8>, Vec<u8>), String> {
    let (tag, value, _) = read_tlv(der).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    if tag != 0x30 {
        return Err("RSA 公钥格式无效".into());
    }
    let (first_tag, first_value, rest) =
        read_tlv(value).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
    if first_tag == 0x30 && !rest.is_empty() {
        // SubjectPublicKeyInfo: SEQUENCE { AlgorithmIdentifier, BIT STRING }
        let (bit_tag, bit_value, _) =
            read_tlv(rest).ok_or_else(|| "RSA 公钥格式无效".to_string())?;
        if bit_tag != 0x03 || bit_value.is_empty() || bit_value[0] != 0 {
            return Err("RSA 公钥格式无效".into());
        }
        let _ = first_value;
        return parse_pkcs1(&bit_value[1..]);
    }
    parse_pkcs1(der)
}

fn pem_to_der(pem: &str) -> Result<Vec<u8>, String> {
    let text = pem.trim();
    if text.contains("-----BEGIN") {
        let body: String = text
            .lines()
            .filter(|line| !line.trim_start().starts_with("-----"))
            .collect::<Vec<_>>()
            .join("");
        return STANDARD
            .decode(body.trim())
            .map_err(|_| "RSA 公钥格式无效".to_string());
    }
    STANDARD
        .decode(text.split_whitespace().collect::<String>())
        .map_err(|_| "RSA 公钥格式无效".to_string())
}

/// 对齐 LX 的 `rsaEncrypt`：明文左侧补零到 128 字节后做 RSA_NO_PADDING 加密。
fn rsa_encrypt(data: &[u8], pem: &str) -> Result<Vec<u8>, String> {
    if data.len() > 128 {
        return Err("RSA 明文超过 128 字节".into());
    }
    let der = pem_to_der(pem)?;
    let (modulus, exponent) = parse_rsa_public_key(&der)?;
    let modulus = BigUint::from_bytes_be(&modulus);
    let exponent = BigUint::from_bytes_be(&exponent);
    let mut padded = vec![0u8; 128 - data.len()];
    padded.extend_from_slice(data);
    let encrypted = BigUint::from_bytes_be(&padded).modpow(&exponent, &modulus);
    let bytes = encrypted.to_bytes_be();
    let key_len = modulus.bits().div_ceil(8) as usize;
    if bytes.len() > key_len {
        return Err("RSA 公钥长度异常".into());
    }
    let mut out = vec![0u8; key_len - bytes.len()];
    out.extend_from_slice(&bytes);
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCRIPT: &str = r#"/**
 * @name 测试音源
 * @description 仅用于测试
 * @version 1.0.0
 * @author musicpe
 * @homepage https://example.com
 */
const { EVENT_NAMES, on, send } = globalThis.lx
on(EVENT_NAMES.request, () => Promise.resolve('https://example.com/a.mp3'))
send(EVENT_NAMES.inited, { sources: { tx: { name: 'QQ', type: 'music', actions: ['musicUrl'], qualitys: ['320k'] } } })
"#;

    #[test]
    fn parses_header_metadata() {
        let header = parse_header(SCRIPT).expect("header");
        assert_eq!(header.name, "测试音源");
        assert_eq!(header.description, "仅用于测试");
        assert_eq!(header.version, "1.0.0");
        assert_eq!(header.author, "musicpe");
        assert_eq!(header.homepage, "https://example.com");
        assert!(parse_header("const a = 1").is_none());
    }

    #[test]
    fn aes_128_ecb_matches_nist_vector() {
        let key: Vec<u8> = (0u8..16).collect();
        let data: Vec<u8> = (0u8..16).map(|i| i * 0x11).collect();
        let out = aes_encrypt(&data, "aes-128-ecb", &key, None).expect("encrypt");
        assert_eq!(
            &out[..16],
            &hex::decode("69c4e0d86a7b0430d8cdb78070b4c55a").unwrap()[..]
        );
        assert_eq!(out.len(), 32);
    }

    #[test]
    fn aes_cbc_round_trip_matches_manual_vector() {
        // NIST SP 800-38A F.2.1 CBC-AES128.Encrypt 前两块
        let key = hex::decode("2b7e151628aed2a6abf7158809cf4f3c").unwrap();
        let iv = hex::decode("000102030405060708090a0b0c0d0e0f").unwrap();
        let data = hex::decode("6bc1bee22e409f96e93d7e117393172a").unwrap();
        let out = aes_encrypt(&data, "aes-128-cbc", &key, Some(&iv)).expect("encrypt");
        assert_eq!(
            &out[..16],
            &hex::decode("7649abac8119b246cee98e9b12e9197d").unwrap()[..]
        );
    }

    fn der_tlv(tag: u8, value: &[u8]) -> Vec<u8> {
        let mut out = vec![tag];
        if value.len() < 0x80 {
            out.push(value.len() as u8);
        } else if value.len() < 0x100 {
            out.extend_from_slice(&[0x81, value.len() as u8]);
        } else {
            out.extend_from_slice(&[0x82, (value.len() >> 8) as u8, value.len() as u8]);
        }
        out.extend_from_slice(value);
        out
    }

    fn test_public_key_pem(spki: bool) -> (String, Vec<u8>, BigUint) {
        let mut modulus = vec![0x80u8];
        modulus.extend((0..127).map(|index| index as u8));
        let mut modulus_int = vec![0x00u8];
        modulus_int.extend_from_slice(&modulus);
        let pkcs1 = der_tlv(
            0x30,
            &[
                der_tlv(0x02, &modulus_int),
                der_tlv(0x02, &[0x01, 0x00, 0x01]),
            ]
            .concat(),
        );
        let der = if spki {
            let algorithm = der_tlv(
                0x30,
                &[
                    &[
                        0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01,
                    ][..],
                    &[0x05, 0x00],
                ]
                .concat(),
            );
            let mut bits = vec![0x00u8];
            bits.extend_from_slice(&pkcs1);
            der_tlv(0x30, &[algorithm, der_tlv(0x03, &bits)].concat())
        } else {
            pkcs1
        };
        let body = STANDARD.encode(&der);
        let label = if spki { "PUBLIC KEY" } else { "RSA PUBLIC KEY" };
        let pem = format!("-----BEGIN {label}-----\n{body}\n-----END {label}-----");
        (pem, modulus, BigUint::from(65537u32))
    }

    #[test]
    fn rsa_encrypt_matches_raw_rsa_no_padding() {
        for spki in [false, true] {
            let (pem, modulus_bytes, exponent) = test_public_key_pem(spki);
            let data = b"hello";
            let out = rsa_encrypt(data, &pem).expect("rsa encrypt");
            assert_eq!(out.len(), 128);
            let mut padded = vec![0u8; 128 - data.len()];
            padded.extend_from_slice(data);
            let modulus = BigUint::from_bytes_be(&modulus_bytes);
            let expected = BigUint::from_bytes_be(&padded)
                .modpow(&exponent, &modulus)
                .to_bytes_be();
            let mut expected_bytes = vec![0u8; 128 - expected.len()];
            expected_bytes.extend_from_slice(&expected);
            assert_eq!(out, expected_bytes);
        }
    }

    #[test]
    fn store_import_list_toggle_remove() {
        let dir = tempfile::tempdir().unwrap();
        let store = LxStore::open(dir.path()).unwrap();
        let meta = store.import(SCRIPT).unwrap();
        assert_eq!(meta.name, "测试音源");
        assert!(meta.enabled);
        assert_eq!(store.list().len(), 1);
        assert!(store.script(&meta.id).unwrap().contains("EVENT_NAMES"));

        let disabled = store.set_enabled(&meta.id, false).unwrap();
        assert!(!disabled.enabled);
        let platforms = BTreeMap::from([(
            "tx".to_string(),
            LxPlatformCaps {
                name: Some("QQ".into()),
                actions: vec!["musicUrl".into()],
                qualitys: vec!["320k".into(), "bad".into()],
            },
        )]);
        let updated = store.set_platforms(&meta.id, platforms).unwrap();
        assert_eq!(updated.platforms["tx"].qualitys, vec!["320k".to_string()]);

        store.remove(&meta.id).unwrap();
        assert!(store.list().is_empty());
    }

    #[tokio::test]
    async fn rejects_private_targets() {
        assert!(validate_target("http://127.0.0.1:8080/x").await.is_err());
        assert!(validate_target("http://192.168.1.2/x").await.is_err());
        assert!(validate_target("file:///etc/passwd").await.is_err());
    }

    #[tokio::test]
    async fn host_serves_runner_and_crypto() {
        let dir = tempfile::tempdir().unwrap();
        let store = Arc::new(LxStore::open(dir.path()).unwrap());
        let meta = store.import(SCRIPT).unwrap();
        let host = LxHost::start(store.clone()).await.unwrap();
        let client = reqwest::Client::new();
        let base = format!("http://127.0.0.1:{}", host.port);
        let token = &host.token;

        let page = client.get(host.runner_url(&meta.id)).send().await.unwrap();
        assert_eq!(page.status(), 200);
        let csp = page
            .headers()
            .get("content-security-policy")
            .unwrap()
            .to_str()
            .unwrap()
            .to_string();
        assert!(csp.contains("script-src 'self'"));
        let html = page.text().await.unwrap();
        assert!(html.contains("/lx/runner.js"));
        assert!(html.contains(&format!("/lx/source/{}", meta.id)));

        let runner_js = client
            .get(format!("{base}/lx/runner.js?token={token}"))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(runner_js.contains("globalThis.lx"));

        let meta_js = client
            .get(format!("{base}/lx/meta/{}?token={token}", meta.id))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(meta_js.starts_with("window.__LX_META__"));
        assert!(meta_js.contains("测试音源"));

        let source = client
            .get(format!("{base}/lx/source/{}?token={token}", meta.id))
            .send()
            .await
            .unwrap()
            .text()
            .await
            .unwrap();
        assert!(source.contains("EVENT_NAMES"));

        let md5: Value = client
            .post(format!("{base}/lx/crypto?token={token}"))
            .json(&json!({ "op": "md5", "data": "abc" }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(md5["hex"], "900150983cd24fb0d6963f7d28e17f72");

        let random: Value = client
            .post(format!("{base}/lx/crypto?token={token}"))
            .json(&json!({ "op": "randomBytes", "size": 16 }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            STANDARD
                .decode(random["base64"].as_str().unwrap())
                .unwrap()
                .len(),
            16
        );

        let deflated: Value = client
            .post(format!("{base}/lx/crypto?token={token}"))
            .json(&json!({ "op": "deflate", "data": STANDARD.encode(b"hello lx") }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        let inflated: Value = client
            .post(format!("{base}/lx/crypto?token={token}"))
            .json(&json!({ "op": "inflate", "data": deflated["base64"] }))
            .send()
            .await
            .unwrap()
            .json()
            .await
            .unwrap();
        assert_eq!(
            STANDARD
                .decode(inflated["base64"].as_str().unwrap())
                .unwrap(),
            b"hello lx"
        );

        let blocked = client
            .post(format!("{base}/lx/http?token={token}"))
            .json(&json!({ "url": "http://127.0.0.1:1/x", "method": "GET" }))
            .send()
            .await
            .unwrap();
        assert_eq!(blocked.status(), 400);
        let body: Value = blocked.json().await.unwrap();
        assert!(body["error"].as_str().unwrap().contains("内网"));

        let forbidden = client
            .get(format!("{base}/lx/runner.js?token=bad"))
            .send()
            .await
            .unwrap();
        assert_eq!(forbidden.status(), 403);
    }
}
