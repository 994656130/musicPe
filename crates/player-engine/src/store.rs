use std::{path::Path, sync::Arc};

use parking_lot::Mutex;
use provider_core::{AudioQuality, AuthAccount, FallbackMatch, Platform, ProviderSession, Track};
use rusqlite::{Connection, OptionalExtension, params};
use serde::{Deserialize, Serialize};

use crate::{EngineError, QueueState, Result};

fn default_true() -> bool {
    true
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub preferred_quality: AudioQuality,
    pub cache_limit_mb: u32,
    pub volume: f32,
    pub reduced_motion: bool,
    #[serde(default = "default_true")]
    pub minimize_to_tray: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            preferred_quality: AudioQuality::High,
            cache_limit_mb: 1024,
            volume: 0.8,
            reduced_motion: false,
            minimize_to_tray: true,
        }
    }
}

impl Settings {
    fn validate(&self) -> Result<()> {
        if !(0.0..=1.0).contains(&self.volume) {
            return Err(EngineError::InvalidVolume);
        }
        Ok(())
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CacheStats {
    pub entry_count: u64,
    pub size_bytes: u64,
    pub cache_limit_mb: u32,
}

pub(crate) struct CacheEntry {
    pub key: String,
    pub file_name: String,
    pub size_bytes: u64,
    pub content_type: String,
}

fn cache_entry(row: &rusqlite::Row<'_>) -> rusqlite::Result<CacheEntry> {
    Ok(CacheEntry {
        key: row.get(0)?,
        file_name: row.get(1)?,
        size_bytes: row.get(2)?,
        content_type: row.get(3)?,
    })
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedAccount {
    pub account: AuthAccount,
    pub cookie: String,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct RecentTrack {
    track: Track,
    played_at: i64,
}

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Backup {
    settings: Settings,
    queue: QueueState,
    recent_tracks: Vec<RecentTrack>,
    fallback_mappings: Vec<FallbackMatch>,
    #[serde(skip_serializing_if = "Option::is_none")]
    accounts: Option<Vec<SavedAccount>>,
}

#[derive(Clone)]
pub struct Store(Arc<Mutex<Connection>>);

impl Store {
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let db = Connection::open(path)?;
        db.execute_batch(
            "CREATE TABLE IF NOT EXISTS accounts (
                platform TEXT PRIMARY KEY, cookie TEXT NOT NULL, account_json TEXT NOT NULL, updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (id INTEGER PRIMARY KEY CHECK(id = 1), settings_json TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS queue_state (id INTEGER PRIMARY KEY CHECK(id = 1), queue_json TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS recent_tracks (
                track_id TEXT PRIMARY KEY, track_json TEXT NOT NULL, played_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS fallback_mappings (
                source_track_id TEXT PRIMARY KEY, target_track_json TEXT NOT NULL,
                score REAL NOT NULL, manual INTEGER NOT NULL, updated_at INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS cache_entries (
                cache_key TEXT PRIMARY KEY, file_name TEXT NOT NULL UNIQUE, size_bytes INTEGER NOT NULL,
                content_type TEXT NOT NULL, last_accessed_at INTEGER NOT NULL
            );"
        )?;
        db.execute(
            "INSERT OR IGNORE INTO settings VALUES(1, ?)",
            [serde_json::to_string(&Settings::default())?],
        )?;
        db.execute(
            "INSERT OR IGNORE INTO queue_state VALUES(1, ?)",
            [serde_json::to_string(&QueueState::default())?],
        )?;
        Ok(Self(Arc::new(Mutex::new(db))))
    }

    pub fn save_account(&self, account: &AuthAccount, cookie: &str) -> Result<()> {
        save_account(&self.0.lock(), account, cookie)
    }

    pub fn accounts(&self) -> Result<Vec<SavedAccount>> {
        accounts(&self.0.lock())
    }

    pub fn remove_account(&self, platform: Platform) -> Result<()> {
        self.0.lock().execute(
            "DELETE FROM accounts WHERE platform = ?",
            [platform.as_str()],
        )?;
        Ok(())
    }

    pub fn settings(&self) -> Result<Settings> {
        settings(&self.0.lock())
    }

    pub fn save_settings(&self, value: &Settings) -> Result<()> {
        save_settings(&self.0.lock(), value)
    }

    pub fn queue(&self) -> Result<QueueState> {
        queue(&self.0.lock())
    }

    pub fn save_queue(&self, state: &QueueState) -> Result<()> {
        save_queue(&self.0.lock(), state)
    }

    pub fn record_recent(&self, track: &Track) -> Result<()> {
        let mut db = self.0.lock();
        let tx = db.transaction()?;
        tx.execute("INSERT OR REPLACE INTO recent_tracks VALUES(?, ?, CAST(unixepoch('subsec') * 1000 AS INTEGER))",
            params![track.id, serde_json::to_string(track)?])?;
        tx.execute("DELETE FROM recent_tracks WHERE rowid IN (
            SELECT rowid FROM recent_tracks ORDER BY played_at DESC, rowid DESC LIMIT -1 OFFSET 200)", [])?;
        tx.commit()?;
        Ok(())
    }

    pub fn recent_tracks(&self) -> Result<Vec<Track>> {
        Ok(recent_tracks(&self.0.lock())?
            .into_iter()
            .map(|recent| recent.track)
            .collect())
    }

    pub fn save_fallback(&self, mapping: &FallbackMatch) -> Result<()> {
        save_fallback(&self.0.lock(), mapping)
    }

    pub fn fallback(&self, id: &str) -> Result<Option<FallbackMatch>> {
        let db = self.0.lock();
        let mut stmt = db.prepare("SELECT source_track_id, target_track_json, score, manual FROM fallback_mappings WHERE source_track_id = ?")?;
        stmt.query([id])?.next()?.map(read_fallback).transpose()
    }

    pub fn clear_fallback(&self, id: &str) -> Result<()> {
        self.0.lock().execute(
            "DELETE FROM fallback_mappings WHERE source_track_id = ?",
            [id],
        )?;
        Ok(())
    }

    pub fn export_backup_json(&self) -> Result<String> {
        self.export_backup_json_with_cookies(false)
    }

    pub fn export_backup_json_with_cookies(&self, include_cookies: bool) -> Result<String> {
        let db = self.0.lock();
        let mut stmt = db.prepare("SELECT source_track_id, target_track_json, score, manual FROM fallback_mappings ORDER BY source_track_id")?;
        let fallback_mappings = stmt
            .query_and_then([], read_fallback)?
            .collect::<Result<Vec<_>>>()?;
        let backup = Backup {
            settings: settings(&db)?,
            queue: queue(&db)?,
            recent_tracks: recent_tracks(&db)?,
            fallback_mappings,
            accounts: include_cookies.then(|| accounts(&db)).transpose()?,
        };
        Ok(serde_json::to_string(&backup)?)
    }

    pub fn import_backup_json(&self, json: &str) -> Result<()> {
        self.import_backup_json_with_cookies(json, false)
    }

    pub fn import_backup_json_with_cookies(&self, json: &str, include_cookies: bool) -> Result<()> {
        let backup: Backup = serde_json::from_str(json).map_err(|_| EngineError::InvalidBackup)?;
        let mut db = self.0.lock();
        let tx = db.transaction()?;
        save_settings(&tx, &backup.settings)?;
        save_queue(&tx, &backup.queue)?;
        tx.execute("DELETE FROM recent_tracks", [])?;
        for recent in backup.recent_tracks.iter().take(200).rev() {
            tx.execute(
                "INSERT INTO recent_tracks VALUES(?, ?, ?)",
                params![
                    recent.track.id,
                    serde_json::to_string(&recent.track)?,
                    recent.played_at
                ],
            )?;
        }
        tx.execute("DELETE FROM fallback_mappings", [])?;
        for mapping in &backup.fallback_mappings {
            if mapping.source_platform == mapping.target_track.platform
                || !(0.0..=1.0).contains(&mapping.score)
            {
                return Err(EngineError::InvalidBackup);
            }
            save_fallback(&tx, mapping)?;
        }
        if include_cookies && let Some(accounts) = backup.accounts {
            tx.execute("DELETE FROM accounts", [])?;
            for saved in accounts {
                ProviderSession::validate_cookie(&saved.cookie)
                    .map_err(|_| EngineError::InvalidBackup)?;
                save_account(&tx, &saved.account, &saved.cookie)?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn cache_stats(&self) -> Result<CacheStats> {
        let db = self.0.lock();
        let (entry_count, size_bytes) = db.query_row(
            "SELECT count(*), coalesce(sum(size_bytes), 0) FROM cache_entries",
            [],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        Ok(CacheStats {
            entry_count,
            size_bytes,
            cache_limit_mb: settings(&db)?.cache_limit_mb,
        })
    }

    pub(crate) fn cached(&self, key: &str) -> Result<Option<CacheEntry>> {
        Ok(self.0.lock().query_row("SELECT cache_key, file_name, size_bytes, content_type FROM cache_entries WHERE cache_key = ?", [key], cache_entry).optional()?)
    }

    pub(crate) fn touch_cache(&self, key: &str) -> Result<()> {
        self.0.lock().execute("UPDATE cache_entries SET last_accessed_at = max(CAST(unixepoch('subsec') * 1000 AS INTEGER),
            (SELECT max(last_accessed_at) + 1 FROM cache_entries)) WHERE cache_key = ?", [key])?;
        Ok(())
    }

    pub(crate) fn save_cache(&self, entry: &CacheEntry) -> Result<()> {
        self.0.lock().execute("INSERT INTO cache_entries VALUES(?, ?, ?, ?, max(CAST(unixepoch('subsec') * 1000 AS INTEGER),
            (SELECT coalesce(max(last_accessed_at), 0) + 1 FROM cache_entries)))",
            params![entry.key, entry.file_name, entry.size_bytes, entry.content_type])?;
        Ok(())
    }

    pub(crate) fn cache_lru(&self) -> Result<Vec<CacheEntry>> {
        let db = self.0.lock();
        let mut stmt = db.prepare("SELECT cache_key, file_name, size_bytes, content_type FROM cache_entries ORDER BY last_accessed_at")?;
        Ok(stmt
            .query_map([], cache_entry)?
            .collect::<rusqlite::Result<_>>()?)
    }

    pub(crate) fn remove_cache(&self, key: &str) -> Result<()> {
        self.0
            .lock()
            .execute("DELETE FROM cache_entries WHERE cache_key = ?", [key])?;
        Ok(())
    }
}

fn settings(db: &Connection) -> Result<Settings> {
    let json: String = db.query_row("SELECT settings_json FROM settings", [], |r| r.get(0))?;
    Ok(serde_json::from_str(&json)?)
}

fn save_settings(db: &Connection, value: &Settings) -> Result<()> {
    value.validate()?;
    db.execute(
        "UPDATE settings SET settings_json = ?",
        [serde_json::to_string(value)?],
    )?;
    Ok(())
}

fn queue(db: &Connection) -> Result<QueueState> {
    let json: String = db.query_row("SELECT queue_json FROM queue_state", [], |r| r.get(0))?;
    Ok(serde_json::from_str(&json)?)
}

fn save_queue(db: &Connection, state: &QueueState) -> Result<()> {
    state.validate()?;
    db.execute(
        "UPDATE queue_state SET queue_json = ?",
        [serde_json::to_string(state)?],
    )?;
    Ok(())
}

fn save_account(db: &Connection, account: &AuthAccount, cookie: &str) -> Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO accounts VALUES(?, ?, ?, unixepoch())",
        params![
            account.platform.as_str(),
            cookie,
            serde_json::to_string(account)?
        ],
    )?;
    Ok(())
}

fn accounts(db: &Connection) -> Result<Vec<SavedAccount>> {
    let mut stmt = db.prepare("SELECT account_json, cookie FROM accounts ORDER BY platform")?;
    stmt.query_and_then([], |row| {
        Ok(SavedAccount {
            account: serde_json::from_str(&row.get::<_, String>(0)?)?,
            cookie: row.get(1)?,
        })
    })?
    .collect()
}

fn recent_tracks(db: &Connection) -> Result<Vec<RecentTrack>> {
    let mut stmt = db.prepare(
        "SELECT track_json, played_at FROM recent_tracks ORDER BY played_at DESC, rowid DESC",
    )?;
    stmt.query_and_then([], |row| {
        Ok(RecentTrack {
            track: serde_json::from_str(&row.get::<_, String>(0)?)?,
            played_at: row.get(1)?,
        })
    })?
    .collect()
}

fn save_fallback(db: &Connection, mapping: &FallbackMatch) -> Result<()> {
    db.execute(
        "INSERT OR REPLACE INTO fallback_mappings VALUES(?, ?, ?, ?, unixepoch())",
        params![
            mapping.source_track_id,
            serde_json::to_string(&mapping.target_track)?,
            mapping.score,
            mapping.manual
        ],
    )?;
    Ok(())
}

fn read_fallback(row: &rusqlite::Row<'_>) -> Result<FallbackMatch> {
    let target_track: Track = serde_json::from_str(&row.get::<_, String>(1)?)?;
    Ok(FallbackMatch {
        source_platform: target_track.platform.other(),
        source_track_id: row.get(0)?,
        target_track,
        score: row.get(2)?,
        manual: row.get(3)?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_track;
    use provider_core::Platform::{Netease, QqMusic};

    #[test]
    fn backup_restores_data_but_credentials_need_explicit_opt_in() -> Result<()> {
        let db = Store::open(":memory:")?;
        let account = AuthAccount {
            platform: Netease,
            uid: "1".into(),
            nickname: "甲".into(),
            avatar_url: None,
            vip_label: None,
            is_logged_in: true,
        };
        db.save_account(&account, "id=private")?;
        let settings = Settings {
            cache_limit_mb: 48,
            volume: 0.5,
            reduced_motion: true,
            ..Default::default()
        };
        db.save_settings(&settings)?;
        let a = test_track(Netease, "1");
        let b = test_track(QqMusic, "2");
        let queue = QueueState {
            items: vec![a.clone(), b.clone()],
            current_index: Some(1),
            shuffle: true,
            ..Default::default()
        };
        db.save_queue(&queue)?;
        db.record_recent(&a)?;
        db.record_recent(&b)?;
        let mapping = FallbackMatch {
            source_platform: Netease,
            source_track_id: a.id.clone(),
            target_track: b,
            score: 0.91,
            manual: true,
        };
        db.save_fallback(&mapping)?;

        let safe = db.export_backup_json()?;
        assert!(
            !safe.contains("cookie") && !safe.contains("private") && !safe.contains("accounts")
        );
        let full = db.export_backup_json_with_cookies(true)?;
        let restored = Store::open(":memory:")?;
        restored.import_backup_json(&full)?;
        assert!(restored.accounts()?.is_empty());
        assert_eq!(restored.queue()?, queue);
        assert_eq!(restored.settings()?, settings);
        assert_eq!(restored.recent_tracks()?, db.recent_tracks()?);
        assert_eq!(restored.fallback(&a.id)?, Some(mapping));
        restored.import_backup_json_with_cookies(&full, true)?;
        let invalid = full.replace("id=private", "invalid");
        assert!(
            restored
                .import_backup_json_with_cookies(&invalid, true)
                .is_err()
        );
        restored.import_backup_json(&safe)?;
        assert_eq!(restored.accounts()?[0].cookie, "id=private");
        assert_eq!(restored.accounts()?[0].account, account);
        restored.remove_account(Netease)?;
        assert!(restored.accounts()?.is_empty());
        restored.clear_fallback(&a.id)?;
        assert!(restored.fallback(&a.id)?.is_none());
        Ok(())
    }

    #[test]
    fn invalid_import_rolls_back_earlier_changes() -> Result<()> {
        let db = Store::open(":memory:")?;
        let mut backup: serde_json::Value = serde_json::from_str(&db.export_backup_json()?)?;
        backup["settings"]["volume"] = 0.2.into();
        backup["queue"]["currentIndex"] = 10.into();
        assert!(db.import_backup_json(&backup.to_string()).is_err());
        assert_eq!(db.settings()?, Settings::default());
        assert!(db.import_backup_json("not json").is_err());
        assert!(
            db.save_settings(&Settings {
                volume: 2.0,
                ..Default::default()
            })
            .is_err()
        );
        Ok(())
    }

    #[test]
    fn recent_tracks_are_newest_first_and_capped_at_200() -> Result<()> {
        let db = Store::open(":memory:")?;
        for i in 0..202 {
            db.record_recent(&test_track(Netease, &i.to_string()))?;
        }
        db.record_recent(&test_track(Netease, "42"))?;
        let tracks = db.recent_tracks()?;
        assert_eq!(tracks.len(), 200);
        assert_eq!(tracks[0].raw_id, "42");
        assert_eq!(tracks[1].raw_id, "201");
        assert_eq!(tracks[199].raw_id, "2");
        Ok(())
    }
}
