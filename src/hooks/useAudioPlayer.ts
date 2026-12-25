import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { prepareTrackPlayback, queueNext } from '../services/tauri';
import type { AudioQuality, PlaybackPayload, QueueState } from '../types/music';

interface PlayerOptions {
  queue: QueueState;
  setQueue: (q: QueueState) => void;
  quality: AudioQuality;
  volume: number;
  autoplayNextRef: RefObject<boolean>;
  onError: (message: string) => void;
}

export interface AudioPlayer {
  audioProps: {
    ref: RefObject<HTMLAudioElement | null>;
    onPlay: () => void;
    onPause: () => void;
    onEnded: () => void;
    onLoadedMetadata: () => void;
  };
  payload: PlaybackPayload | null;
  isPlaying: boolean;
  currentTimeMs: number;
  durationMs: number;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  seekTo: (ms: number) => void;
  reload: () => void;
}

export function useAudioPlayer({
  queue,
  setQueue,
  quality,
  volume,
  autoplayNextRef,
  onError,
}: PlayerOptions): AudioPlayer {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [payload, setPayload] = useState<PlaybackPayload | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [durationMs, setDurationMs] = useState(0);
  const [token, setToken] = useState(0);

  const currentTrack = queue.currentIndex !== null ? (queue.items[queue.currentIndex] ?? null) : null;
  const trackId = currentTrack?.id ?? null;
  const trackRef = useRef(currentTrack);
  trackRef.current = currentTrack;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const autoplayRef = useRef(false);
  const durationRef = useRef(0);

  // 切歌 / 换音质 / 手动重新载入时向后端换取播放地址（启动恢复队列默认不自动外放）
  useEffect(() => {
    const track = trackRef.current;
    if (!track) {
      setPayload(null);
      setIsPlaying(false);
      setCurrentTimeMs(0);
      setDurationMs(0);
      return;
    }
    const shouldPlay = autoplayNextRef.current;
    autoplayRef.current = shouldPlay;
    setPayload(null);
    setCurrentTimeMs(0);
    setDurationMs(track.durationMs);
    durationRef.current = track.durationMs;
    if (!shouldPlay) {
      audioRef.current?.pause();
      setIsPlaying(false);
      return;
    }
    let cancelled = false;
    audioRef.current?.pause();
    prepareTrackPlayback(track, quality)
      .then((p) => {
        if (!cancelled) setPayload(p);
      })
      .catch(() => {
        if (cancelled) return;
        setIsPlaying(false);
        onError('这首歌暂时无法播放');
      });
    return () => {
      cancelled = true;
    };
  }, [trackId, quality, token, onError, autoplayNextRef]);

  // 绑定音源并开始播放
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !payload) return;
    audio.src = payload.proxyUrl;
    audio.load();
    if (autoplayRef.current) {
      const played = audio.play();
      if (played) {
        played.then(
          () => setIsPlaying(true),
          () => setIsPlaying(false),
        );
      }
    }
  }, [payload]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.volume = Math.max(0, Math.min(1, volume));
  }, [volume]);

  useEffect(() => {
    const audio = audioRef.current;
    if (audio) audio.loop = queue.repeatMode === 'single';
  }, [queue.repeatMode]);

  // 播放时逐帧推进时间，驱动逐字歌词与波浪进度
  useEffect(() => {
    if (!isPlaying) return;
    let raf = 0;
    const tick = () => {
      const audio = audioRef.current;
      if (audio) setCurrentTimeMs(Math.round(audio.currentTime * 1000));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  const handleEnded = useCallback(() => {
    setIsPlaying(false);
    const before = queueRef.current;
    autoplayNextRef.current = true;
    queueNext(true)
      .then((next) => {
        const same = next.currentIndex === before.currentIndex && next.items.length === before.items.length;
        setQueue(next);
        if (same && next.repeatMode !== 'off') {
          const audio = audioRef.current;
          if (audio) {
            audio.currentTime = 0;
            void audio.play();
            setIsPlaying(true);
          }
        }
      })
      .catch(() => {
        /* 队列结束或后端不可用：停在当前曲目 */
      });
  }, [setQueue, autoplayNextRef]);

  const play = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!payload) {
      autoplayNextRef.current = true;
      setToken((t) => t + 1);
      return;
    }
    const started = audio.play();
    if (started) {
      started.then(
        () => setIsPlaying(true),
        () => setIsPlaying(false),
      );
    }
  }, [payload, autoplayNextRef]);

  const pause = useCallback(() => {
    audioRef.current?.pause();
    setIsPlaying(false);
  }, []);

  const toggle = useCallback(() => {
    if (isPlaying) pause();
    else play();
  }, [isPlaying, pause, play]);

  const seekTo = useCallback((ms: number) => {
    const audio = audioRef.current;
    const target = Math.max(0, ms);
    setCurrentTimeMs(target);
    if (audio) audio.currentTime = target / 1000;
  }, []);

  const reload = useCallback(() => {
    autoplayNextRef.current = true;
    autoplayRef.current = true;
    setToken((t) => t + 1);
  }, [autoplayNextRef]);

  const onLoadedMetadata = useCallback(() => {
    const audio = audioRef.current;
    if (audio && Number.isFinite(audio.duration) && audio.duration > 0) {
      const ms = Math.round(audio.duration * 1000);
      durationRef.current = ms;
      setDurationMs(ms);
    }
  }, []);

  return {
    audioProps: {
      ref: audioRef,
      onPlay: () => setIsPlaying(true),
      onPause: () => setIsPlaying(false),
      onEnded: handleEnded,
      onLoadedMetadata,
    },
    payload,
    isPlaying,
    currentTimeMs,
    durationMs,
    play,
    pause,
    toggle,
    seekTo,
    reload,
  };
}
