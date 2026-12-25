use std::collections::HashSet;

use provider_core::{FallbackMatch, Track};
use unicode_normalization::UnicodeNormalization;

fn fold(s: &str) -> String {
    s.nfkc().flat_map(char::to_lowercase).collect()
}

fn compact(s: &str) -> String {
    s.chars().filter(|c| c.is_alphanumeric()).collect()
}

fn base_title(s: &str) -> String {
    let mut title = String::new();
    let mut rest = s;
    while let Some(pos) = rest.find(['(', '[', '【', '「']) {
        let end = match rest[pos..].chars().next() {
            Some('(') => ')',
            Some('[') => ']',
            Some('【') => '】',
            _ => '」',
        };
        let Some((_, tail)) = rest[pos..].split_once(end) else {
            break;
        };
        title.push_str(&rest[..pos]);
        rest = tail;
    }
    title.push_str(rest);
    if title.trim().is_empty() {
        compact(s)
    } else {
        compact(&title)
    }
}

fn alternate_version(title: &str) -> bool {
    ["现场", "伴奏", "翻唱"]
        .iter()
        .any(|word| title.contains(word))
        || title.split(|c: char| !c.is_ascii_alphabetic()).any(|word| {
            matches!(
                word,
                "live" | "instrumental" | "dj" | "remix" | "cover" | "karaoke"
            )
        })
}

fn artists(track: &Track) -> HashSet<String> {
    track
        .artists
        .iter()
        .map(|a| compact(&fold(&a.name)))
        .filter(|s| !s.is_empty())
        .collect()
}

pub fn score_candidate(origin: &Track, candidate: &Track) -> f32 {
    let original = fold(&origin.title);
    let proposed = fold(&candidate.title);
    let name = base_title(&original);
    if name.is_empty() {
        return 0.0;
    }
    let title_score = strsim::normalized_levenshtein(&name, &base_title(&proposed)) as f32;
    let a = artists(origin);
    let b = artists(candidate);
    let artist_score = 2.0 * a.intersection(&b).count() as f32 / (a.len() + b.len()).max(1) as f32;
    let diff = origin.duration_ms.abs_diff(candidate.duration_ms);
    let duration_score = match diff {
        0..=3000 => 1.0,
        3001..=8000 => 0.6,
        8001..=12000 => 0.2,
        _ => 0.0,
    };
    let mut score = 0.55 * title_score + 0.30 * artist_score + 0.15 * duration_score;
    if diff > 12_000 {
        score *= 0.25;
    }
    if !alternate_version(&original) && alternate_version(&proposed) {
        score *= 0.25;
    }
    score
}

pub fn rank_candidates(origin: &Track, candidates: &[Track]) -> Vec<FallbackMatch> {
    let mut matches: Vec<_> = candidates
        .iter()
        .filter(|track| track.playable && track.platform != origin.platform)
        .map(|track| FallbackMatch {
            source_platform: origin.platform,
            source_track_id: origin.id.clone(),
            target_track: track.clone(),
            score: score_candidate(origin, track),
            manual: false,
        })
        .collect();
    matches.sort_by(|a, b| b.score.total_cmp(&a.score));
    matches
}

pub fn pick_best_fallback(origin: &Track, candidates: &[Track]) -> Option<FallbackMatch> {
    rank_candidates(origin, candidates)
        .into_iter()
        .next()
        .filter(|m| m.score >= 0.82)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_track;
    use provider_core::{
        Artist,
        Platform::{Netease, QqMusic},
    };

    #[test]
    fn names_ignore_width_case_spacing_and_annotations() {
        let mut origin = test_track(Netease, "a");
        origin.title = "Ｔｈｅ　Ｅｃｈｏ（电影主题曲）".into();
        origin.artists[0].name = "Ａ 组".into();
        let mut candidate = test_track(QqMusic, "b");
        candidate.title = "the  Echo [2024]【单曲】".into();
        candidate.artists[0].name = "a组".into();
        assert_eq!(score_candidate(&origin, &candidate), 1.0);
        candidate.artists.push(Artist {
            id: "2".into(),
            name: "乙".into(),
        });
        assert!(score_candidate(&origin, &candidate) > 0.85);
        candidate.artists.remove(0);
        assert!(pick_best_fallback(&origin, &[candidate]).is_none());
    }

    #[test]
    fn duration_bands_include_endpoints() {
        let origin = test_track(Netease, "a");
        let score = |diff| {
            let mut candidate = test_track(QqMusic, "b");
            candidate.duration_ms -= diff;
            score_candidate(&origin, &candidate)
        };
        assert_eq!(score(3000), 1.0);
        assert!(score(3000) > score(3001));
        assert_eq!(score(3001), score(8000));
        assert!(score(8000) > score(8001));
        assert!(score(12000) > 0.8);
        assert!(score(12001) < 0.3);
    }

    #[test]
    fn unwanted_versions_are_penalized_but_exact_versions_are_kept() {
        let origin = test_track(Netease, "a");
        for version in [
            "LiVe",
            "现场",
            "伴奏",
            "Instrumental",
            "ＤＪ",
            "Remix",
            "翻唱",
            "cover",
            "karaoke",
        ] {
            let mut candidate = test_track(QqMusic, "b");
            candidate.title = format!("回声（{version}版）");
            assert!(score_candidate(&origin, &candidate) < 0.3, "{version}");
            let mut matching = origin.clone();
            matching.title.clone_from(&candidate.title);
            assert_eq!(score_candidate(&matching, &candidate), 1.0);
        }
        assert!(!alternate_version("alive discover"));
    }

    #[test]
    fn rank_only_playable_cross_source_tracks_and_reject_low_scores() {
        let origin = test_track(Netease, "a");
        let best = test_track(QqMusic, "b");
        let mut wrong = test_track(QqMusic, "c");
        wrong.title = "另一首".into();
        let mut grey = test_track(QqMusic, "d");
        grey.playable = false;
        let tracks = [wrong, grey, origin.clone(), best.clone()];
        assert!(pick_best_fallback(&origin, &tracks[..3]).is_none());
        let ranked = rank_candidates(&origin, &tracks);
        assert_eq!(ranked.len(), 2);
        assert_eq!(ranked[0].target_track, best);
        assert_eq!(
            pick_best_fallback(&origin, &tracks),
            Some(ranked[0].clone())
        );
    }
}
