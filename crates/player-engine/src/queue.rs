use provider_core::Track;
use serde::{Deserialize, Serialize};

use crate::{EngineError, Result};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum RepeatMode {
    #[default]
    List,
    Single,
    Off,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct QueueState {
    pub items: Vec<Track>,
    pub current_index: Option<usize>,
    pub repeat_mode: RepeatMode,
    pub shuffle: bool,
}

impl QueueState {
    pub(crate) fn validate(&self) -> Result<()> {
        if self.current_index.is_some_and(|i| i >= self.items.len()) {
            return Err(EngineError::InvalidIndex);
        }
        Ok(())
    }
}

#[derive(Clone, Default)]
pub struct QueueManager {
    state: QueueState,
    // 随机播放只改播放顺序，不打乱用户排好的列表。
    order: Vec<usize>,
}

impl QueueManager {
    pub fn new(state: QueueState) -> Result<Self> {
        state.validate()?;
        let mut manager = Self {
            state,
            order: Vec::new(),
        };
        manager.reset_order();
        Ok(manager)
    }

    pub fn state(&self) -> &QueueState {
        &self.state
    }

    pub fn current(&self) -> Option<&Track> {
        self.state.current_index.map(|i| &self.state.items[i])
    }

    fn reset_order(&mut self) {
        self.order = (0..self.state.items.len()).collect();
        if self.state.shuffle {
            if let Some(current) = self.state.current_index {
                self.order.swap(0, current);
                fastrand::shuffle(&mut self.order[1..]);
            } else {
                fastrand::shuffle(&mut self.order);
            }
        }
    }

    fn position(&self) -> Option<usize> {
        let current = self.state.current_index?;
        self.order.iter().position(|&i| i == current)
    }

    pub fn set_queue(&mut self, items: Vec<Track>, current_index: Option<usize>) -> Result<()> {
        let state = QueueState {
            current_index: current_index.or_else(|| (!items.is_empty()).then_some(0)),
            items,
            repeat_mode: self.state.repeat_mode,
            shuffle: self.state.shuffle,
        };
        *self = Self::new(state)?;
        Ok(())
    }

    pub fn append(&mut self, track: Track) {
        let index = self.state.items.len();
        self.state.items.push(track);
        self.order.push(index);
        if index == 0 {
            self.state.current_index = Some(0);
        }
    }

    pub fn insert_next(&mut self, track: Track) {
        let index = self.state.current_index.map_or(0, |i| i + 1);
        let pos = self.position().map_or(0, |p| p + 1);
        for i in &mut self.order {
            if *i >= index {
                *i += 1;
            }
        }
        self.state.items.insert(index, track);
        self.order.insert(pos, index);
        self.state.current_index.get_or_insert(0);
    }

    pub fn remove(&mut self, index: usize) -> Result<()> {
        let position = self
            .order
            .iter()
            .position(|&i| i == index)
            .ok_or(EngineError::InvalidIndex)?;
        self.state.items.remove(index);
        self.order.remove(position);
        for i in &mut self.order {
            if *i > index {
                *i -= 1;
            }
        }
        self.state.current_index = match self.state.current_index {
            Some(current) if current == index => {
                self.order.get(position).or(self.order.last()).copied()
            }
            Some(current) if current > index => Some(current - 1),
            current => current,
        };
        Ok(())
    }

    pub fn reorder(&mut self, from: usize, to: usize) -> Result<()> {
        self.check_index(from)?;
        self.check_index(to)?;
        let track = self.state.items.remove(from);
        self.state.items.insert(to, track);
        let moved = |index: usize| {
            if index == from {
                to
            } else if from < index && index <= to {
                index - 1
            } else if to <= index && index < from {
                index + 1
            } else {
                index
            }
        };
        self.state.current_index = self.state.current_index.map(moved);
        if self.state.shuffle {
            for i in &mut self.order {
                *i = moved(*i);
            }
        }
        Ok(())
    }

    fn check_index(&self, index: usize) -> Result<()> {
        if index >= self.state.items.len() {
            return Err(EngineError::InvalidIndex);
        }
        Ok(())
    }

    pub fn set_current(&mut self, index: usize) -> Result<()> {
        self.check_index(index)?;
        self.state.current_index = Some(index);
        Ok(())
    }

    pub fn next(&mut self, auto_advance: bool) -> Option<&Track> {
        if auto_advance
            && self.state.repeat_mode == RepeatMode::Single
            && self.state.current_index.is_some()
        {
            return self.current();
        }
        let next = self.position().map_or(0, |p| p + 1);
        self.state.current_index = match self.order.get(next) {
            Some(&i) => Some(i),
            None if self.state.repeat_mode == RepeatMode::Off => None,
            None => self.order.first().copied(),
        };
        self.current()
    }

    pub fn prev(&mut self) -> Option<&Track> {
        self.state.current_index = match self.position() {
            Some(0) if self.state.repeat_mode == RepeatMode::Off => self.order.first().copied(),
            Some(0) | None => self.order.last().copied(),
            Some(p) => Some(self.order[p - 1]),
        };
        self.current()
    }

    pub fn toggle_shuffle(&mut self) {
        self.state.shuffle = !self.state.shuffle;
        self.reset_order();
    }

    pub fn cycle_repeat(&mut self) {
        self.state.repeat_mode = match self.state.repeat_mode {
            RepeatMode::List => RepeatMode::Single,
            RepeatMode::Single => RepeatMode::Off,
            RepeatMode::Off => RepeatMode::List,
        };
    }

    /// 网易云/QQ音乐式三态聚合切换：列表循环 → 单曲循环 → 随机播放 → 列表循环
    pub fn cycle_playback_mode(&mut self) {
        let (next_repeat, next_shuffle) = if self.state.shuffle {
            (RepeatMode::List, false)
        } else if self.state.repeat_mode == RepeatMode::Single {
            (RepeatMode::List, true)
        } else {
            (RepeatMode::Single, false)
        };
        let shuffle_changed = self.state.shuffle != next_shuffle;
        self.state.repeat_mode = next_repeat;
        self.state.shuffle = next_shuffle;
        if shuffle_changed {
            self.reset_order();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::test_track;
    use provider_core::Platform::{Netease, QqMusic};

    fn tracks() -> Vec<Track> {
        vec![
            test_track(Netease, "a"),
            test_track(QqMusic, "b"),
            test_track(Netease, "c"),
        ]
    }

    #[test]
    fn empty_and_invalid_indices_do_not_mutate_queue() {
        let mut q = QueueManager::default();
        assert_eq!(q.next(true), None);
        assert_eq!(q.prev(), None);
        assert!(q.set_queue(vec![], Some(0)).is_err());
        q.set_queue(tracks(), None).unwrap();
        let before = q.state().clone();
        assert!(q.set_queue(tracks(), Some(3)).is_err());
        assert!(q.set_current(3).is_err());
        assert!(q.remove(3).is_err());
        assert!(q.reorder(0, 4).is_err());
        assert!(q.reorder(5, 0).is_err());
        assert_eq!(q.state(), &before);
    }

    #[test]
    fn append_insert_next_and_remove_preserve_current() {
        let mut q = QueueManager::default();
        let [a, b, c] = [
            test_track(Netease, "a"),
            test_track(QqMusic, "b"),
            test_track(Netease, "c"),
        ];
        q.append(a.clone());
        q.append(c.clone());
        q.insert_next(b.clone());
        assert_eq!(q.state().items, tracks());
        assert_eq!(q.current(), Some(&a));
        assert_eq!(q.next(false), Some(&b));
        q.remove(0).unwrap();
        assert_eq!(q.current(), Some(&b));
        q.remove(0).unwrap();
        assert_eq!(q.current(), Some(&c));
        q.append(a);
        q.set_current(1).unwrap();
        q.remove(1).unwrap();
        assert_eq!(q.current(), Some(&c));
        q.remove(0).unwrap();
        assert_eq!(q.current(), None);
        q.insert_next(b.clone());
        assert_eq!(q.current(), Some(&b));
        q.set_queue(vec![], None).unwrap();
        assert_eq!(q.state(), &QueueState::default());
    }

    #[test]
    fn moving_past_current_or_moving_current_preserves_exact_occurrence() {
        let mut q = QueueManager::default();
        q.set_queue(tracks(), Some(1)).unwrap();
        q.append(q.current().unwrap().clone());
        q.reorder(0, 2).unwrap();
        assert_eq!(q.state().current_index, Some(0));
        q.reorder(3, 0).unwrap();
        assert_eq!(q.state().current_index, Some(1));
        q.reorder(1, 3).unwrap();
        assert_eq!(q.state().current_index, Some(3));
        assert_eq!(q.prev().unwrap().raw_id, "a");
    }

    #[test]
    fn list_wraps_single_only_repeats_on_end_and_off_stops() {
        let mut q = QueueManager::default();
        q.set_queue(tracks(), Some(0)).unwrap();
        assert_eq!(q.prev().unwrap().raw_id, "c");
        assert_eq!(q.next(true).unwrap().raw_id, "a");
        q.cycle_repeat();
        assert_eq!(q.next(true).unwrap().raw_id, "a");
        assert_eq!(q.next(false).unwrap().raw_id, "b");
        q.cycle_repeat();
        assert_eq!(q.next(true).unwrap().raw_id, "c");
        assert_eq!(q.next(true), None);
        assert_eq!(q.state().current_index, None);
        assert_eq!(q.prev().unwrap().raw_id, "c");
        q.set_current(0).unwrap();
        assert_eq!(q.prev().unwrap().raw_id, "a");
        q.cycle_repeat();
        assert_eq!(q.state().repeat_mode, RepeatMode::List);
    }

    #[test]
    fn shuffle_visits_each_once_prev_retraces_and_next_has_priority() {
        let mut q = QueueManager::default();
        q.set_queue(tracks(), Some(1)).unwrap();
        q.toggle_shuffle();
        assert_eq!(q.state().items, tracks());
        assert_eq!(q.current().unwrap().raw_id, "b");
        let second = q.next(true).unwrap().clone();
        let third = q.next(true).unwrap().clone();
        assert_ne!(second, third);
        assert_ne!(second.raw_id, "b");
        assert_ne!(third.raw_id, "b");
        assert_eq!(q.prev(), Some(&second));
        q.insert_next(test_track(QqMusic, "d"));
        assert_eq!(q.next(false).unwrap().raw_id, "d");
        assert_eq!(q.next(true), Some(&third));
        q.reorder(0, 3).unwrap();
        assert_eq!(q.current(), Some(&third));
        q.toggle_shuffle();
        assert!(!q.state().shuffle);
        assert_eq!(q.current(), Some(&third));
    }

    #[test]
    fn removing_current_follows_playback_order_after_dragging_in_shuffle() {
        let mut q = QueueManager::default();
        q.set_queue(tracks(), Some(0)).unwrap();
        q.toggle_shuffle();
        q.insert_next(test_track(QqMusic, "d"));
        q.reorder(1, 3).unwrap();
        q.remove(0).unwrap();
        assert_eq!(q.current().unwrap().raw_id, "d");
        assert_eq!(q.state().current_index, Some(2));
    }

    #[test]
    fn cycle_playback_mode_rotates_list_single_shuffle() {
        let mut q = QueueManager::default();
        q.set_queue(tracks(), Some(0)).unwrap();
        assert_eq!(q.state().repeat_mode, RepeatMode::List);
        assert!(!q.state().shuffle);

        q.cycle_playback_mode();
        assert_eq!(q.state().repeat_mode, RepeatMode::Single);
        assert!(!q.state().shuffle);

        q.cycle_playback_mode();
        assert_eq!(q.state().repeat_mode, RepeatMode::List);
        assert!(q.state().shuffle);

        q.cycle_playback_mode();
        assert_eq!(q.state().repeat_mode, RepeatMode::List);
        assert!(!q.state().shuffle);
    }
}
