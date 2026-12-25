import type { AudioQuality, Platform, Track } from '../types/music';

export const platformName = (p: Platform) => (p === 'netease' ? '网易云' : 'QQ音乐');

export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function formatCount(n: number): string {
  if (n >= 100_000_000) return `${(n / 100_000_000).toFixed(1)}亿`;
  if (n >= 10_000) return `${(n / 10_000).toFixed(1)}万`;
  return String(n);
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatDateLabel(d = new Date()): string {
  return `${d.getMonth() + 1}月${d.getDate()}日 · ${WEEK[d.getDay()]}`;
}

export function greetingFor(d = new Date()): string {
  const h = d.getHours();
  if (h < 12) return '早上好';
  if (h < 18) return '下午好';
  return '晚上好';
}

export const artistNames = (track: Track) => track.artists.map((a) => a.name).join(' / ') || '未知艺人';

export const QUALITY_LABEL: Record<AudioQuality, string> = {
  standard: '标准',
  high: '高品',
  lossless: '无损',
  hiRes: 'Hi-Res',
};

export const QUALITY_ORDER: AudioQuality[] = ['standard', 'high', 'lossless', 'hiRes'];

/** 前三首的艺人简列 + 曲目总数 */
export function heroArtists(tracks: Track[]): string {
  const names: string[] = [];
  for (const t of tracks) {
    for (const a of t.artists) {
      if (!names.includes(a.name)) names.push(a.name);
      if (names.length >= 3) break;
    }
    if (names.length >= 3) break;
  }
  const head = names.join('、');
  if (!head) return tracks.length ? `${tracks.length} 首` : '';
  return tracks.length > 3 ? `${head} 等 ${tracks.length} 首` : head;
}

export function mixLists<T>(lists: T[][]): T[] {
  const out: T[] = [];
  const max = Math.max(0, ...lists.map((l) => l.length));
  for (let i = 0; i < max; i++) {
    for (const list of lists) {
      const item = list[i];
      if (item !== undefined) out.push(item);
    }
  }
  return out;
}
