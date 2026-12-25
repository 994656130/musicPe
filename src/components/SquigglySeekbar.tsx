import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';

interface Props {
  progressMs: number;
  durationMs: number;
  playing: boolean;
  reducedMotion?: boolean;
  onSeek: (ms: number) => void;
  className?: string;
}

const HEIGHT = 22;
const MID = HEIGHT / 2;
const AMP = 2.35;
const WAVELENGTH = 25;
const RAMP = 10;

export function SquigglySeekbar({
  progressMs,
  durationMs,
  playing,
  reducedMotion = false,
  onSeek,
  className = '',
}: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const playedRef = useRef<SVGPathElement>(null);
  const restRef = useRef<SVGPathElement>(null);
  const dotRef = useRef<SVGCircleElement>(null);
  const [width, setWidth] = useState(0);
  const [dragging, setDragging] = useState(false);

  const progressRef = useRef(progressMs);
  progressRef.current = progressMs;
  const durationRef = useRef(durationMs);
  durationRef.current = durationMs;
  const phaseRef = useRef(0);
  const ampRef = useRef(0);
  const dragRef = useRef<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const apply = () => setWidth(el.clientWidth);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const draw = useCallback(() => {
    if (!width) return;
    const played = playedRef.current;
    const rest = restRef.current;
    const dot = dotRef.current;
    if (!played || !rest || !dot) return;

    const dur = durationRef.current;
    const drag = dragRef.current;
    const ratio = drag !== null ? drag : dur > 0 ? Math.min(1, Math.max(0, progressRef.current / dur)) : 0;
    const xEnd = Math.max(0, Math.min(width, ratio * width));

    rest.setAttribute('d', `M ${xEnd.toFixed(1)} ${MID} L ${width} ${MID}`);
    dot.setAttribute('cx', xEnd.toFixed(1));

    const a = AMP * ampRef.current;
    if (a < 0.05 || xEnd < 4) {
      played.setAttribute('d', `M 0 ${MID} L ${xEnd.toFixed(1)} ${MID}`);
      return;
    }
    const phase = phaseRef.current;
    const points: string[] = [`M 0 ${MID}`];
    for (let x = 2; x <= xEnd; x += 2) {
      const env = Math.max(0, Math.min(1, x / RAMP, (xEnd - x) / RAMP + 0.15));
      const y = MID + Math.sin((x / WAVELENGTH) * Math.PI * 2 + phase) * a * env;
      points.push(`L ${x.toFixed(0)} ${y.toFixed(2)}`);
    }
    points.push(`L ${xEnd.toFixed(1)} ${MID}`);
    played.setAttribute('d', points.join(' '));
  }, [width]);

  // 播放时柔和推进相位，暂停时弹性阻尼收敛为直线
  useEffect(() => {
    const running = playing && !reducedMotion;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const target = running ? 1 : 0;
      const diff = target - ampRef.current;
      ampRef.current += diff * Math.min(1, dt * 8.5);
      if (Math.abs(target - ampRef.current) < 0.01) ampRef.current = target;
      if (running) phaseRef.current += dt * 3.0;
      draw();
      if (target === 0 && ampRef.current === 0) return;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, reducedMotion, draw]);

  useEffect(() => {
    draw();
  }, [draw, progressMs, durationMs]);

  const ratioAt = (clientX: number) => {
    const el = wrapRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (durationRef.current <= 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const r = ratioAt(e.clientX);
    dragRef.current = r;
    setDragging(true);
    draw();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current === null) return;
    dragRef.current = ratioAt(e.clientX);
    draw();
  };

  const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = dragRef.current;
    if (r === null) return;
    dragRef.current = null;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    const dur = durationRef.current;
    if (dur > 0) onSeek(Math.round(r * dur));
    draw();
  };

  const onKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const dur = durationRef.current;
    if (dur <= 0) return;
    const step = e.shiftKey ? 2000 : 5000;
    const cur = progressRef.current;
    if (e.key === 'ArrowRight') onSeek(Math.min(dur, cur + step));
    else if (e.key === 'ArrowLeft') onSeek(Math.max(0, cur - step));
    else if (e.key === 'Home') onSeek(0);
    else if (e.key === 'End') onSeek(Math.max(0, dur - 1000));
    else return;
    e.preventDefault();
  };

  const style: CSSProperties = { height: HEIGHT };

  return (
    <div
      ref={wrapRef}
      className={`seekbar${dragging ? ' dragging' : ''} ${className}`}
      style={style}
      role="slider"
      tabIndex={0}
      aria-label="播放进度"
      aria-valuemin={0}
      aria-valuemax={durationMs}
      aria-valuenow={progressMs}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onKeyDown={onKeyDown}
    >
      <svg width="100%" height={HEIGHT} viewBox={`0 0 ${Math.max(1, width)} ${HEIGHT}`} aria-hidden="true">
        <path ref={restRef} className="seek-rest" />
        <path ref={playedRef} className="seek-played" />
        <circle ref={dotRef} className="seek-dot" cx="0" cy={MID} r="3.6" />
      </svg>
    </div>
  );
}
