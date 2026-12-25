use std::{collections::HashMap, fs, sync::Arc, time::Duration};

use axum::{
    Router,
    body::Body,
    extract::State,
    http::{HeaderMap, Response, StatusCode},
    routing::get,
};
use parking_lot::Mutex;
use player_engine::{Settings, Store, StreamProxy};
use provider_core::{AudioQuality, StreamInfo};
use reqwest::Client;
use tokio::{net::TcpListener, sync::Notify, time::timeout};

const SIZE: usize = 400 * 1024;
type Requests = Arc<Mutex<Vec<HeaderMap>>>;
type TestResult = Result<(), Box<dyn std::error::Error>>;

async fn audio(State(requests): State<Requests>, headers: HeaderMap) -> Response<Body> {
    let range = headers
        .get("range")
        .and_then(|v| v.to_str().ok())
        .map(str::to_owned);
    requests.lock().push(headers);
    let mut builder = Response::builder()
        .header("content-type", "audio/mpeg")
        .header("accept-ranges", "bytes");
    let bytes = match range.as_deref() {
        Some("bytes=0-") => {
            builder = builder
                .status(206)
                .header("content-range", format!("bytes 0-{}/{SIZE}", SIZE - 1));
            0..SIZE
        }
        Some(_) => {
            builder = builder
                .status(206)
                .header("content-range", format!("bytes 10-19/{SIZE}"));
            10..20
        }
        None => 0..SIZE,
    };
    builder
        .body(Body::from(bytes.map(|n| n as u8).collect::<Vec<_>>()))
        .unwrap()
}

struct Fixture {
    dir: tempfile::TempDir,
    store: Store,
    proxy: StreamProxy,
    client: Client,
    requests: Requests,
    info: StreamInfo,
}

impl Fixture {
    async fn start() -> Self {
        let requests = Requests::default();
        let router = Router::new()
            .route("/audio", get(audio))
            .with_state(requests.clone());
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
        let dir = tempfile::tempdir().unwrap();
        let store = Store::open(":memory:").unwrap();
        store
            .save_settings(&Settings {
                cache_limit_mb: 1,
                ..Default::default()
            })
            .unwrap();
        let proxy = StreamProxy::start(dir.path(), store.clone()).await.unwrap();
        let client = Client::builder().no_proxy().build().unwrap();
        let info = StreamInfo {
            url: format!("http://{addr}/audio"),
            headers: HashMap::from([
                ("Referer".into(), "https://example.test/".into()),
                ("User-Agent".into(), "musicpe-test".into()),
                ("Cookie".into(), "session=test".into()),
            ]),
            quality: AudioQuality::High,
            format: "mp3".into(),
            bitrate_kbps: 320,
            expires_at_ms: None,
        };
        Self {
            dir,
            store,
            proxy,
            client,
            requests,
            info,
        }
    }

    fn url(&self, key: &str) -> String {
        self.proxy.register_stream(key, self.info.clone())
    }

    fn files(&self) -> Vec<std::path::PathBuf> {
        fs::read_dir(self.dir.path().join("audio_cache"))
            .unwrap()
            .map(|p| p.unwrap().path())
            .collect()
    }

    async fn fetch(&self, url: &str) {
        let response = self.client.get(url).send().await.unwrap();
        assert_eq!(response.status(), StatusCode::OK);
        assert_eq!(response.headers()["content-type"], "audio/mpeg");
        assert_eq!(response.headers()["accept-ranges"], "bytes");
        assert_eq!(response.content_length(), Some(SIZE as u64));
        let bytes = response.bytes().await.unwrap();
        assert_eq!(bytes.len(), SIZE);
        assert!(bytes.iter().enumerate().all(|(i, &b)| b == i as u8));
    }
}

#[tokio::test]
async fn token_headers_cold_range_full_cache_and_local_seek() -> TestResult {
    let app = Fixture::start().await;
    let url = app.url("netease:歌/曲?#1");
    assert!(url.starts_with("http://127.0.0.1:"));
    let (base, _) = url.split_once('?').unwrap();
    for invalid in [base.to_owned(), format!("{base}?token=wrong")] {
        assert_eq!(
            app.client.get(invalid).send().await?.status(),
            StatusCode::FORBIDDEN
        );
    }
    assert!(app.requests.lock().is_empty());
    let seek = app
        .client
        .get(&url)
        .header("Range", "bytes=10-19")
        .send()
        .await?;
    assert_eq!(seek.status(), 206);
    assert_eq!(
        seek.headers()["content-range"],
        format!("bytes 10-19/{SIZE}")
    );
    assert_eq!(seek.bytes().await?.as_ref(), &(10..20).collect::<Vec<u8>>());
    assert_eq!(app.requests.lock()[0]["range"], "bytes=10-19");
    assert_eq!(app.store.cache_stats()?.entry_count, 0);
    assert!(app.files().is_empty());

    app.fetch(&url).await;
    {
        let requests = app.requests.lock();
        assert_eq!(requests.len(), 2);
        for headers in &*requests {
            assert_eq!(headers["referer"], "https://example.test/");
            assert_eq!(headers["user-agent"], "musicpe-test");
            assert_eq!(headers["cookie"], "session=test");
        }
    }
    assert_eq!(app.store.cache_stats()?.size_bytes, SIZE as u64);
    let files = app.files();
    assert_eq!(files.len(), 1);
    assert_eq!(fs::metadata(&files[0])?.len(), SIZE as u64);
    assert_ne!(files[0].extension().and_then(|s| s.to_str()), Some("tmp"));
    app.fetch(&url).await;
    for (range, start, end) in [
        ("bytes=3-27", 3, 27),
        ("bytes=-10", SIZE - 10, SIZE - 1),
        ("bytes=409590-", SIZE - 10, SIZE - 1),
    ] {
        let partial = app.client.get(&url).header("Range", range).send().await?;
        assert_eq!(partial.status(), 206);
        assert_eq!(partial.headers()["accept-ranges"], "bytes");
        assert_eq!(partial.headers()["content-type"], "audio/mpeg");
        assert_eq!(
            partial.headers()["content-range"],
            format!("bytes {start}-{end}/{SIZE}")
        );
        assert_eq!(partial.content_length(), Some((end - start + 1) as u64));
        assert_eq!(
            partial.bytes().await?.as_ref(),
            &(start..=end).map(|n| n as u8).collect::<Vec<_>>()
        );
    }
    let invalid = app
        .client
        .get(&url)
        .header("range", "bytes=500000-")
        .send()
        .await?;
    assert_eq!(invalid.status(), 416);
    assert_eq!(
        invalid.headers()["content-range"],
        format!("bytes */{SIZE}")
    );
    assert_eq!(app.requests.lock().len(), 2);
    Ok(())
}

#[tokio::test]
async fn cache_hits_refresh_lru_and_clear_removes_files_and_rows() -> TestResult {
    let app = Fixture::start().await;
    let (a, b, c) = (app.url("a"), app.url("b"), app.url("c"));
    app.fetch(&a).await;
    app.fetch(&b).await;
    app.fetch(&a).await;
    app.fetch(&c).await;
    assert_eq!(app.store.cache_stats()?.size_bytes, (2 * SIZE) as u64);
    assert_eq!(app.files().len(), 2);
    app.fetch(&a).await;
    assert_eq!(app.requests.lock().len(), 3);
    app.fetch(&b).await;
    assert_eq!(app.requests.lock().len(), 4);
    app.proxy.clear_cache().await?;
    assert!(app.files().is_empty());
    assert_eq!(app.store.cache_stats()?.entry_count, 0);
    Ok(())
}

#[tokio::test]
async fn concurrent_cold_requests_commit_once_and_zero_limit_disables_writes() -> TestResult {
    let app = Fixture::start().await;
    let url = app.url("same");
    tokio::join!(app.fetch(&url), app.fetch(&url));
    assert_eq!(app.store.cache_stats()?.entry_count, 1);
    assert_eq!(app.files().len(), 1);
    app.store.save_settings(&Settings {
        cache_limit_mb: 0,
        ..Default::default()
    })?;
    app.proxy.trim_cache().await?;
    app.fetch(&url).await;
    assert_eq!(app.store.cache_stats()?.size_bytes, 0);
    assert!(app.files().is_empty());
    Ok(())
}

#[tokio::test]
async fn chunked_stream_reaches_player_before_eof_and_cancel_discards_temp_file() -> TestResult {
    let mut app = Fixture::start().await;
    let gate = Arc::new(Notify::new());
    let wait = gate.clone();
    let router = Router::new().route(
        "/chunks",
        get(move || async move {
            Body::from_stream(async_stream::stream! {
                yield Ok::<_, std::io::Error>("first");
                wait.notified().await;
                yield Ok("last");
            })
        }),
    );
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    app.info.url = format!("http://{}/chunks", listener.local_addr()?);
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    let url = app.url("chunked");
    let first_chunk = || async {
        let mut response = app.client.get(&url).send().await.unwrap();
        assert_eq!(response.chunk().await.unwrap().unwrap(), "first");
        assert_eq!(app.store.cache_stats().unwrap().entry_count, 0);
        assert_eq!(app.files()[0].extension().unwrap(), "tmp");
        response
    };
    let deadline = Duration::from_secs(3);
    drop(timeout(deadline, first_chunk()).await?);
    timeout(deadline, async {
        while !app.files().is_empty() {
            tokio::task::yield_now().await;
        }
    })
    .await?;
    let response = timeout(deadline, first_chunk()).await?;
    gate.notify_waiters();
    assert_eq!(timeout(deadline, response.bytes()).await??, "last");
    assert_eq!(app.store.cache_stats()?.size_bytes, 9);
    assert_eq!(fs::read(&app.files()[0])?, b"firstlast");
    Ok(())
}

#[tokio::test]
async fn restarting_rotates_token_and_reuses_disk_entry() -> TestResult {
    let app = Fixture::start().await;
    let url = app.url("persistent");
    app.fetch(&url).await;
    let restarted = StreamProxy::start(app.dir.path(), app.store.clone()).await?;
    let fresh = restarted.register_stream("persistent", app.info.clone());
    let (base, new_token) = fresh.split_once('?').unwrap();
    let old_token = url.split_once('?').unwrap().1;
    assert_ne!(old_token, new_token);
    assert_eq!(
        app.client
            .get(format!("{base}?{old_token}"))
            .send()
            .await?
            .status(),
        403
    );
    app.fetch(&fresh).await;
    assert_eq!(app.requests.lock().len(), 1);
    Ok(())
}

#[tokio::test]
async fn initial_open_range_206_caches_full_file_on_disk() -> TestResult {
    let app = Fixture::start().await;
    let url = app.url("webview-initial");
    let first = app
        .client
        .get(&url)
        .header("Range", "bytes=0-")
        .send()
        .await?;
    assert_eq!(first.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(first.bytes().await?.len(), SIZE);
    assert_eq!(app.store.cache_stats()?.entry_count, 1);
    assert_eq!(app.store.cache_stats()?.size_bytes, SIZE as u64);
    assert_eq!(app.files().len(), 1);

    let second = app
        .client
        .get(&url)
        .header("Range", "bytes=0-")
        .send()
        .await?;
    assert_eq!(second.status(), StatusCode::PARTIAL_CONTENT);
    assert_eq!(second.bytes().await?.len(), SIZE);
    assert_eq!(app.requests.lock().len(), 1);
    Ok(())
}
