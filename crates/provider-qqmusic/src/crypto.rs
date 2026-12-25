use base64::{Engine as _, engine::general_purpose::STANDARD};
use sha1::{Digest, Sha1};

const PART1_ORDER: [usize; 8] = [23, 14, 6, 36, 16, 40, 7, 19];
const PART2_ORDER: [usize; 8] = [16, 1, 32, 12, 19, 27, 8, 5];
const XOR_KEY: [u8; 20] = [
    89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179,
];

/// QQ 音乐 `zzc` 签名。
pub fn sign_payload(payload: &str) -> String {
    let digest = hex::encode_upper(Sha1::digest(payload.as_bytes()));
    let bytes = digest.as_bytes();
    let pick = |order: &[usize]| -> String {
        order
            .iter()
            .filter(|index| **index < 40)
            .filter_map(|index| bytes.get(*index))
            .map(|byte| *byte as char)
            .collect()
    };
    let part1 = pick(&PART1_ORDER);
    let part2 = pick(&PART2_ORDER);

    // 20 字节：40 位 hex 两两成对，与固定 key 逐字节异或
    let mut out = [0u8; 20];
    for i in 0..20 {
        let high = bytes.get(i * 2).and_then(|b| nibble(*b)).unwrap_or(0);
        let low = bytes.get(i * 2 + 1).and_then(|b| nibble(*b)).unwrap_or(0);
        out[i] = ((high << 4) | low) ^ XOR_KEY[i];
    }
    let part3: String = STANDARD
        .encode(out)
        .chars()
        .filter(|c| !matches!(c, '/' | '+' | '='))
        .collect();

    format!("zzc{part1}{part3}{part2}").to_lowercase()
}

fn nibble(byte: u8) -> Option<u8> {
    (byte as char).to_digit(16).map(|value| value as u8)
}

/// QQ 登录 `ptqrtoken` 哈希。
pub fn hash33(s: &str) -> u32 {
    let mut hash: u32 = 0;
    for unit in s.encode_utf16() {
        hash = hash
            .wrapping_add(hash.wrapping_shl(5))
            .wrapping_add(unit as u32);
    }
    hash & 0x7fff_ffff
}

/// QQ 音乐 web `g_tk`（基于 skey），保留供 web 端接口复用。
#[allow(dead_code)]
pub fn g_tk(skey: &str) -> u32 {
    let mut hash: u32 = 5381;
    for byte in skey.bytes() {
        hash = hash
            .wrapping_add(hash.wrapping_shl(5))
            .wrapping_add(byte as u32);
    }
    hash & 0x7fff_ffff
}

/// 解析 Cookie 键值对（按出现顺序，同名去重保留首个）。
pub fn parse_cookies(cookie: &str) -> Vec<(String, String)> {
    let mut pairs: Vec<(String, String)> = Vec::new();
    for segment in cookie.split(';') {
        let segment = segment.trim();
        if segment.is_empty() {
            continue;
        }
        let Some((name, value)) = segment.split_once('=') else {
            continue;
        };
        let name = name.trim();
        if name.is_empty() {
            continue;
        }
        if pairs.iter().any(|(existing, _)| existing == name) {
            continue;
        }
        pairs.push((name.to_string(), value.trim().to_string()));
    }
    pairs
}

pub fn cookie_value<'a>(cookie: &'a str, name: &str) -> Option<&'a str> {
    for segment in cookie.split(';') {
        if let Some((key, value)) = segment.trim().split_once('=')
            && key.trim() == name
        {
            let value = value.trim();
            if !value.is_empty() {
                return Some(value);
            }
        }
    }
    None
}

/// 提取登录 QQ 号：`uin` → `o_cookie` → `p_uin` → `wxuin`，去掉前导 `o` 与非数字。
pub fn extract_uin(cookie: &str) -> Option<String> {
    for name in ["uin", "o_cookie", "p_uin", "wxuin"] {
        if let Some(raw) = cookie_value(cookie, name) {
            let digits: String = raw
                .trim_start_matches('o')
                .chars()
                .filter(|c| c.is_ascii_digit())
                .collect();
            if !digits.is_empty() {
                return Some(digits);
            }
        }
    }
    None
}

/// 提取音乐密钥：`qqmusic_key` → `qm_keyst` → `p_skey`。
pub fn extract_music_key(cookie: &str) -> Option<String> {
    for name in ["qqmusic_key", "qm_keyst", "p_skey"] {
        if let Some(value) = cookie_value(cookie, name) {
            return Some(value.to_string());
        }
    }
    None
}

/// 合成一条合法 Cookie 头（去重、去掉 CR/LF）。
pub fn build_cookie(pairs: &[(String, String)]) -> String {
    let mut merged: Vec<(String, String)> = Vec::new();
    for (name, value) in pairs {
        let name = name.trim();
        let value = value.trim().replace(['\r', '\n'], "");
        if name.is_empty() || value.is_empty() {
            continue;
        }
        if let Some(existing) = merged.iter_mut().find(|(key, _)| key == name) {
            existing.1 = value;
        } else {
            merged.push((name.to_string(), value));
        }
    }
    merged
        .into_iter()
        .map(|(key, value)| format!("{key}={value}"))
        .collect::<Vec<_>>()
        .join("; ")
}

/// 清洗外部传入的 Cookie，移除换行避免请求头注入。
pub fn sanitize_cookie(cookie: &str) -> String {
    let pairs = parse_cookies(&cookie.replace(['\r', '\n'], " "));
    build_cookie(&pairs)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sign_payload_is_deterministic_and_prefixed() {
        let first = sign_payload("{\"comm\":{\"ct\":24,\"cv\":0}}");
        let second = sign_payload("{\"comm\":{\"ct\":24,\"cv\":0}}");
        assert_eq!(first, second);
        assert!(first.starts_with("zzc"));
        assert_eq!(first, first.to_lowercase());
        assert_ne!(first, sign_payload("{\"comm\":{\"ct\":24,\"cv\":1}}"));
        assert_eq!(first.len(), 44);
        assert!(!first.contains('+'));
        assert!(!first.contains('/'));
        assert!(!first.contains('='));
    }

    #[test]
    fn sign_payload_matches_reference_vector() {
        assert_eq!(
            sign_payload("{\"req_0\":{\"module\":\"music.search.SearchCgiService\"}}"),
            "zzcf30d32alvfzlnwcc6dfhskcfwr5wnvqs83fe3a500"
        );
    }

    #[test]
    fn hash33_and_gtk_are_stable() {
        assert_eq!(hash33(""), 0);
        assert_eq!(hash33("abc"), {
            let mut hash: u32 = 0;
            for unit in "abc".encode_utf16() {
                hash = hash.wrapping_add(hash.wrapping_shl(5)).wrapping_add(unit as u32);
            }
            hash & 0x7fff_ffff
        });
        assert_eq!(hash33("qrsig"), hash33("qrsig"));
        assert_ne!(hash33("qrsig"), hash33("qrsih"));
        assert_eq!(g_tk(""), 5381);
        assert!(g_tk("skey") <= 0x7fff_ffff);
    }

    #[test]
    fn extracts_uin_and_music_key() {
        let cookie = "pgv_pvid=123; uin=o0451234567; qqmusic_key=Q_H_L_abcDEF; p_skey=px";
        assert_eq!(extract_uin(cookie).as_deref(), Some("0451234567"));
        assert_eq!(extract_music_key(cookie).as_deref(), Some("Q_H_L_abcDEF"));

        let fallback = "o_cookie=987654321; qm_keyst=zzz";
        assert_eq!(extract_uin(fallback).as_deref(), Some("987654321"));
        assert_eq!(extract_music_key(fallback).as_deref(), Some("zzz"));

        let wx = "wxuin=1234567890; p_skey=only_skey";
        assert_eq!(extract_uin(wx).as_deref(), Some("1234567890"));
        assert_eq!(extract_music_key(wx).as_deref(), Some("only_skey"));

        assert_eq!(extract_uin("foo=bar"), None);
        assert_eq!(extract_music_key("foo=bar"), None);
    }

    #[test]
    fn cookie_parsing_dedupes_and_sanitizes() {
        let pairs = parse_cookies("a=1; b=2; a=3");
        assert_eq!(
            pairs,
            vec![("a".to_string(), "1".to_string()), ("b".to_string(), "2".to_string())]
        );
        let merged = build_cookie(&[
            ("a".to_string(), "1".to_string()),
            ("b".to_string(), "2".to_string()),
            ("a".to_string(), "9".to_string()),
        ]);
        assert_eq!(merged, "a=9; b=2");
        assert_eq!(cookie_value("a=1; b=", "b"), None);
        assert!(!sanitize_cookie("a=1\r\nX-Injected: 1; b=2").contains('\n'));
    }
}
