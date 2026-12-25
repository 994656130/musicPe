import { invoke, isTauri } from '@tauri-apps/api/core';
import type {
  AudioQuality, AuthAccount, CacheStats, FallbackMatch, HomeFeed, LyricDocument,
  Platform, PlaybackPayload, Playlist, QrLoginSession, QrLoginStatus, QueueState,
  SearchResult, Settings, Track,
} from '../types/music';

export const getAccounts = () => invoke<AuthAccount[]>('get_accounts');
export const startQrLogin = (platform: Platform) =>
  invoke<QrLoginSession>('start_qr_login', { platform });
export const pollQrLogin = (platform: Platform, key: string) =>
  invoke<QrLoginStatus>('poll_qr_login', { platform, key });
export const loginWithCookie = (platform: Platform, cookie: string) =>
  invoke<AuthAccount>('login_with_cookie', { platform, cookie });
export const logoutAccount = (platform: Platform) => invoke<void>('logout_account', { platform });

export const getHomeFeed = (platform: Platform) => invoke<HomeFeed>('get_home_feed', { platform });
export const getUserPlaylists = (platform: Platform) =>
  invoke<Playlist[]>('get_user_playlists', { platform });
export const getPlaylistDetail = (platform: Platform, rawId: string) =>
  invoke<[Playlist, Track[]]>('get_playlist_detail', { platform, rawId });
export const searchMusic = (platform: Platform, keyword: string, limit = 30, offset = 0) =>
  invoke<SearchResult>('search_music', { platform, keyword, limit, offset });
export const getLyrics = (platform: Platform, rawId: string) =>
  invoke<LyricDocument>('get_lyrics', { platform, rawId });

export const prepareTrackPlayback = (track: Track, quality: AudioQuality) =>
  invoke<PlaybackPayload>('prepare_track_playback', { track, quality });
export const searchFallbackCandidates = (track: Track) =>
  invoke<FallbackMatch[]>('search_fallback_candidates', { track });
export const setManualFallback = (sourceTrack: Track, targetTrack: Track) =>
  invoke<FallbackMatch>('set_manual_fallback', { sourceTrack, targetTrack });
export const clearFallback = (sourceTrackId: string) => invoke<void>('clear_fallback', { sourceTrackId });

export const getQueue = () => invoke<QueueState>('get_queue');
export const setQueue = (items: Track[], currentIndex: number | null = null) =>
  invoke<QueueState>('set_queue', { items, currentIndex });
export const enqueueNext = (track: Track) => invoke<QueueState>('enqueue_next', { track });
export const appendQueue = (track: Track) => invoke<QueueState>('append_queue', { track });
export const removeFromQueue = (index: number) => invoke<QueueState>('remove_from_queue', { index });
export const reorderQueue = (from: number, to: number) => invoke<QueueState>('reorder_queue', { from, to });
export const setQueueIndex = (index: number) => invoke<QueueState>('set_queue_index', { index });
export const queueNext = (autoAdvance = false) => invoke<QueueState>('queue_next', { autoAdvance });
export const queuePrev = () => invoke<QueueState>('queue_prev');
export const toggleShuffle = () => invoke<QueueState>('toggle_shuffle');
export const cycleRepeat = () => invoke<QueueState>('cycle_repeat');
export const cyclePlaybackMode = () => invoke<QueueState>('cycle_playback_mode');
export const getRecentTracks = () => invoke<Track[]>('get_recent_tracks');

export const getSettings = () => invoke<Settings>('get_settings');
export const updateSettings = (settings: Settings) => invoke<Settings>('update_settings', { settings });
export const getCacheStats = () => invoke<CacheStats>('get_cache_stats');
export const clearCache = () => invoke<void>('clear_cache');
export const exportBackup = (includeCookies = false) => invoke<string>('export_backup', { includeCookies });
export const importBackup = (json: string, includeCookies = false) =>
  invoke<void>('import_backup', { json, includeCookies });

export interface MediaMetadataInput {
  title: string | null;
  artist: string | null;
  album: string | null;
  coverUrl: string | null;
  durationMs: number;
  isPlaying: boolean;
  positionMs: number;
}

export const syncMediaMetadata = (meta: MediaMetadataInput) =>
  isTauri() ? invoke<void>('sync_media_metadata', { ...meta }) : Promise.resolve();

const coverProxyCache = new Map<string, string>();
export const getCoverProxyUrl = async (url: string): Promise<string> => {
  if (!isTauri() || !url.startsWith('http')) return url;
  const cached = coverProxyCache.get(url);
  if (cached) return cached;
  const resolved = await invoke<string>('get_cover_proxy_url', { url });
  if (coverProxyCache.size > 160) coverProxyCache.clear();
  coverProxyCache.set(url, resolved);
  return resolved;
};

export const windowMinimize = () => invoke<void>('window_minimize');
export const windowToggleMaximize = () => invoke<void>('window_toggle_maximize');
export const windowClose = () => invoke<void>('window_close');
