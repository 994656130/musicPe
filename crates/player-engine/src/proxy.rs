use std::{
    collections::HashMap,
    io,
    path::{Path, PathBuf},
    sync::Arc,
};

use axum::{
    Router,
    body::{Body, Bytes},
    extract::{Path as RoutePath, Query, Request, State},
    http::{
        HeaderValue, StatusCode,
        header::{
            ACCEPT_RANGES, ACCESS_CONTROL_ALLOW_ORIGIN, CACHE_CONTROL, CONTENT_LENGTH,
            CONTENT_RANGE, CONTENT_TYPE, RANGE,
        },
    },
    response::{IntoResponse, Response},
    routing::get,
};
use futures_core::Stream;
use parking_lot::RwLock;
use percent_encoding::{NON_ALPHANUMERIC, utf8_percent_encode};
use provider_core::StreamInfo;
use tempfile::TempPath;
use tokio::{fs::File, io::AsyncWriteExt, net::TcpListener, sync::Mutex, task::JoinHandle};
use tower_http::services::ServeFile;
use uuid::Uuid;

use crate::{EngineError, Result, Store, store::CacheEntry};

pub struct StreamProxy {
    port: u16,
    inner: Arc<Inner>,
    server: JoinHandle<()>,
}

struct Inner {
    token: String,
    streams: RwLock<HashMap<String, StreamInfo>>,
    client: reqwest::Client,
    dir: PathBuf,
    store: Store,
    // 只串行化打开、提交和淘汰；网络和音频流不持锁。
    cache_lock: Mutex<()>,
}

impl StreamProxy {
    pub async fn start(app_data: impl AsRef<Path>, store: Store) -> Result<Self> {
        let dir = app_data.as_ref().join("audio_cache");
        tokio::fs::create_dir_all(&dir).await?;
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .map_err(EngineError::Listen)?;
        let port = listener.local_addr().map_err(EngineError::Listen)?.port();
        let inner = Arc::new(Inner {
            token: Uuid::new_v4().simple().to_string(),
            streams: RwLock::default(),
            client: reqwest::Client::builder().gzip(false).build()?,
            dir,
            store,
            cache_lock: Mutex::new(()),
        });
        inner.evict(inner.limit()?).await?;
        let router = Router::new()
            .route("/stream/{key}", get(stream))
            .route("/cover", get(cover))
            .with_state(inner.clone());
        let server = tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                eprintln!("本地播放服务已停止：{error}");
            }
        });
        Ok(Self {
            port,
            inner,
            server,
        })
    }

    pub fn register_stream(&self, key: impl Into<String>, info: StreamInfo) -> String {
        let key = key.into();
        let url = format!(
            "http://127.0.0.1:{}/stream/{}?token={}",
            self.port,
            utf8_percent_encode(&key, NON_ALPHANUMERIC),
            self.inner.token
        );
        self.inner.streams.write().insert(key, info);
        url
    }

    pub fn cover_url(&self, upstream_url: &str) -> String {
        format!(
            "http://127.0.0.1:{}/cover?token={}&url={}",
            self.port,
            self.inner.token,
            utf8_percent_encode(upstream_url, NON_ALPHANUMERIC)
        )
    }

    pub async fn trim_cache(&self) -> Result<()> {
        let _guard = self.inner.cache_lock.lock().await;
        self.inner.evict(self.inner.limit()?).await
    }

    pub async fn clear_cache(&self) -> Result<()> {
        let _guard = self.inner.cache_lock.lock().await;
        self.inner.evict(0).await
    }
}

impl Drop for StreamProxy {
    fn drop(&mut self) {
        self.server.abort();
    }
}

impl Inner {
    fn limit(&self) -> Result<u64> {
        Ok(u64::from(self.store.settings()?.cache_limit_mb) * 1024 * 1024)
    }

    fn file(&self, name: &str) -> Result<PathBuf> {
        let id = Uuid::parse_str(name)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "缓存文件名无效"))?;
        Ok(self.dir.join(id.simple().to_string()))
    }

    async fn evict(&self, limit: u64) -> Result<()> {
        let mut size = self.store.cache_stats()?.size_bytes;
        if size <= limit {
            return Ok(());
        }
        for entry in self.store.cache_lru()? {
            match tokio::fs::remove_file(self.file(&entry.file_name)?).await {
                Ok(()) => (),
                Err(err) if err.kind() == io::ErrorKind::NotFound => (),
                Err(err) => return Err(err.into()),
            }
            self.store.remove_cache(&entry.key)?;
            size -= entry.size_bytes;
            if size <= limit {
                break;
            }
        }
        Ok(())
    }

    async fn cached(&self, key: &str, request: Request) -> Result<Option<Response>> {
        let _guard = self.cache_lock.lock().await;
        let Some(entry) = self.store.cached(key)? else {
            return Ok(None);
        };
        let mut response = ServeFile::new(self.file(&entry.file_name)?)
            .try_call(request)
            .await?
            .map(Body::new);
        if response.status() == StatusCode::NOT_FOUND {
            self.store.remove_cache(key)?;
            return Ok(None);
        }
        if response.status().is_success() {
            let mime = HeaderValue::from_str(&entry.content_type)
                .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "音频格式无效"))?;
            response.headers_mut().insert(CONTENT_TYPE, mime);
            self.store.touch_cache(key)?;
        }
        Ok(Some(response))
    }

    async fn commit(&self, temp: TempPath, entry: CacheEntry) -> Result<()> {
        let _guard = self.cache_lock.lock().await;
        let limit = self.limit()?;
        if entry.size_bytes > limit || self.store.cached(&entry.key)?.is_some() {
            return Ok(());
        }
        let path = self.file(&entry.file_name)?;
        temp.persist(&path).map_err(io::Error::from)?;
        if let Err(error) = self.store.save_cache(&entry) {
            tokio::fs::remove_file(path).await?;
            return Err(error);
        }
        self.evict(limit).await
    }
}

impl IntoResponse for EngineError {
    fn into_response(self) -> Response {
        let status = match self {
            EngineError::Network(_) => StatusCode::BAD_GATEWAY,
            _ => StatusCode::INTERNAL_SERVER_ERROR,
        };
        (status, self.to_string()).into_response()
    }
}

async fn stream(
    State(inner): State<Arc<Inner>>,
    RoutePath(key): RoutePath<String>,
    Query(query): Query<HashMap<String, String>>,
    request: Request,
) -> Result<Response> {
    if query.get("token") != Some(&inner.token) {
        return Ok(StatusCode::FORBIDDEN.into_response());
    }
    let Some(info) = inner.streams.read().get(&key).cloned() else {
        return Ok(StatusCode::NOT_FOUND.into_response());
    };
    let range = request.headers().get(RANGE).cloned();
    if let Some(hit) = inner.cached(&key, request).await? {
        return Ok(hit);
    }
    let mut upstream = inner.client.get(info.url);
    for (header, value) in info.headers {
        upstream = upstream.header(header, value);
    }
    if let Some(range) = range {
        upstream = upstream.header(RANGE, range);
    }
    let upstream = upstream.send().await?;
    let status = upstream.status();
    let mut response = Response::new(Body::empty());
    *response.status_mut() = status;
    for header in [ACCEPT_RANGES, CONTENT_RANGE, CONTENT_LENGTH, CONTENT_TYPE] {
        if let Some(value) = upstream.headers().get(&header) {
            response.headers_mut().insert(header, value.clone());
        }
    }
    let limit = inner.limit()?;
    *response.body_mut() = match cacheable_full_length(&upstream) {
        Some(expected_len)
            if limit > 0 && expected_len.is_none_or(|size| size > 0 && size <= limit) =>
        {
            Body::from_stream(cache_stream(inner, key, upstream, expected_len))
        }
        _ => Body::from_stream(upstream.bytes_stream()),
    };
    Ok(response)
}

fn cacheable_full_length(upstream: &reqwest::Response) -> Option<Option<u64>> {
    match upstream.status() {
        StatusCode::OK => Some(upstream.content_length()),
        StatusCode::PARTIAL_CONTENT => {
            let value = upstream.headers().get(CONTENT_RANGE)?.to_str().ok()?;
            let (span, total) = value.strip_prefix("bytes ")?.split_once('/')?;
            let (start, end) = span.split_once('-')?;
            let start = start.parse::<u64>().ok()?;
            let end = end.parse::<u64>().ok()?;
            let total = total.parse::<u64>().ok()?;
            (start == 0 && total > 0 && end.checked_add(1) == Some(total)).then_some(Some(total))
        }
        _ => None,
    }
}

fn cache_stream(
    inner: Arc<Inner>,
    key: String,
    mut upstream: reqwest::Response,
    expected_len: Option<u64>,
) -> impl Stream<Item = Result<Bytes>> {
    async_stream::try_stream! {
        let length = expected_len.or_else(|| upstream.content_length());
        let content_type = upstream.headers().get(CONTENT_TYPE).and_then(|v| v.to_str().ok())
            .unwrap_or("application/octet-stream").to_owned();
        let (file, temp) = tempfile::Builder::new().suffix(".tmp").tempfile_in(&inner.dir)?.into_parts();
        let mut file = File::from_std(file);
        let mut size_bytes = 0;
        // 已知长度时，发送最后一块后客户端可能直接断开，须在此之前完成落盘。
        let last = loop {
            let Some(chunk) = upstream.chunk().await? else { break None };
            file.write_all(&chunk).await?;
            size_bytes += chunk.len() as u64;
            if Some(size_bytes) == length { break Some(chunk); }
            yield chunk;
        };
        file.flush().await?;
        drop(file);
        if size_bytes > 0 && length.is_none_or(|n| n == size_bytes) {
            inner.commit(temp, CacheEntry {
                key, file_name: Uuid::new_v4().simple().to_string(), size_bytes, content_type,
            }).await?;
        }
        if let Some(chunk) = last { yield chunk; }
    }
}

fn allowed_cover_host(host: &str) -> bool {
    let host = host.to_ascii_lowercase();
    [
        "music.126.net",
        "126.net",
        "gtimg.cn",
        "qpic.cn",
        "y.qq.com",
        "qq.com",
    ]
    .iter()
    .any(|suffix| host == *suffix || host.ends_with(&format!(".{suffix}")))
}

async fn cover(
    State(inner): State<Arc<Inner>>,
    Query(query): Query<HashMap<String, String>>,
) -> Result<Response> {
    if query.get("token") != Some(&inner.token) {
        return Ok(StatusCode::FORBIDDEN.into_response());
    }
    let Some(raw) = query.get("url") else {
        return Ok(StatusCode::BAD_REQUEST.into_response());
    };
    let Ok(parsed) = reqwest::Url::parse(raw) else {
        return Ok(StatusCode::BAD_REQUEST.into_response());
    };
    if !matches!(parsed.scheme(), "https" | "http")
        || !parsed.host_str().is_some_and(allowed_cover_host)
    {
        return Ok(StatusCode::FORBIDDEN.into_response());
    }
    let upstream = inner
        .client
        .get(parsed)
        .header(
            "User-Agent",
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        )
        .send()
        .await?;
    if !upstream.status().is_success() {
        return Ok(StatusCode::BAD_GATEWAY.into_response());
    }
    let content_type = upstream
        .headers()
        .get(CONTENT_TYPE)
        .cloned()
        .unwrap_or_else(|| HeaderValue::from_static("image/jpeg"));
    let bytes = upstream.bytes().await?;
    let mut response = Response::new(Body::from(bytes));
    response.headers_mut().insert(CONTENT_TYPE, content_type);
    response
        .headers_mut()
        .insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    response.headers_mut().insert(
        CACHE_CONTROL,
        HeaderValue::from_static("public, max-age=86400"),
    );
    Ok(response)
}
