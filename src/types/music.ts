export type Platform = 'netease' | 'qqmusic';
export type AudioQuality = 'standard' | 'high' | 'lossless' | 'hiRes';
export type ProviderError =
  | 'network' | 'notLoggedIn' | 'unavailable' | 'rateLimited'
  | 'parse' | 'invalidCookie' | 'notImplemented';

export interface Artist {
  id: string;
  name: string;
}

export interface Album {
  id: string;
  name: string;
  coverUrl: string | null;
}

export interface Track {
  id: string;
  platform: Platform;
  rawId: string;
  title: string;
  artists: Artist[];
  album: Album | null;
  durationMs: number;
  coverUrl: string | null;
  playable: boolean;
  vipRequired: boolean;
}

export interface Playlist {
  id: string;
  platform: Platform;
  rawId: string;
  name: string;
  coverUrl: string | null;
  trackCount: number;
  playCount: number;
  creator: string;
  description: string | null;
}

export interface HomeFeed {
  platform: Platform;
  dailyTracks: Track[];
  everyoneListening: Track[];
  recommendedPlaylists: Playlist[];
  charts: Playlist[];
}

export interface SearchResult {
  tracks: Track[];
  playlists: Playlist[];
  hasMore: boolean;
}

export interface LyricWord {
  startMs: number;
  durationMs: number;
  text: string;
}

export interface LyricLine {
  startMs: number;
  durationMs: number;
  text: string;
  translation: string | null;
  words: LyricWord[];
}

export interface LyricDocument {
  lines: LyricLine[];
  hasWordTiming: boolean;
  hasTranslation: boolean;
}

export interface StreamInfo {
  url: string;
  headers: Record<string, string>;
  quality: AudioQuality;
  format: string;
  bitrateKbps: number;
  expiresAtMs: number | null;
}

export interface AuthAccount {
  platform: Platform;
  uid: string;
  nickname: string;
  avatarUrl: string | null;
  vipLabel: string | null;
  isLoggedIn: boolean;
}

export interface QrLoginSession {
  platform: Platform;
  key: string;
  qrImageDataUrl: string;
  qrUrl: string;
}

export type QrLoginStatus =
  | { status: 'waiting' }
  | { status: 'scanned'; data: { nickname: string | null } }
  | { status: 'confirmed'; data: AuthAccount }
  | { status: 'expired' };

export interface FallbackMatch {
  sourcePlatform: Platform;
  sourceTrackId: string;
  targetTrack: Track;
  score: number;
  manual: boolean;
}

export type RepeatMode = 'list' | 'single' | 'off';

export interface QueueState {
  items: Track[];
  currentIndex: number | null;
  repeatMode: RepeatMode;
  shuffle: boolean;
}

export interface Settings {
  preferredQuality: AudioQuality;
  cacheLimitMb: number;
  volume: number;
  reducedMotion: boolean;
  minimizeToTray: boolean;
}

export interface CacheStats {
  entryCount: number;
  sizeBytes: number;
  cacheLimitMb: number;
}

export interface SavedAccount {
  account: AuthAccount;
  cookie: string;
}

export interface RecentTrack {
  track: Track;
  playedAt: number;
}

export interface Backup {
  settings: Settings;
  queue: QueueState;
  recentTracks: RecentTrack[];
  fallbackMappings: FallbackMatch[];
  accounts?: SavedAccount[];
}

export interface PlaybackPayload {
  proxyUrl: string;
  resolvedTrack: Track;
  fallbackMatch: FallbackMatch | null;
  quality: AudioQuality;
  format: string;
  bitrateKbps: number;
}
