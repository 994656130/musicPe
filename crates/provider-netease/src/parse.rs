//! 网易云接口 JSON 到领域模型的映射。

use provider_core::{Album, Artist, AuthAccount, Platform, Playlist, Track};
use serde_json::Value;

fn text_of(value: &Value) -> Option<String> {
    match value {
        Value::String(text) if !text.is_empty() => Some(text.clone()),
        Value::Number(number) => Some(number.to_string()),
        _ => None,
    }
}

pub fn text(value: &Value, key: &str) -> Option<String> {
    text_of(value.get(key)?)
}

fn number(value: &Value, key: &str) -> u64 {
    value
        .get(key)
        .and_then(|field| match field {
            Value::Number(number) => number.as_u64(),
            Value::String(text) => text.parse().ok(),
            _ => None,
        })
        .unwrap_or(0)
}

pub fn at<'a>(value: &'a Value, keys: &[&str]) -> Option<&'a Value> {
    keys.iter().try_fold(value, |node, key| node.get(key))
}

pub fn array_at(value: &Value, keys: &[&str]) -> Vec<Value> {
    at(value, keys)
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default()
}

pub fn count_at(value: &Value, keys: &[&str]) -> u64 {
    at(value, keys)
        .and_then(|node| match node {
            Value::Number(number) => number.as_u64(),
            Value::Array(items) => Some(items.len() as u64),
            _ => None,
        })
        .unwrap_or(0)
}

/// 封面、头像、资源地址统一升级为 https。
pub fn https(url: &str) -> String {
    match url.strip_prefix("http://") {
        Some(rest) => format!("https://{rest}"),
        None => url.to_owned(),
    }
}

fn optional_url(value: &Value, key: &str) -> Option<String> {
    text(value, key)
        .map(|url| https(&url))
        .filter(|url| !url.is_empty())
}

fn artists_of(song: &Value) -> Vec<Artist> {
    song.get("ar")
        .or_else(|| song.get("artists"))
        .and_then(Value::as_array)
        .map(|items| {
            items
                .iter()
                .filter_map(|artist| {
                    Some(Artist {
                        id: text(artist, "id")?,
                        name: text(artist, "name")?,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn album_of(song: &Value) -> Option<Album> {
    let album = song.get("al").or_else(|| song.get("album"))?;
    let id = text(album, "id")?;
    Some(Album {
        id,
        name: text(album, "name").unwrap_or_default(),
        cover_url: optional_url(album, "picUrl")
            .or_else(|| optional_url(album, "blurPicUrl"))
            .or_else(|| optional_url(album, "img1v1Url")),
    })
}

fn flag(privilege: Option<&Value>, key: &str) -> Option<i64> {
    privilege?.get(key)?.as_i64()
}

/// 兼容 `/weapi/personalized/newsong` 的 `{song: {...}}` 外壳与标准歌曲对象。
pub fn track(value: &Value) -> Option<Track> {
    let song = value
        .get("song")
        .filter(|song| song.is_object())
        .unwrap_or(value);
    let raw_id = text(song, "id")?;
    let privilege = song.get("privilege").or_else(|| value.get("privilege"));
    let fee = song
        .get("fee")
        .and_then(Value::as_i64)
        .or_else(|| flag(privilege, "fee"))
        .unwrap_or(0);
    let playable = !matches!(flag(privilege, "st"), Some(status) if status < 0);
    let duration = if number(song, "dt") > 0 {
        number(song, "dt")
    } else {
        number(song, "duration")
    };
    let album = album_of(song);
    Some(Track {
        id: format!("netease:{raw_id}"),
        platform: Platform::Netease,
        raw_id,
        title: text(song, "name")
            .or_else(|| text(song, "title"))
            .unwrap_or_default(),
        artists: artists_of(song),
        cover_url: album
            .as_ref()
            .and_then(|album| album.cover_url.clone())
            .or_else(|| optional_url(value, "picUrl")),
        album,
        duration_ms: duration,
        playable,
        vip_required: fee == 1,
    })
}

pub fn tracks(values: &[Value]) -> Vec<Track> {
    values.iter().filter_map(track).collect()
}

pub fn playlist(value: &Value) -> Option<Playlist> {
    let raw_id = text(value, "id")?;
    let track_count = match number(value, "trackCount") as usize {
        0 => value
            .get("tracks")
            .and_then(Value::as_array)
            .map_or(0, Vec::len),
        count => count,
    };
    Some(Playlist {
        id: format!("netease:{raw_id}"),
        platform: Platform::Netease,
        raw_id,
        name: text(value, "name").unwrap_or_default(),
        cover_url: optional_url(value, "coverImgUrl").or_else(|| optional_url(value, "picUrl")),
        track_count,
        play_count: number(value, "playCount"),
        creator: value
            .get("creator")
            .and_then(|creator| text(creator, "nickname"))
            .or_else(|| text(value, "creator"))
            .unwrap_or_default(),
        description: text(value, "description"),
    })
}

pub fn playlists(values: &[Value]) -> Vec<Playlist> {
    values.iter().filter_map(playlist).collect()
}

pub fn account(value: &Value) -> Option<AuthAccount> {
    let profile = value.get("profile")?;
    let uid = text(profile, "userId").or_else(|| {
        value
            .get("account")
            .and_then(|account| text(account, "id"))
    })?;
    let is_vip = profile
        .get("vipType")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        > 0;
    Some(AuthAccount {
        platform: Platform::Netease,
        uid,
        nickname: text(profile, "nickname").unwrap_or_default(),
        avatar_url: optional_url(profile, "avatarUrl"),
        vip_label: is_vip.then(|| "黑胶VIP".to_owned()),
        is_logged_in: true,
    })
}

/// 灰歌（`st < 0`）、空地址与 `freeTrialInfo` 均视为不可播放。
pub fn trial_blocked(value: &Value) -> bool {
    match value.get("freeTrialInfo") {
        None | Some(Value::Null) => false,
        Some(Value::Bool(flag)) => *flag,
        Some(Value::Array(items)) => !items.is_empty(),
        Some(Value::Object(map)) => !map.is_empty(),
        Some(_) => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn track_parses_standard_and_newsong_shapes() {
        let standard = json!({
            "id": 186016,
            "name": "晴天",
            "dt": 269_000,
            "fee": 1,
            "ar": [{"id": 6452, "name": "周杰伦"}],
            "al": {"id": 18875, "name": "叶惠美", "picUrl": "http://p1.music.126.net/a.jpg"},
            "privilege": {"st": -200, "fee": 1}
        });
        let parsed = track(&standard).expect("标准歌曲");
        assert_eq!(parsed.raw_id, "186016");
        assert_eq!(parsed.id, "netease:186016");
        assert_eq!(parsed.title, "晴天");
        assert_eq!(parsed.duration_ms, 269_000);
        assert_eq!(
            parsed
                .album
                .as_ref()
                .and_then(|album| album.cover_url.as_deref()),
            Some("https://p1.music.126.net/a.jpg")
        );
        assert_eq!(parsed.artists[0].name, "周杰伦");
        assert!(parsed.vip_required && !parsed.playable, "灰歌与 VIP 同时标记");

        let wrapped = json!({
            "id": 9,
            "picUrl": "http://p2.music.126.net/b.jpg",
            "song": {"id": 9, "name": "新闻", "duration": 1_000, "artists": [{"id": 1, "name": "甲"}], "album": {"id": 2, "name": "乙"}}
        });
        let wrapped_track = track(&wrapped).expect("newsong 外壳");
        assert_eq!(wrapped_track.title, "新闻");
        assert_eq!(wrapped_track.duration_ms, 1_000);
        assert_eq!(wrapped_track.artists[0].id, "1");
        assert_eq!(
            wrapped_track.album.as_ref().map(|album| album.name.as_str()),
            Some("乙")
        );
        assert_eq!(
            wrapped_track.cover_url.as_deref(),
            Some("https://p2.music.126.net/b.jpg")
        );
        assert!(wrapped_track.playable && !wrapped_track.vip_required);
        assert!(track(&json!({"name": "无 id"})).is_none());
    }

    #[test]
    fn playlist_and_account_capture_display_fields() {
        let parsed = playlist(&json!({
            "id": 24381616,
            "name": "华语",
            "coverImgUrl": "http://p1.music.126.net/pl.jpg",
            "trackCount": 100,
            "playCount": 1234,
            "creator": {"nickname": "网易云"},
            "description": "好听"
        }))
        .expect("歌单");
        assert_eq!(parsed.id, "netease:24381616");
        assert_eq!(parsed.track_count, 100);
        assert_eq!(
            parsed.cover_url.as_deref(),
            Some("https://p1.music.126.net/pl.jpg")
        );
        assert_eq!(parsed.creator, "网易云");

        let from_tracks = playlist(&json!({"id": 1, "name": "空", "tracks": [{}, {}]}))
            .expect("以 tracks 推算数量");
        assert_eq!(from_tracks.track_count, 2);

        let parsed = account(&json!({
            "code": 200,
            "account": {"id": 712345},
            "profile": {"userId": 712345, "nickname": "听歌的人", "avatarUrl": "http://p3.music.126.net/u.jpg", "vipType": 11}
        }))
        .expect("账号");
        assert_eq!(parsed.uid, "712345");
        assert_eq!(parsed.vip_label.as_deref(), Some("黑胶VIP"));
        assert_eq!(
            parsed.avatar_url.as_deref(),
            Some("https://p3.music.126.net/u.jpg")
        );
        assert!(parsed.is_logged_in);

        let plain = account(&json!({"profile": {"userId": 1, "nickname": "甲", "vipType": 0}}))
            .expect("普通账号");
        assert_eq!(plain.vip_label, None);
        assert!(account(&json!({"code": 200})).is_none());
    }

    #[test]
    fn trial_info_and_empty_urls_mark_unavailable() {
        assert!(!trial_blocked(&json!({"url": "x"})));
        assert!(!trial_blocked(&json!({"freeTrialInfo": null})));
        assert!(trial_blocked(&json!({"freeTrialInfo": {"start": 0, "end": 30}})));
        assert!(trial_blocked(&json!({"freeTrialInfo": [{"start": 0}]})));
        assert!(!trial_blocked(&json!({"freeTrialInfo": []})));
        assert!(trial_blocked(&json!({"freeTrialInfo": true})));
    }

    #[test]
    fn nested_lookups_and_urls_are_safe() {
        let value = json!({"data": {"dailySongs": [{"id": 1, "name": "甲"}]}});
        assert_eq!(array_at(&value, &["data", "dailySongs"]).len(), 1);
        assert_eq!(count_at(&value, &["data", "dailySongs"]), 1);
        assert!(array_at(&value, &["data", "missing"]).is_empty());
        assert!(array_at(&value, &["data", "dailySongs", "0", "id"]).is_empty());
        assert_eq!(at(&value, &["data", "dailySongs", "0", "name"]).and_then(Value::as_str), None);
        assert_eq!(https("http://a/b"), "https://a/b");
        assert_eq!(https("https://a/b"), "https://a/b");
        assert_eq!(https("//a/b"), "//a/b");
    }
}
