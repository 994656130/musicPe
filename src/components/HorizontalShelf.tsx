import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface Props {
  title: string;
  itemCount: number;
  resetKey?: string;
  reducedMotion?: boolean;
  children: ReactNode;
}

const TRACK_W = 44;

export function HorizontalShelf({ title, itemCount, resetKey, reducedMotion = false, children }: Props) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const cleanupDragRef = useRef<(() => void) | null>(null);
  const suppressClickRef = useRef(false);

  const [dragging, setDragging] = useState(false);
  const [metrics, setMetrics] = useState({
    canPrev: false,
    canNext: false,
    thumbW: TRACK_W,
    offsetX: 0,
  });

  const sync = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const canPrev = el.scrollLeft > 4;
    const canNext = el.scrollLeft < maxScroll - 4;
    const ratio = maxScroll > 4 ? Math.min(1, Math.max(0, el.scrollLeft / maxScroll)) : 0;
    const thumbRatio = el.scrollWidth > 0 ? Math.min(1, Math.max(0.26, el.clientWidth / el.scrollWidth)) : 1;
    const thumbW = Math.round(TRACK_W * thumbRatio);
    const offsetX = Number((ratio * (TRACK_W - thumbW)).toFixed(1));
    setMetrics((prev) =>
      prev.canPrev === canPrev &&
      prev.canNext === canNext &&
      prev.thumbW === thumbW &&
      prev.offsetX === offsetX
        ? prev
        : { canPrev, canNext, thumbW, offsetX },
    );
  }, []);

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollLeft = 0;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [resetKey, sync]);

  useEffect(() => {
    sync();
  }, [itemCount, sync]);

  useEffect(() => () => cleanupDragRef.current?.(), []);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const el = scrollerRef.current;
    if (!el) return;
    cleanupDragRef.current?.();
    const startX = e.clientX;
    const startScroll = el.scrollLeft;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      if (!moved && Math.abs(dx) > 6) {
        moved = true;
        setDragging(true);
      }
      if (moved) el.scrollLeft = startScroll - dx;
    };

    const stop = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      cleanupDragRef.current = null;
      if (moved) {
        setDragging(false);
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      }
    };

    cleanupDragRef.current = stop;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  };

  const onClickCapture = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (!suppressClickRef.current) return;
    e.preventDefault();
    e.stopPropagation();
  };

  const stepBy = (dir: -1 | 1) => {
    const el = scrollerRef.current;
    if (!el) return;
    const delta = Math.max(220, Math.round(el.clientWidth * 0.78)) * dir;
    el.scrollBy({ left: delta, behavior: reducedMotion ? 'auto' : 'smooth' });
  };

  const fade =
    metrics.canPrev && metrics.canNext
      ? 'both'
      : metrics.canNext
        ? 'right'
        : metrics.canPrev
          ? 'left'
          : 'none';
  const showTrack = metrics.thumbW < TRACK_W - 1;
  const thumbStyle = {
    width: `${metrics.thumbW}px`,
    transform: `translate3d(${metrics.offsetX}px, 0, 0)`,
  } as CSSProperties;

  return (
    <section className="section shelf">
      <div className="section-head">
        <h2>{title}</h2>
        <div className="shelf-controls">
          {showTrack && (
            <span className="shelf-track" aria-hidden="true">
              <span className="shelf-thumb" style={thumbStyle} />
            </span>
          )}
          <div className="pager">
            <button
              type="button"
              className="icon-btn sm"
              aria-label="向左浏览"
              disabled={!metrics.canPrev}
              onClick={() => stepBy(-1)}
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="向右浏览"
              disabled={!metrics.canNext}
              onClick={() => stepBy(1)}
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </div>

      <div className="shelf-viewport">
        <div
          ref={scrollerRef}
          className={`pl-row scroll-x${dragging ? ' is-dragging' : ''}`}
          data-fade={fade}
          onScroll={sync}
          onPointerDown={onPointerDown}
          onClickCapture={onClickCapture}
        >
          {children}
        </div>

        <button
          type="button"
          className={`shelf-arrow prev${metrics.canPrev ? ' avail' : ''}`}
          aria-label="上一组推荐"
          tabIndex={metrics.canPrev ? 0 : -1}
          onClick={() => stepBy(-1)}
        >
          <ChevronLeft size={18} strokeWidth={2.2} />
        </button>
        <button
          type="button"
          className={`shelf-arrow next${metrics.canNext ? ' avail' : ''}`}
          aria-label="下一组推荐"
          tabIndex={metrics.canNext ? 0 : -1}
          onClick={() => stepBy(1)}
        >
          <ChevronRight size={18} strokeWidth={2.2} />
        </button>
      </div>
    </section>
  );
}
