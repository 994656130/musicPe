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

export const nativeSetStatusBarStyle = (lightIcons: boolean) =>
  isTauri()
    ? invoke<void>('native_set_status_bar_style', { payload: { lightIcons } }).catch(() => {})
    : Promise.resolve();

export const windowMinimize = () => invoke<void>('window_minimize');
export const windowToggleMaximize = () => invoke<void>('window_toggle_maximize');
export const windowClose = () => invoke<void>('window_close');

// ---- 应用更新 ----
export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  hasUpdate: boolean;
  notes: string;
  publishedAt: string | null;
  downloadUrl: string | null;
  sha256: string | null;
}

export interface UpdateProgress {
  downloaded: number;
  total: number | null;
  percent: number;
  stage: 'downloading' | 'verifying' | 'installing';
}

export interface UpdateInstallOutcome {
  status: 'installing' | 'permission_required';
  message: string;
}

export const getAppVersion = () =>
  isTauri() ? invoke<string>('get_app_version').catch(() => '0.1.0') : Promise.resolve('0.1.0');
export const checkAppUpdate = () => invoke<UpdateCheckResult>('check_app_update');
export const installAppUpdate = (url: string, sha256: string, version: string) =>
  invoke<UpdateInstallOutcome>('install_app_update', { url, sha256, version });

// ---- Android Media3 原生后台音频 ----
export interface NativeLoadPayload {
  url: string;
  title: string;
  artist: string;
  album: string | null;
  coverUrl: string | null;
  durationMs: number;
  autoplay: boolean;
  loopOne: boolean;
  volume: number;
}

export interface NativeAudioState {
  isPlaying: boolean;
  positionMs: number;
  durationMs: number;
  volume: number;
  loopOne: boolean;
}

export type NativeAudioEvent =
  | { type: 'state'; isPlaying: boolean; positionMs: number; durationMs: number }
  | { type: 'ended' }
  | { type: 'control'; action: 'play' | 'pause' | 'toggle' | 'next' | 'prev' | 'stop' }
  | { type: 'error'; message: string };

export const nativeAudioAvailable = () =>
  isTauri() ? invoke<boolean>('native_audio_available').catch(() => false) : Promise.resolve(false);
export const nativeAudioLoad = (payload: NativeLoadPayload) =>
  invoke<void>('native_audio_load', { payload });
export const nativeAudioPlay = () => invoke<void>('native_audio_play');
export const nativeAudioPause = () => invoke<void>('native_audio_pause');
export const nativeAudioSeek = (positionMs: number) =>
  invoke<void>('native_audio_seek', { payload: { positionMs: Math.max(0, Math.round(positionMs)) } });
export const nativeAudioSetVolume = (volume: number) =>
  invoke<void>('native_audio_set_volume', { payload: { volume } });
export const nativeAudioSetLoop = (loopOne: boolean) =>
  invoke<void>('native_audio_set_loop', { payload: { loopOne } });
export const nativeAudioGetState = () => invoke<NativeAudioState>('native_audio_get_state');

export type NativeAudioListener = (event: NativeAudioEvent) => void;

const nativeAudioListeners = new Set<NativeAudioListener>();

declare global {
  interface Window {
    __musicpeNativeAudio?: NativeAudioListener;
  }
}

/** Kotlin → WebView 事件桥：单一全局回调分发到所有订阅者，避免相互覆盖。 */
export const subscribeNativeAudio = (listener: NativeAudioListener): (() => void) => {
  nativeAudioListeners.add(listener);
  window.__musicpeNativeAudio = (event) => {
    for (const item of [...nativeAudioListeners]) item(event);
  };
  return () => {
    nativeAudioListeners.delete(listener);
    if (nativeAudioListeners.size === 0) delete window.__musicpeNativeAudio;
  };
};
