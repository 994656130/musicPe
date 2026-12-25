use crate::{LyricDocument, LyricLine, LyricWord};

fn timestamp(tag: &str) -> Option<u64> {
    let (minutes, seconds) = tag.split_once(':')?;
    let (seconds, fraction) = seconds.split_once(['.', ':']).unwrap_or((seconds, ""));
    let seconds = seconds.parse::<u64>().ok()?;
    if seconds >= 60 || !fraction.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let ms = fraction
        .bytes()
        .chain([b'0'; 3])
        .take(3)
        .fold(0, |n, b| n * 10 + u64::from(b - b'0'));
    minutes
        .parse::<u64>()
        .ok()?
        .checked_mul(60_000)?
        .checked_add(seconds * 1000 + ms)
}

pub fn parse_lrc(input: &str) -> LyricDocument {
    let input = input.trim_start_matches('\u{feff}');
    let offset = input
        .lines()
        .find_map(|line| {
            line.trim()
                .strip_prefix("[offset:")?
                .strip_suffix(']')?
                .trim()
                .parse::<i64>()
                .ok()
        })
        .unwrap_or(0);
    let mut lines = Vec::new();
    for raw in input.lines() {
        let mut text = raw.trim();
        let mut starts = Vec::new();
        while let Some((tag, rest)) = text.strip_prefix('[').and_then(|s| s.split_once(']')) {
            let Some(start) = timestamp(tag) else { break };
            starts.push(start.saturating_add_signed(offset));
            text = rest.trim_start();
        }
        if !text.is_empty() {
            lines.extend(starts.into_iter().map(|start_ms| LyricLine {
                start_ms,
                duration_ms: 0,
                text: text.to_owned(),
                translation: None,
                words: vec![],
            }));
        }
    }
    lines.sort_by_key(|line| line.start_ms);
    for i in 1..lines.len() {
        lines[i - 1].duration_ms = lines[i].start_ms - lines[i - 1].start_ms;
    }
    LyricDocument {
        lines,
        ..Default::default()
    }
}

pub fn parse_yrc(input: &str) -> LyricDocument {
    parse_timed(input, true)
}

pub fn parse_qrc(input: &str) -> LyricDocument {
    parse_timed(input, false)
}

fn timing(tag: &str) -> Option<(u64, u64)> {
    let (start, duration) = tag.split_once(',')?;
    Some((start.parse().ok()?, duration.parse().ok()?))
}

fn parse_timed(input: &str, prefix_timing: bool) -> LyricDocument {
    let mut lines: Vec<_> = input
        .trim_start_matches('\u{feff}')
        .lines()
        .filter_map(|line| {
            let (header, body) = line.trim().strip_prefix('[')?.split_once(']')?;
            let (start_ms, duration_ms) = timing(header)?;
            let mut tags = body
                .match_indices('(')
                .filter_map(|(left, _)| {
                    let (tag, _) = body[left + 1..].split_once(')')?;
                    let right = left + tag.len() + 2;
                    let pair = if prefix_timing {
                        tag.strip_suffix(",0")?
                    } else {
                        tag
                    };
                    let (start, duration) = timing(pair)?;
                    Some((left, right, start, duration))
                })
                .peekable();

            // YRC 的时间在字前，QRC 的时间在字后。时间均为整首歌的绝对毫秒数。
            let mut previous = 0;
            let mut words = Vec::new();
            while let Some((left, right, start_ms, duration_ms)) = tags.next() {
                let text = if prefix_timing {
                    &body[right..tags.peek().map_or(body.len(), |tag| tag.0)]
                } else {
                    &body[previous..left]
                };
                previous = right;
                if !text.is_empty() {
                    words.push(LyricWord {
                        start_ms,
                        duration_ms,
                        text: text.to_owned(),
                    });
                }
            }
            let text: String = words.iter().map(|word| word.text.as_str()).collect();
            (!text.is_empty()).then_some(LyricLine {
                start_ms,
                duration_ms,
                text,
                words,
                translation: None,
            })
        })
        .collect();
    lines.sort_by_key(|line| line.start_ms);
    LyricDocument {
        has_word_timing: !lines.is_empty(),
        lines,
        has_translation: false,
    }
}

/// 每句译文只归最近的原句；时间偏差超过半秒时留空。
pub fn merge_translation(original: &mut LyricDocument, translation: &LyricDocument) {
    let mut distances = vec![u64::MAX; original.lines.len()];
    for translated in &translation.lines {
        let pos = original
            .lines
            .partition_point(|line| line.start_ms < translated.start_ms);
        let nearest = (pos.saturating_sub(1)..=pos)
            .filter_map(|i| {
                let distance = original
                    .lines
                    .get(i)?
                    .start_ms
                    .abs_diff(translated.start_ms);
                Some((distance, i))
            })
            .min();
        if let Some((distance, i)) = nearest
            && distance <= 500
            && distance < distances[i]
        {
            distances[i] = distance;
            original.lines[i].translation = Some(translated.text.clone());
        }
    }
    original.has_translation = original.lines.iter().any(|line| line.translation.is_some());
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lrc_sorts_multiple_tags_scales_fractions_and_applies_offset() {
        let doc = parse_lrc(
            "\u{feff}[ar:作者]\r\n[01:02.345][00:02.4] 同句\n[00:00.05]开头\n[00:03]中间\n[offset:-100]",
        );
        assert_eq!(
            doc.lines.iter().map(|l| l.start_ms).collect::<Vec<_>>(),
            [0, 2300, 2900, 62245]
        );
        assert_eq!(doc.lines[1].duration_ms, 600);
        assert_eq!(doc.lines[3].text, "同句");
        assert!(!doc.has_word_timing && !doc.has_translation);
    }

    #[test]
    fn yrc_and_qrc_keep_absolute_times_and_spaces() {
        let yrc = parse_yrc("[3000,900](3000,200,0)甲 (3200,700,0)乙");
        let qrc = parse_qrc("[3000,900]甲 (3000,200)乙(3200,700)");
        assert_eq!(yrc, qrc);
        assert!(yrc.has_word_timing);
        let line = &yrc.lines[0];
        assert_eq!(
            (line.start_ms, line.duration_ms, line.text.as_str()),
            (3000, 900, "甲 乙")
        );
        assert_eq!(
            line.words[1],
            LyricWord {
                start_ms: 3200,
                duration_ms: 700,
                text: "乙".into()
            }
        );
    }

    #[test]
    fn translation_chooses_closest_without_reuse_or_index_shift() {
        let mut doc =
            parse_yrc("[1000,300](1000,300,0)A\n[1400,500](1400,500,0)B\n[4200,400](4200,400,0)C");
        merge_translation(
            &mut doc,
            &parse_lrc("[00:01.30]近似\n[00:01.40]准确\n[00:03]错位\n[00:04.26]末句"),
        );
        assert!(doc.has_translation);
        assert_eq!(doc.lines[0].translation, None);
        assert_eq!(doc.lines[1].translation.as_deref(), Some("准确"));
        assert_eq!(doc.lines[2].translation.as_deref(), Some("末句"));
        assert_eq!(doc.lines[2].words[0].text, "C");
    }

    #[test]
    fn malformed_metadata_and_empty_inputs_do_not_create_lines() {
        assert_eq!(
            parse_lrc("[ar:甲]\n[00:61]丢弃\n[00:01.5]\n[18446744073709551615:11]溢出"),
            LyricDocument::default()
        );
        assert_eq!(parse_yrc("[10,20](坏数据)"), LyricDocument::default());
        assert_eq!(parse_qrc(""), LyricDocument::default());
    }
}
