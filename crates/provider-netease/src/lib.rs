use std::time::Duration;

use async_trait::async_trait;
use parking_lot::RwLock;
use provider_core::{AuthAccount, MusicProvider, Platform, ProviderError, ProviderSession};
use reqwest::Client;
use tokio::{
    sync::Mutex,
    time::{Instant, sleep_until},
};

pub struct NeteaseProvider {
    client: Client,
    next_request: Mutex<Instant>,
    session: RwLock<ProviderSession>,
}

impl NeteaseProvider {
    pub fn new() -> Result<Self, ProviderError> {
        let client = Client::builder()
            .build()
            .map_err(|_| ProviderError::Network)?;
        Ok(Self {
            client,
            next_request: Mutex::new(Instant::now()),
            session: RwLock::default(),
        })
    }

    pub async fn client(&self) -> &Client {
        let mut next = self.next_request.lock().await;
        sleep_until(*next).await;
        *next = Instant::now() + Duration::from_millis(350);
        &self.client
    }

    pub fn load_session(&self, cookie: String, account: AuthAccount) {
        *self.session.write() = ProviderSession {
            cookie: Some(cookie),
            account: Some(account),
        };
    }
}

#[async_trait]
impl MusicProvider for NeteaseProvider {
    fn platform(&self) -> Platform {
        Platform::Netease
    }

    async fn restore_cookie(&self, cookie: &str) -> Result<Option<AuthAccount>, ProviderError> {
        self.session.write().restore_cookie(cookie)
    }

    fn export_cookie(&self) -> Option<String> {
        self.session.read().cookie.clone()
    }

    fn current_account(&self) -> Option<AuthAccount> {
        self.session.read().account.clone()
    }

    fn logout(&self) {
        *self.session.write() = ProviderSession::default();
    }
}
