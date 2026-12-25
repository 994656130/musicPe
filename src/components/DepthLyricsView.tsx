import { useEffect, useMemo, useRef, type CSSProperties } from 'react';
import type { LyricDocument, LyricLine } from '../types/music';

interface Props {
  lyric: LyricDocument | null;
  loading: boolean;
  currentTimeMs: number;
  showTranslation: boolean;
  reducedMotion: boolean;
  onSeek: (ms: number) => void;
}

function sweepGradient(line: LyricLine, timeMs: number): string {
  const words = line.words;
  const start = words[0].startMs;
  const last = words[words.length - 1];
  const span = Math.max(1, last.startMs + last.durationMs - start);
  const p = Math.max(0, Math.min(1, (timeMs - start) / span));
  const cut = (p * 100).toFixed(2);
  return `linear-gradient(90deg, #ffffff 0%, #ffffff ${cut}%, rgba(255,255,255,0.36) ${cut}%, rgba(255,255,255,0.36) 100%)`;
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

  // 自动把当前行滚到 38% 高度；手动滚动后暂缓 3 秒
  useEffect(() => {
    if (current < 0) return;
    if (performance.now() < suppressRef.current) return;
    const container = containerRef.current;
    const el = lineRefs.current[current];
    if (!container || !el) return;
    const top = el.offsetTop - container.clientHeight * 0.38 + el.offsetHeight / 2;
    programmaticRef.current = performance.now() + 520;
    container.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [current, reducedMotion]);

  const onScroll = () => {
    if (performance.now() < programmaticRef.current) return;
    suppressRef.current = performance.now() + 3000;
  };

  if (loading) {
    return <div className="lyrics-empty">歌词加载中</div>;
  }
  if (!lines.length) {
    return <div className="lyrics-empty">暂无歌词</div>;
  }

  return (
    <div ref={containerRef} className="lyrics-scroll" onScroll={onScroll}>
      <div className="lyrics-inner">
        {lines.map((line, i) => {
          const active = i === current;
          const dist = Math.abs(i - current);
          const blur = active ? 0 : Math.min(2.2, 0.6 + dist * 0.36);
          const style: CSSProperties = {
            opacity: active ? 1 : Math.max(0.16, 1 - dist * 0.15),
            filter: blur ? `blur(${blur.toFixed(2)}px)` : undefined,
          };
          const sweep = active && line.words.length > 0 && lyric?.hasWordTiming;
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
              <span
                className={`lyric-text${sweep ? ' sweep' : ''}`}
                style={sweep ? { backgroundImage: sweepGradient(line, currentTimeMs) } : undefined}
              >
                {line.text || '···'}
              </span>
              {showTranslation && line.translation && <span className="lyric-trans">{line.translation}</span>}
            </div>
          );
        })}
      </div>
    </div>
  );
}
