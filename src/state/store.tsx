import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import * as api from '../services/tauri';
import { initLxSources } from '../services/lxSources';
import { useAudioPlayer } from '../hooks/useAudioPlayer';
import { usePrefersReducedMotion } from '../hooks/useMediaQuery';
import type {
  AuthAccount,
  HomeFeed,
  LyricDocument,
  Platform,
  PlaybackPayload,
  Playlist,
  QueueState,
  Settings,
  Track,
} from '../types/music';
import { mixLists, QUALITY_ORDER } from '../utils/format';

declare global {
  interface Window {
    __musicpeHandleBack?: () => boolean;
  }
}

export type Filter = 'all' | Platform;
export type PageKind = 'home' | 'search' | 'charts' | 'recent' | 'cache' | 'my' | 'playlist';
export type DialogName = 'account' | 'fallback' | 'settings' | 'update';
export type PlaybackMode = 'list' | 'single' | 'shuffle';
export type CoverStyle = 'square' | 'vinyl' | 'disc';

const COVER_STYLE_KEY = 'musicpe.coverStyle';

function readCoverStyle(): CoverStyle {
  try {
    const raw = window.localStorage.getItem(COVER_STYLE_KEY);
    if (raw === 'square' || raw === 'vinyl' || raw === 'disc') return raw;
  } catch {
    // ignore storage errors
  }
  return 'square';
}

export function derivePlaybackMode(queue: QueueState): PlaybackMode {
  if (queue.shuffle) return 'shuffle';
  if (queue.repeatMode === 'single') return 'single';
  return 'list';
}

export const PLAYBACK_MODE_LABEL: Record<PlaybackMode, string> = {
  list: '列表循环',
  single: '单曲循环',
  shuffle: '随机播放',
};

export interface ImmersiveOrigin {
  capsule: DOMRect;
  cover: DOMRect | null;
}

export interface Page {
  kind: PageKind;
  platform?: Platform;
  rawId?: string;
}

const EMPTY_QUEUE: QueueState = { items: [], currentIndex: null, repeatMode: 'list', shuffle: false };
const DEFAULT_SETTINGS: Settings = {
  preferredQuality: 'high',
  cacheLimitMb: 512,
  volume: 0.8,
  reducedMotion: false,
  minimizeToTray: true,
};

export interface AppStore {
  accounts: AuthAccount[];
  nickname: string;
  refreshAccounts: () => void;

  filter: Filter;
  setFilter: (f: Filter) => void;
  feed: HomeFeed | null;
  feedLoading: boolean;
  feedRefreshing: boolean;
  reloadFeed: () => void;
  playlists: Playlist[];
  refreshPlaylists: () => void;
  recent: Track[];
  refreshRecent: () => void;
  reloadFromStore: () => void;

  page: Page;
  navigate: (p: Page) => void;

  queue: QueueState;
  currentTrack: Track | null;
  payload: PlaybackPayload | null;
  isPlaying: boolean;
  currentTimeMs: number;
  durationMs: number;
  volume: number;
  setVolume: (v: number) => void;
  playTrack: (track: Track, list?: Track[]) => void;
  togglePlay: () => void;
  next: () => void;
  prev: () => void;
  seekTo: (ms: number) => void;
  playQueueIndex: (i: number) => void;
  reorderQueueItems: (from: number, to: number) => void;
  removeQueueItem: (i: number) => void;
  enqueueNextTrack: (track: Track) => void;
  toggleShuffleMode: () => void;
  cycleRepeatMode: () => void;
  playbackMode: PlaybackMode;
  cyclePlaybackMode: () => void;
  coverStyle: CoverStyle;
  setCoverStyle: (style: CoverStyle) => void;
  reloadPlayback: () => void;

  settings: Settings;
  patchSettings: (patch: Partial<Settings>) => void;
  cycleQuality: () => void;
  reducedMotion: boolean;

  appVersion: string;
  updateInfo: api.UpdateCheckResult | null;
  updateChecking: boolean;
  updateInstalling: boolean;
  updateProgress: api.UpdateProgress | null;
  checkForUpdates: (manual?: boolean) => void;
  startUpdate: () => void;

  lyric: LyricDocument | null;
  lyricLoading: boolean;

  liked: Map<string, Track>;
  toggleLike: (track: Track) => void;

  immersive: boolean;
  setImmersive: (v: boolean) => void;
  openImmersiveFrom: (capsuleEl?: HTMLElement | null, coverEl?: HTMLElement | null) => void;
  immersiveOriginRef: RefObject<ImmersiveOrigin | null>;
  queueOpen: boolean;
  setQueueOpen: (v: boolean) => void;
  dialog: DialogName | null;
  openDialog: (d: DialogName) => void;
  closeDialog: () => void;
  toast: string;
  showToast: (msg: string) => void;
}

const StoreContext = createContext<AppStore | null>(null);

export function useApp(): AppStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('应用状态未初始化');
  return store;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [accounts, setAccounts] = useState<AuthAccount[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [feedsByPlatform, setFeedsByPlatform] = useState<Partial<Record<Platform, HomeFeed>>>({});
  const [loadingPlatforms, setLoadingPlatforms] = useState<Record<Platform, boolean>>({
    netease: true,
    qqmusic: true,
  });
  const [feedRefreshing, setFeedRefreshing] = useState(false);
  const feedsByPlatformRef = useRef(feedsByPlatform);
  feedsByPlatformRef.current = feedsByPlatform;
  const platformSeqRef = useRef<Record<Platform, number>>({ netease: 0, qqmusic: 0 });
  const refreshSeqRef = useRef(0);
  const prevPlatformsKeyRef = useRef<string | null>(null);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [recent, setRecent] = useState<Track[]>([]);
  const [page, setPage] = useState<Page>({ kind: 'home' });
  const [queue, setQueueState] = useState<QueueState>(EMPTY_QUEUE);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [volume, setVolumeState] = useState(DEFAULT_SETTINGS.volume);
  const [lyric, setLyric] = useState<LyricDocument | null>(null);
  const [lyricLoading, setLyricLoading] = useState(false);
  const [liked, setLiked] = useState<Map<string, Track>>(new Map());
  const [coverStyle, setCoverStyleState] = useState<CoverStyle>(readCoverStyle);
  const [immersive, setImmersive] = useState(false);

  const setCoverStyle = useCallback((style: CoverStyle) => {
    setCoverStyleState(style);
    try {
      window.localStorage.setItem(COVER_STYLE_KEY, style);
    } catch {
      // ignore storage errors
    }
  }, []);
  const immersiveOriginRef = useRef<ImmersiveOrigin | null>(null);
  const openImmersiveFrom = useCallback(
    (capsuleEl?: HTMLElement | null, coverEl?: HTMLElement | null) => {
      const cap = capsuleEl ?? document.querySelector<HTMLElement>('[data-player-capsule]');
      const cov = coverEl ?? document.querySelector<HTMLElement>('[data-player-cover]');
      if (cap) {
        immersiveOriginRef.current = {
          capsule: cap.getBoundingClientRect(),
          cover: cov ? cov.getBoundingClientRect() : null,
        };
      }
      setImmersive(true);
    },
    [],
  );
  const [queueOpen, setQueueOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogName | null>(null);
  const [toast, setToast] = useState('');
  const [appVersion, setAppVersion] = useState('0.1.0');
  const [updateInfo, setUpdateInfo] = useState<api.UpdateCheckResult | null>(null);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateInstalling, setUpdateInstalling] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<api.UpdateProgress | null>(null);
  const updateBusyRef = useRef(false);

  const prefersReduced = usePrefersReducedMotion();
  const reducedMotion = settings.reducedMotion || prefersReduced;

  const showToast = useCallback((msg: string) => setToast(msg), []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // ---- 版本与更新 ----
  const updateInstallingRef = useRef(updateInstalling);
  updateInstallingRef.current = updateInstalling;

  const checkForUpdates = useCallback(
    (manual = false) => {
      if (!isTauri()) {
        if (manual) showToast('请在客户端中检查更新');
        return;
      }
      if (updateBusyRef.current || updateInstallingRef.current) return;
      updateBusyRef.current = true;
      setUpdateChecking(true);
      api.checkAppUpdate().then(
        (res) => {
          updateBusyRef.current = false;
          setUpdateChecking(false);
          setUpdateInfo(res);
          if (res.hasUpdate) setDialog('update');
          else if (manual) showToast('已是最新版本');
        },
        (err) => {
          updateBusyRef.current = false;
          setUpdateChecking(false);
          if (manual) showToast(String(err) || '检查更新失败');
        },
      );
    },
    [showToast],
  );

  const startUpdate = useCallback(() => {
    const info = updateInfo;
    if (!info?.hasUpdate || !info.downloadUrl || !info.sha256 || updateInstallingRef.current) return;
    setUpdateInstalling(true);
    setUpdateProgress({ downloaded: 0, total: null, percent: 0, stage: 'downloading' });
    api.installAppUpdate(info.downloadUrl, info.sha256, info.latestVersion).then(
      (outcome) => {
        setUpdateInstalling(false);
        showToast(outcome.message);
      },
      (err) => {
        setUpdateInstalling(false);
        setUpdateProgress(null);
        showToast(String(err) || '更新失败，请重试');
      },
    );
  }, [updateInfo, showToast]);

  useEffect(() => {
    void api.getAppVersion().then(setAppVersion, () => {});
    void initLxSources();
    const timer = window.setTimeout(() => checkForUpdates(false), 3000);
    return () => window.clearTimeout(timer);
    // 仅启动时静默检查一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!isTauri()) return;
    let alive = true;
    let stop: (() => void) | null = null;
    void listen<api.UpdateProgress>('update:progress', (e) => setUpdateProgress(e.payload)).then(
      (unlisten) => {
        if (alive) stop = unlisten;
        else unlisten();
      },
      () => {},
    );
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  const autoplayNextRef = useRef(false);

  const player = useAudioPlayer({
    queue,
    setQueue: setQueueState,
    quality: settings.preferredQuality,
    volume,
    autoplayNextRef,
    onError: showToast,
  });

  const loggedPlatforms = useMemo(
    () => accounts.filter((a) => a.isLoggedIn).map((a) => a.platform),
    [accounts],
  );
  const platformsKey = loggedPlatforms.join(',');
  const nickname = useMemo(() => accounts.find((a) => a.isLoggedIn)?.nickname ?? '', [accounts]);

  // ---- 账号 ----
  const refreshAccounts = useCallback(() => {
    api.getAccounts().then(setAccounts, () => {});
  }, []);

  // ---- 歌单 / 最近播放 ----
  const refreshPlaylists = useCallback(() => {
    const targets = platformsKey ? (platformsKey.split(',') as Platform[]) : [];
    if (!targets.length) {
      setPlaylists([]);
      return;
    }
    void Promise.allSettled(targets.map((p) => api.getUserPlaylists(p))).then((results) => {
      setPlaylists(results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])));
    });
  }, [platformsKey]);

  const refreshRecent = useCallback(() => {
    api.getRecentTracks().then(setRecent, () => setRecent([]));
  }, []);

  // ---- 首页数据源（按平台分片缓存：已加载平台 0ms 瞬切，未加载或手动刷新显示骨架等待态）----
  const fetchPlatforms = useCallback((targets: Platform[], force = false) => {
    const toFetch = force ? targets : targets.filter((p) => !feedsByPlatformRef.current[p]);
    if (!toFetch.length) return;
    let rSeq = 0;
    if (force) {
      rSeq = ++refreshSeqRef.current;
      setFeedRefreshing(true);
    }
    setLoadingPlatforms((prev) => {
      const next = { ...prev };
      for (const p of toFetch) next[p] = true;
      return next;
    });

    const jobs = toFetch.map((p) => {
      const seq = ++platformSeqRef.current[p];
      return api.getHomeFeed(p).then(
        (data) => {
          if (seq !== platformSeqRef.current[p]) return;
          setFeedsByPlatform((prev) => ({ ...prev, [p]: data }));
          setLoadingPlatforms((prev) => ({ ...prev, [p]: false }));
        },
        () => {
          if (seq !== platformSeqRef.current[p]) return;
          setLoadingPlatforms((prev) => ({ ...prev, [p]: false }));
        },
      );
    });

    if (force) {
      void Promise.allSettled(jobs).then(() => {
        if (rSeq === refreshSeqRef.current) setFeedRefreshing(false);
      });
    }
  }, []);

  const feed = useMemo<HomeFeed | null>(() => {
    if (filter === 'all') {
      const list = (['netease', 'qqmusic'] as Platform[])
        .map((p) => feedsByPlatform[p])
        .filter((x): x is HomeFeed => Boolean(x));
      if (!list.length) return null;
      return {
        platform: list[0].platform,
        dailyTracks: mixLists(list.map((x) => x.dailyTracks)).slice(0, 30),
        everyoneListening: mixLists(list.map((x) => x.everyoneListening)).slice(0, 12),
        recommendedPlaylists: mixLists(list.map((x) => x.recommendedPlaylists)).slice(0, 16),
        charts: mixLists(list.map((x) => x.charts)),
      };
    }
    return feedsByPlatform[filter] ?? null;
  }, [filter, feedsByPlatform]);

  const feedLoading = useMemo(() => {
    if (filter === 'all') {
      return loadingPlatforms.netease || loadingPlatforms.qqmusic;
    }
    return loadingPlatforms[filter];
  }, [filter, loadingPlatforms]);

  const reloadFeed = useCallback(() => {
    const targets: Platform[] = filter === 'all' ? ['netease', 'qqmusic'] : [filter];
    fetchPlatforms(targets, true);
  }, [filter, fetchPlatforms]);

  const reloadFromStore = useCallback(() => {
    autoplayNextRef.current = false;
    api.getAccounts().then(setAccounts, () => {});
    void api.getSettings().then(
      (s) => {
        setSettings(s);
        setVolumeState(s.volume);
      },
      () => {},
    );
    void api.getQueue().then(setQueueState, () => {});
    refreshRecent();
  }, [refreshRecent]);

  useEffect(() => {
    reloadFromStore();
  }, [reloadFromStore]);

  useEffect(() => {
    const targets: Platform[] = filter === 'all' ? ['netease', 'qqmusic'] : [filter];
    fetchPlatforms(targets, false);
  }, [filter, fetchPlatforms]);

  useEffect(() => {
    refreshPlaylists();
    if (prevPlatformsKeyRef.current !== null && prevPlatformsKeyRef.current !== platformsKey) {
      fetchPlatforms(['netease', 'qqmusic'], true);
    }
    prevPlatformsKeyRef.current = platformsKey;
  }, [platformsKey, refreshPlaylists, fetchPlatforms]);

  // ---- 设置 ----
  const patchSettings = useCallback(
    (patch: Partial<Settings>) => {
      const next = { ...settings, ...patch };
      setSettings(next);
      if (patch.volume !== undefined) setVolumeState(patch.volume);
      api.updateSettings(next).then(setSettings, () => {});
    },
    [settings],
  );

  const volumeTimer = useRef<number | undefined>(undefined);
  const setVolume = useCallback(
    (v: number) => {
      setVolumeState(v);
      window.clearTimeout(volumeTimer.current);
      volumeTimer.current = window.setTimeout(() => patchSettings({ volume: v }), 480);
    },
    [patchSettings],
  );

  const cycleQuality = useCallback(() => {
    const idx = QUALITY_ORDER.indexOf(settings.preferredQuality);
    patchSettings({ preferredQuality: QUALITY_ORDER[(idx + 1) % QUALITY_ORDER.length] });
  }, [patchSettings, settings.preferredQuality]);

  // ---- 播放队列 ----
  const playTrack = useCallback(
    (track: Track, list?: Track[]) => {
      autoplayNextRef.current = true;
      const existing = queue.items.findIndex((t) => t.id === track.id);
      if (!list && existing >= 0) {
        if (existing === queue.currentIndex) {
          player.toggle();
          return;
        }
        api.setQueueIndex(existing).then(setQueueState, () => showToast('切换歌曲失败'));
        return;
      }
      const items = list && list.some((t) => t.id === track.id) ? list : [track];
      const index = Math.max(0, items.findIndex((t) => t.id === track.id));
      api.setQueue(items, index).then(setQueueState, () => showToast('暂时无法播放'));
    },
    [queue, player, showToast],
  );

  const next = useCallback(() => {
    autoplayNextRef.current = true;
    api.queueNext(false).then(setQueueState, () => showToast('切换歌曲失败'));
  }, [showToast]);

  const prev = useCallback(() => {
    autoplayNextRef.current = true;
    api.queuePrev().then(setQueueState, () => {});
  }, []);

  const playQueueIndex = useCallback((i: number) => {
    autoplayNextRef.current = true;
    api.setQueueIndex(i).then(setQueueState, () => {});
  }, []);

  const reorderQueueItems = useCallback((from: number, to: number) => {
    api.reorderQueue(from, to).then(setQueueState, () => {});
  }, []);

  const removeQueueItem = useCallback((i: number) => {
    api.removeFromQueue(i).then(setQueueState, () => {});
  }, []);

  const enqueueNextTrack = useCallback(
    (track: Track) => {
      api.enqueueNext(track).then(
        (q) => {
          setQueueState(q);
          showToast('已加到下一首');
        },
        () => showToast('操作失败'),
      );
    },
    [showToast],
  );

  const toggleShuffleMode = useCallback(() => {
    api.toggleShuffle().then(setQueueState, () => {});
  }, []);

  const cycleRepeatMode = useCallback(() => {
    api.cycleRepeat().then(setQueueState, () => {});
  }, []);

  const cyclePlaybackMode = useCallback(() => {
    api.cyclePlaybackMode().then(
      (nextQueue) => {
        setQueueState(nextQueue);
        showToast(PLAYBACK_MODE_LABEL[derivePlaybackMode(nextQueue)]);
      },
      () => {},
    );
  }, [showToast]);

  const playbackMode = derivePlaybackMode(queue);

  const currentTrack = queue.currentIndex !== null ? (queue.items[queue.currentIndex] ?? null) : null;
  const payload = player.payload;

  // ---- 系统媒体控制（SMTC / 托盘 / 全局媒体键）----
  const mediaActionsRef = useRef({
    play: player.play,
    pause: player.pause,
    toggle: player.toggle,
    next,
    prev,
  });
  mediaActionsRef.current = {
    play: player.play,
    pause: player.pause,
    toggle: player.toggle,
    next,
    prev,
  };

  useEffect(() => {
    let alive = true;
    let stop: (() => void) | null = null;
    if (isTauri()) {
      void listen<string>('media:control', (event) => {
        const actions = mediaActionsRef.current;
        switch (event.payload) {
          case 'play':
            actions.play();
            break;
          case 'pause':
          case 'stop':
            actions.pause();
            break;
          case 'toggle':
            actions.toggle();
            break;
          case 'next':
            actions.next();
            break;
          case 'prev':
            actions.prev();
            break;
          default:
            break;
        }
      }).then(
        (unlisten) => {
          if (alive) stop = unlisten;
          else unlisten();
        },
        () => {},
      );
    }
    // Android 锁屏 / 通知栏 / 蓝牙耳机走原生事件桥
    const unsubscribe = api.subscribeNativeAudio((event) => {
      if (event.type !== 'control') return;
      const actions = mediaActionsRef.current;
      switch (event.action) {
        case 'play':
          actions.play();
          break;
        case 'pause':
        case 'stop':
          actions.pause();
          break;
        case 'toggle':
          actions.toggle();
          break;
        case 'next':
          actions.next();
          break;
        case 'prev':
          actions.prev();
          break;
        default:
          break;
      }
    });
    return () => {
      alive = false;
      stop?.();
      unsubscribe();
    };
  }, []);

  // ---- Android 系统返回键：JS 返回 true 表示已消费，false 交回系统退到后台 ----
  const backStateRef = useRef({ dialog, immersive, pageKind: page.kind });
  backStateRef.current = { dialog, immersive, pageKind: page.kind };

  useEffect(() => {
    window.__musicpeHandleBack = () => {
      const state = backStateRef.current;
      if (state.dialog !== null) {
        setDialog(null);
        return true;
      }
      if (state.immersive) {
        setImmersive(false);
        return true;
      }
      if (state.pageKind !== 'home') {
        setPage({ kind: 'home' });
        return true;
      }
      return false;
    };
    return () => {
      delete window.__musicpeHandleBack;
    };
  }, []);

  const mediaTrack = payload?.resolvedTrack ?? currentTrack;
  const mediaStateRef = useRef({ track: null as Track | null, durationMs: 0, isPlaying: false, positionMs: 0 });
  mediaStateRef.current = {
    track: mediaTrack,
    durationMs: player.durationMs,
    isPlaying: player.isPlaying,
    positionMs: player.currentTimeMs,
  };
  const mediaKey = `${mediaTrack?.id ?? ''}|${player.isPlaying}|${player.durationMs}`;

  useEffect(() => {
    const { track, durationMs, isPlaying, positionMs } = mediaStateRef.current;
    void api
      .syncMediaMetadata({
        title: track?.title ?? null,
        artist: track ? track.artists.map((a) => a.name).join(' / ') : null,
        album: track?.album?.name ?? null,
        coverUrl: track?.coverUrl ?? null,
        durationMs,
        isPlaying,
        positionMs,
      })
      .catch(() => {});
  }, [mediaKey]);

  // ---- 歌词 ----
  const lyricTrack = payload?.resolvedTrack ?? currentTrack;
  const lyricKey = lyricTrack ? `${lyricTrack.platform}:${lyricTrack.rawId}` : null;
  const lyricTrackRef = useRef(lyricTrack);
  lyricTrackRef.current = lyricTrack;

  useEffect(() => {
    const target = lyricTrackRef.current;
    if (!target) {
      setLyric(null);
      setLyricLoading(false);
      return;
    }
    let alive = true;
    setLyric(null);
    setLyricLoading(true);
    api.getLyrics(target.platform, target.rawId).then(
      (doc) => {
        if (!alive) return;
        setLyric(doc);
        setLyricLoading(false);
      },
      () => {
        if (!alive) return;
        setLyric(null);
        setLyricLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [lyricKey]);

  const toggleLike = useCallback((track: Track) => {
    setLiked((prev) => {
      const nextMap = new Map(prev);
      if (nextMap.has(track.id)) nextMap.delete(track.id);
      else nextMap.set(track.id, track);
      return nextMap;
    });
  }, []);

  const navigate = useCallback((p: Page) => {
    setPage(p);
    setQueueOpen(false);
  }, []);

  const store: AppStore = {
    accounts,
    nickname,
    refreshAccounts,
    filter,
    setFilter,
    feed,
    feedLoading,
    feedRefreshing,
    reloadFeed,
    playlists,
    refreshPlaylists,
    recent,
    refreshRecent,
    reloadFromStore,
    page,
    navigate,
    queue,
    currentTrack,
    payload,
    isPlaying: player.isPlaying,
    currentTimeMs: player.currentTimeMs,
    durationMs: player.durationMs,
    volume,
    setVolume,
    playTrack,
    togglePlay: player.toggle,
    next,
    prev,
    seekTo: player.seekTo,
    playQueueIndex,
    reorderQueueItems,
    removeQueueItem,
    enqueueNextTrack,
    toggleShuffleMode,
    cycleRepeatMode,
    playbackMode,
    cyclePlaybackMode,
    coverStyle,
    setCoverStyle,
    reloadPlayback: player.reload,
    settings,
    patchSettings,
    cycleQuality,
    reducedMotion,
    appVersion,
    updateInfo,
    updateChecking,
    updateInstalling,
    updateProgress,
    checkForUpdates,
    startUpdate,
    lyric,
    lyricLoading,
    liked,
    toggleLike,
    immersive,
    setImmersive,
    openImmersiveFrom,
    immersiveOriginRef,
    queueOpen,
    setQueueOpen,
    dialog,
    openDialog: setDialog,
    closeDialog: () => setDialog(null),
    toast,
    showToast,
  };

  return (
    <StoreContext.Provider value={store}>
      {children}
      <audio {...player.audioProps} preload="auto" />
    </StoreContext.Provider>
  );
}
