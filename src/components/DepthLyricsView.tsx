import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Play } from 'lucide-react';
import type { LyricDocument, LyricLine } from '../types/music';
import { formatTime } from '../utils/format';
import { LyricsSkeleton } from './Skeletons';

interface Props {
  lyric: LyricDocument | null;
  loading: boolean;
  currentTimeMs: number;
  showTranslation: boolean;
  reducedMotion: boolean;
  onSeek: (ms: number) => void;
  tapToToggle?: boolean;
  onTapStage?: () => void;
}

function renderWords(line: LyricLine, timeMs: number) {
  return line.words.map((w, idx) => {
    const sung = timeMs >= w.startMs;
    const activeWord = timeMs >= w.startMs && timeMs < w.startMs + Math.max(120, w.durationMs);
    return (
      <span
        key={`${idx}-${w.startMs}`}
        className={`lyric-word${sung ? ' sung' : ''}${activeWord ? ' now' : ''}`}
      >
        {w.text}
      </span>
    );
  });
}

export function DepthLyricsView({
  lyric,
  loading,
  currentTimeMs,
  showTranslation,
  reducedMotion,
  onSeek,
  tapToToggle = false,
  onTapStage,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const suppressRef = useRef(0);
  const programmaticRef = useRef(0);
  const scrubTimerRef = useRef<number | null>(null);
  const tapStartRef = useRef<{ x: number; y: number } | null>(null);
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const [scrubShown, setScrubShown] = useState(false);

  const lines = lyric?.lines ?? [];

  const current = useMemo(() => {
    let idx = -1;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startMs <= currentTimeMs) idx = i;
      else break;
    }
    return idx;
  }, [lines, currentTimeMs]);

  // 自动把当前行保持在 38% 黄金区；手动滚动后暂缓 3 秒
  useEffect(() => {
    if (current < 0) return;
    if (performance.now() < suppressRef.current) return;
    const container = containerRef.current;
    const el = lineRefs.current[current];
    if (!container || !el) return;
    const top = el.offsetTop - container.clientHeight * 0.38 + el.offsetHeight / 2;
    programmaticRef.current = performance.now() + 560;
    container.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [current, reducedMotion]);

  useEffect(
    () => () => {
      if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
    },
    [],
  );

  const onScroll = () => {
    if (performance.now() < programmaticRef.current) return;
    suppressRef.current = performance.now() + 3000;
    if (!tapToToggle) return;
    const container = containerRef.current;
    if (!container) return;
    const anchor = container.scrollTop + container.clientHeight * 0.42;
    let best = 0;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < lines.length; i++) {
      const el = lineRefs.current[i];
      if (!el) continue;
      const dist = Math.abs(el.offsetTop + el.offsetHeight / 2 - anchor);
      if (dist < bestDist) {
        bestDist = dist;
        best = i;
      }
    }
    setScrubIndex(best);
    setScrubShown(true);
    if (scrubTimerRef.current !== null) window.clearTimeout(scrubTimerRef.current);
    scrubTimerRef.current = window.setTimeout(() => setScrubShown(false), 2600);
  };

  const onTapDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!tapToToggle) return;
    if ((e.target as HTMLElement).closest('.lyrics-seek-bar')) return;
    tapStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const onTapUp = (e: ReactPointerEvent<HTMLElement>) => {
    const start = tapStartRef.current;
    tapStartRef.current = null;
    if (!tapToToggle || !start) return;
    if (Math.hypot(e.clientX - start.x, e.clientY - start.y) > 8) return;
    onTapStage?.();
  };

  const onTapCancel = () => {
    tapStartRef.current = null;
  };

  const scrubLine = scrubIndex !== null ? (lines[scrubIndex] ?? null) : null;

  if (loading) {
    return <LyricsSkeleton />;
  }
  if (!lines.length) {
    return (
      <div className="lyrics-empty" onPointerDown={onTapDown} onPointerUp={onTapUp} onPointerCancel={onTapCancel}>
        暂无歌词
      </div>
    );
  }

  return (
    <>
      <div
        ref={containerRef}
        className="lyrics-scroll"
        onScroll={onScroll}
        onPointerDown={onTapDown}
        onPointerUp={onTapUp}
        onPointerCancel={onTapCancel}
      >
        <div className="lyrics-inner">
          {lines.map((line, i) => {
            const active = i === current;
            const dist = current < 0 ? i : Math.abs(i - current);
            const opacity = active
              ? 1
              : dist === 1
                ? 0.56
                : dist === 2
                  ? 0.44
                  : Math.max(0.28, 0.44 - dist * 0.032);
            const delay = reducedMotion ? 0 : Math.min(dist * 20, 120);
            const style: CSSProperties = {
              opacity,
              transitionDelay: `${delay}ms`,
            };
            const useWords = active && line.words.length > 0 && Boolean(lyric?.hasWordTiming);
            return (
              <div
                key={`${i}-${line.startMs}`}
                ref={(el) => {
                  lineRefs.current[i] = el;
                }}
                className={`lyric-line${active ? ' active' : ''}`}
                style={style}
                onClick={tapToToggle ? undefined : () => onSeek(line.startMs)}
              >
                <span className="lyric-text">
                  {useWords ? renderWords(line, currentTimeMs) : line.text || '···'}
                </span>
                {showTranslation && line.translation && <span className="lyric-trans">{line.translation}</span>}
              </div>
            );
          })}
        </div>
      </div>

      {tapToToggle && scrubLine && (
        <div className={`lyrics-seek-bar${scrubShown ? ' show' : ''}`}>
          <span className="lyrics-seek-time tnum">{formatTime(scrubLine.startMs)}</span>
          <span className="lyrics-seek-line" aria-hidden="true" />
          <button
            type="button"
            className="lyrics-seek-btn"
            aria-label="从此处播放"
            onClick={(e) => {
              e.stopPropagation();
              onSeek(scrubLine.startMs);
              setScrubShown(false);
              setScrubIndex(null);
              suppressRef.current = 0;
            }}
          >
            <Play size={12} fill="currentColor" />
          </button>
        </div>
      )}
    </>
  );
}
