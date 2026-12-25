import { useCallback, useEffect, useMemo, useRef } from 'react';
import { usePalette } from '../hooks/usePalette';
import { fallbackPalette, withAlpha } from '../utils/color';

interface Props {
  coverUrl: string | null | undefined;
  seed: string;
  reducedMotion: boolean;
}

const SIZE = 128;

export function FluidCoverCanvas({ coverUrl, seed, reducedMotion }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const timeRef = useRef(0);

  const fallback = useMemo(() => fallbackPalette(seed), [seed]);
  const colors = usePalette(coverUrl, fallback);
  const colorsRef = useRef(colors);

  const drawFrame = useCallback((t: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = ctxRef.current ?? (ctxRef.current = canvas.getContext('2d'));
    if (!ctx) return;
    const cols = colorsRef.current;

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = cols[0];
    ctx.fillRect(0, 0, SIZE, SIZE);

    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const phase = i * 1.7 + 0.6;
      const speed = 0.09 + i * 0.012;
      const cx = SIZE * (0.5 + 0.34 * Math.sin(t * speed + phase));
      const cy = SIZE * (0.5 + 0.32 * Math.cos(t * (speed - 0.02) + phase * 1.31));
      const r = SIZE * (0.44 + 0.07 * Math.sin(t * 0.13 + i * 1.9));
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, withAlpha(cols[i], 0.86));
      grad.addColorStop(0.55, withAlpha(cols[i], 0.35));
      grad.addColorStop(1, withAlpha(cols[i], 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, SIZE, SIZE);
    }
    ctx.globalCompositeOperation = 'source-over';
  }, []);

  useEffect(() => {
    colorsRef.current = colors;
    drawFrame(timeRef.current);
  }, [colors, drawFrame]);

  // 约 30fps 漂移；减弱动效时静态渲染一帧
  useEffect(() => {
    if (reducedMotion) {
      drawFrame(timeRef.current);
      return;
    }
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      acc += (now - last) / 1000;
      last = now;
      if (acc < 1 / 30) return;
      timeRef.current += acc;
      acc = 0;
      drawFrame(timeRef.current);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion, drawFrame]);

  return (
    <div className="fluid-bg" aria-hidden="true">
      <canvas ref={canvasRef} width={SIZE} height={SIZE} className="fluid-canvas" />
      <div className="fluid-veil" />
    </div>
  );
}
