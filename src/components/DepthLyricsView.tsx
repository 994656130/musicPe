import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import type { LyricDocument, LyricLine } from '../types/music';
import { LyricsSkeleton } from './Skeletons';

interface Props {
  lyric: LyricDocument | null;
  loading: boolean;
  currentTimeMs: number;
  showTranslation: boolean;
  reducedMotion: boolean;
  onSeek: (ms: number) => void;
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

export function DepthLyricsView({ lyric, loading, currentTimeMs, showTranslation, reducedMotion, onSeek }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const suppressRef = useRef(0);
  const programmaticRef = useRef(0);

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

  const onScroll = () => {
    if (performance.now() < programmaticRef.current) return;
    suppressRef.current = performance.now() + 3000;
  };

  if (loading) {
    return <LyricsSkeleton />;
  }
  if (!lines.length) {
    return <div className="lyrics-empty">暂无歌词</div>;
  }

  return (
    <div ref={containerRef} className="lyrics-scroll" onScroll={onScroll}>
      <div className="lyrics-inner">
        {lines.map((line, i) => {
          const active = i === current;
          const dist = current < 0 ? i : Math.abs(i - current);
          const blur = active || dist <= 1 ? 0 : dist === 2 ? 0.45 : Math.min(1.4, (dist - 1) * 0.32);
          const opacity = active
            ? 1
            : dist === 1
              ? 0.56
              : dist === 2
                ? 0.42
                : Math.max(0.18, 0.46 - dist * 0.06);
          const delay = reducedMotion ? 0 : Math.min(dist * 24, 140);
          const style: CSSProperties = {
            opacity,
            filter: blur ? `blur(${blur.toFixed(2)}px)` : undefined,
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
              onClick={() => onSeek(line.startMs)}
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
  );
}
