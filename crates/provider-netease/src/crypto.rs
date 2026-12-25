//! 网易云 weapi / eapi 请求加密与 Cookie 辅助。

use aes::Aes128;
use base64::{Engine, engine::general_purpose::STANDARD};
use cipher::{Block, BlockEncrypt, KeyInit};
#[cfg(test)]
use cipher::BlockDecrypt;
use md5::{Digest, Md5};
use num_bigint::BigUint;

const PRESET_KEY: &[u8; 16] = b"0CoJUm6Qyw8W8jud";
const IV: &[u8; 16] = b"0102030405060708";
const EAPI_KEY: &[u8; 16] = b"e82ckenh8dichen8";
const EAPI_SEPARATOR: &str = "-36cd479b6b5-";
const RSA_MODULUS: &str = "00e0b509f6259df8642dbc35662901477df22677ec152b5ff68ace615bb7b725152b3ab17a876aea8a5aa76d2e417629ec4ee341f56135fccf695280104e0312ecbda92557c93870114af6c9d05c4f7f0c3685b7a46bee255932575cce10b424d813cfe4875d3e82047b97ddef52741d546b8e289dc6935b3ece0462db0a22b8e7";
const RSA_EXPONENT: &str = "010001";
const SECRET_ALPHABET: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

pub fn md5_hex(bytes: &[u8]) -> String {
    hex::encode(Md5::digest(bytes))
}

fn cipher_for(key: &[u8; 16]) -> Aes128 {
    Aes128::new(Block::<Aes128>::from_slice(key))
}

fn pkcs7_pad(data: &[u8]) -> Vec<u8> {
    let mut out = data.to_vec();
    let pad = 16 - data.len() % 16;
    out.resize(data.len() + pad, pad as u8);
    out
}

#[cfg(test)]
fn pkcs7_unpad(mut data: Vec<u8>) -> Option<Vec<u8>> {
    let pad = *data.last()? as usize;
    if pad == 0 || pad > 16 || pad > data.len() {
        return None;
    }
    if data[data.len() - pad..].iter().any(|&b| b as usize != pad) {
        return None;
    }
    data.truncate(data.len() - pad);
    Some(data)
}

pub fn aes_cbc_encrypt(key: &[u8; 16], iv: &[u8; 16], data: &[u8]) -> Vec<u8> {
    let cipher = cipher_for(key);
    let mut prev = *iv;
    let mut out = Vec::with_capacity(data.len() + 16);
    for chunk in pkcs7_pad(data).chunks_exact(16) {
        let mut block = Block::<Aes128>::default();
        for (i, byte) in chunk.iter().enumerate() {
            block[i] = byte ^ prev[i];
        }
        cipher.encrypt_block(&mut block);
        out.extend_from_slice(&block);
        prev.copy_from_slice(&block);
    }
    out
}

#[cfg(test)]
pub fn aes_cbc_decrypt(key: &[u8; 16], iv: &[u8; 16], data: &[u8]) -> Option<Vec<u8>> {
    if data.is_empty() || !data.len().is_multiple_of(16) {
        return None;
    }
    let cipher = cipher_for(key);
    let mut prev = *iv;
    let mut out = Vec::with_capacity(data.len());
    for chunk in data.chunks_exact(16) {
        let mut block = Block::<Aes128>::default();
        block.copy_from_slice(chunk);
        cipher.decrypt_block(&mut block);
        for (i, byte) in block.iter_mut().enumerate() {
            *byte ^= prev[i];
        }
        out.extend_from_slice(&block);
        prev.copy_from_slice(chunk);
    }
    pkcs7_unpad(out)
}

pub fn aes_ecb_encrypt(key: &[u8; 16], data: &[u8]) -> Vec<u8> {
    let cipher = cipher_for(key);
    let mut out = Vec::with_capacity(data.len() + 16);
    for chunk in pkcs7_pad(data).chunks_exact(16) {
        let mut block = Block::<Aes128>::default();
        block.copy_from_slice(chunk);
        cipher.encrypt_block(&mut block);
        out.extend_from_slice(&block);
    }
    out
}

#[cfg(test)]
pub fn aes_ecb_decrypt(key: &[u8; 16], data: &[u8]) -> Option<Vec<u8>> {
    if data.is_empty() || !data.len().is_multiple_of(16) {
        return None;
    }
    let cipher = cipher_for(key);
    let mut out = Vec::with_capacity(data.len());
    for chunk in data.chunks_exact(16) {
        let mut block = Block::<Aes128>::default();
        block.copy_from_slice(chunk);
        cipher.decrypt_block(&mut block);
        out.extend_from_slice(&block);
    }
    pkcs7_unpad(out)
}

fn rsa_encrypt(message: &[u8]) -> String {
    let modulus = BigUint::parse_bytes(RSA_MODULUS.as_bytes(), 16).expect("内置 RSA 模数有效");
    let exponent = BigUint::parse_bytes(RSA_EXPONENT.as_bytes(), 16).expect("内置 RSA 指数有效");
    let encrypted = BigUint::from_bytes_be(message).modpow(&exponent, &modulus);
    format!("{:0>256}", encrypted.to_str_radix(16))
}

fn random_secret() -> [u8; 16] {
    let mut secret = [0u8; 16];
    for byte in &mut secret {
        *byte = SECRET_ALPHABET[fastrand::usize(..SECRET_ALPHABET.len())];
    }
    secret
}

/// 生成 weapi 请求体；密钥随机，生产路径专用。
pub fn weapi(payload: &str) -> String {
    weapi_with_secret(payload, &random_secret())
}

pub fn weapi_with_secret(payload: &str, secret: &[u8; 16]) -> String {
    let inner = STANDARD.encode(aes_cbc_encrypt(PRESET_KEY, IV, payload.as_bytes()));
    let outer = aes_cbc_encrypt(secret, IV, inner.as_bytes());
    let params = urlencoding::encode(&STANDARD.encode(outer)).into_owned();
    let reversed: Vec<u8> = secret.iter().rev().copied().collect();
    format!("params={params}&encSecKey={}", rsa_encrypt(&reversed))
}

pub fn eapi_plain(path: &str, payload: &str) -> String {
    let digest = md5_hex(format!("nobody{path}use{payload}md5forencrypt").as_bytes());
    format!("{path}{EAPI_SEPARATOR}{payload}{EAPI_SEPARATOR}{digest}")
}

/// 生成 eapi 请求体（AES-128-ECB + PKCS7，大写 hex）。
pub fn eapi(path: &str, payload: &str) -> String {
    let encrypted = aes_ecb_encrypt(EAPI_KEY, eapi_plain(path, payload).as_bytes());
    format!("params={}", hex::encode_upper(encrypted))
}

pub fn cookie_pairs(cookie: &str) -> Vec<(String, String)> {
    cookie
        .split(';')
        .filter_map(|part| {
            let (key, value) = part.split_once('=')?;
            let key = key.trim();
            (!key.is_empty()).then(|| (key.to_owned(), value.trim().to_owned()))
        })
        .collect()
}

fn merged_pairs(base: &str, extra: &str) -> Vec<(String, String)> {
    let mut pairs = cookie_pairs(base);
    for (key, value) in cookie_pairs(extra) {
        match pairs.iter_mut().find(|(existing, _)| *existing == key) {
            Some(slot) => slot.1 = value,
            None => pairs.push((key, value)),
        }
    }
    pairs
}

fn join_pairs(mut pairs: Vec<(String, String)>) -> String {
    if !pairs.iter().any(|(key, _)| key == "os") {
        pairs.push(("os".to_owned(), "pc".to_owned()));
    }
    pairs
        .into_iter()
        .map(|(key, value)| format!("{key}={value}"))
        .collect::<Vec<_>>()
        .join("; ")
}

/// 去重、去空白并补齐桌面端 `os=pc`。
pub fn normalize_cookie(cookie: &str) -> String {
    join_pairs(merged_pairs("", cookie))
}

pub fn merge_cookie(base: &str, extra: &str) -> String {
    join_pairs(merged_pairs(base, extra))
}

pub fn cookie_value(cookie: &str, key: &str) -> Option<String> {
    cookie_pairs(cookie)
        .into_iter()
        .rev()
        .find(|(name, _)| name == key)
        .map(|(_, value)| value)
        .filter(|value| !value.is_empty())
}

pub fn csrf_token(cookie: &str) -> String {
    cookie_value(cookie, "__csrf")
        .or_else(|| cookie_value(cookie, "MUSIC_U").map(|value| md5_hex(value.as_bytes())))
        .unwrap_or_default()
}

pub fn parse_set_cookie(header: &str) -> Option<(String, String)> {
    let (key, value) = header.split(';').next()?.split_once('=')?;
    let key = key.trim();
    let value = value.trim();
    (!key.is_empty() && !value.is_empty()).then(|| (key.to_owned(), value.to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECRET: &[u8; 16] = b"Ab3dEf6hIj9lMn2p";

    fn decode_params(body: &str) -> Vec<u8> {
        let params = body
            .split('&')
            .find_map(|pair| pair.strip_prefix("params="))
            .expect("params 字段存在");
        STANDARD
            .decode(
                urlencoding::decode(params)
                    .expect("url 解码")
                    .as_bytes(),
            )
            .expect("base64 解码")
    }

    #[test]
    fn weapi_double_cbc_roundtrips_and_sec_key_is_padded_hex() {
        let payload = r#"{"s":"晴天","type":1}"#;
        let body = weapi_with_secret(payload, SECRET);

        let outer = decode_params(&body);
        let inner_b64 = aes_cbc_decrypt(SECRET, IV, &outer).expect("外层解密");
        let inner = STANDARD.decode(&inner_b64).expect("内层 base64 解码");
        let plain = aes_cbc_decrypt(PRESET_KEY, IV, &inner).expect("内层解密");
        assert_eq!(String::from_utf8(plain).unwrap(), payload);

        let sec_key = body
            .split('&')
            .find_map(|pair| pair.strip_prefix("encSecKey="))
            .expect("encSecKey 字段存在");
        assert_eq!(sec_key.len(), 256);
        assert!(sec_key.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
        assert_ne!(weapi(payload), body);
    }

    #[test]
    fn eapi_embeds_digest_and_roundtrips_through_ecb() {
        let path = "/api/song/lyric/v1";
        let payload = r#"{"id":"186016","lv":0}"#;
        let body = eapi(path, payload);
        let params = body.strip_prefix("params=").expect("params 前缀");
        assert!(
            params
                .bytes()
                .all(|b| b.is_ascii_digit() || b.is_ascii_uppercase()),
            "eapi params 必须为大写 hex"
        );
        assert!(params.bytes().any(|b| b.is_ascii_uppercase()), "含字母 hex");
        let encrypted = hex::decode(params).expect("hex 解码");

        let plain = aes_ecb_decrypt(EAPI_KEY, &encrypted).expect("ecb 解密");
        let plain = String::from_utf8(plain).expect("utf8");
        assert_eq!(plain, eapi_plain(path, payload));
        assert_eq!(
            plain,
            format!(
                "{path}-36cd479b6b5-{payload}-36cd479b6b5-{}",
                md5_hex(format!("nobody{path}use{payload}md5forencrypt").as_bytes())
            )
        );
        assert_ne!(eapi(path, payload), eapi(path, r#"{"id":"186017","lv":0}"#));
    }

    #[test]
    fn cookies_are_trimmed_deduped_and_filled() {
        assert_eq!(normalize_cookie(" a=1 ; b = 2 ;a=3; "), "a=3; b=2; os=pc");
        assert_eq!(normalize_cookie("os=android; MUSIC_U=x"), "os=android; MUSIC_U=x");
        assert_eq!(merge_cookie("a=1; os=pc", "a=2; __csrf=tok"), "a=2; os=pc; __csrf=tok");
        assert_eq!(cookie_value("a=1; a=2", "a").as_deref(), Some("2"));
        assert_eq!(cookie_value("a=; b=1", "a"), None);
        assert_eq!(csrf_token("MUSIC_U=123; __csrf=abc"), "abc");
        assert_eq!(
            csrf_token("MUSIC_U=123"),
            md5_hex(b"123"),
            "无 __csrf 时由 MUSIC_U 派生"
        );
        assert_eq!(
            parse_set_cookie("MUSIC_U=abcdef; Path=/; HttpOnly"),
            Some(("MUSIC_U".into(), "abcdef".into()))
        );
        assert_eq!(parse_set_cookie("MUSIC_U=; Max-Age=0"), None);
        assert_eq!(parse_set_cookie(""), None);
    }
}
