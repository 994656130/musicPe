import { useCallback, useEffect, useMemo, useRef } from 'react';
import { usePalette } from '../hooks/usePalette';
import { fallbackPalette, loadCorsCover, withAlpha } from '../utils/color';

interface Props {
  coverUrl: string | null | undefined;
  seed: string;
  reducedMotion: boolean;
}

const SIZE = 160;

/** 极暗封面提亮为低饱和暮色，避免全黑封面让背景塌陷成死黑 */
function liftDarkHex(hex: string, fallbackHex: string): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return fallbackHex;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return fallbackHex;
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (lum >= 62) return hex;
  if (Math.max(r, g, b) - Math.min(r, g, b) < 12) return fallbackHex;
  const boost = 68 / Math.max(lum, 18);
  const clamp = (n: number) => Math.min(180, Math.round(n * boost + 14));
  return `#${[clamp(r), clamp(g), clamp(b)].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export function FluidCoverCanvas({ coverUrl, seed, reducedMotion }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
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
    const glowA = liftDarkHex(cols[0] ?? '#3b4a66', '#3a4a63');
    const glowB = liftDarkHex(cols[1] ?? '#2a3548', '#2a394e');

    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#12151e';
    ctx.fillRect(0, 0, SIZE, SIZE);

    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth > 0) {
      // 多层真实专辑封面慢速旋转漂移叠加，呈现油画般自然晕染
      const layers = [
        { scale: 1.55, speed: 0.055, ox: 0.14, oy: 0.12, alpha: 0.86, dir: 1 },
        { scale: 1.85, speed: -0.042, ox: -0.18, oy: 0.15, alpha: 0.5, dir: -1 },
        { scale: 1.4, speed: 0.032, ox: 0.1, oy: -0.16, alpha: 0.42, dir: 1 },
      ];
      for (let i = 0; i < layers.length; i++) {
        const l = layers[i];
        ctx.save();
        const dx = SIZE * (0.5 + l.ox * Math.sin(t * 0.18 + i * 2.1));
        const dy = SIZE * (0.5 + l.oy * Math.cos(t * 0.15 + i * 1.7));
        ctx.translate(dx, dy);
        ctx.rotate(t * l.speed + i * 1.1 * l.dir);
        ctx.globalAlpha = l.alpha;
        const dim = SIZE * l.scale;
        ctx.drawImage(img, -dim / 2, -dim / 2, dim, dim);
        ctx.restore();
      }

      // 柔和环境提亮光晕，保证暗黑封面也保持通透层次感
      ctx.globalCompositeOperation = 'screen';
      ctx.globalAlpha = 1;
      const washes = [
        { col: glowA, x: 0.28 + 0.18 * Math.sin(t * 0.13), y: 0.3 + 0.15 * Math.cos(t * 0.11), a: 0.28 },
        { col: glowB, x: 0.72 + 0.16 * Math.cos(t * 0.1), y: 0.68 + 0.16 * Math.sin(t * 0.12), a: 0.24 },
      ];
      for (const w of washes) {
        const g = ctx.createRadialGradient(SIZE * w.x, SIZE * w.y, 0, SIZE * w.x, SIZE * w.y, SIZE * 0.68);
        g.addColorStop(0, withAlpha(w.col, w.a));
        g.addColorStop(1, withAlpha(w.col, 0));
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, SIZE, SIZE);
      }
      ctx.globalCompositeOperation = 'source-over';
      return;
    }

    // 无封面图时以低饱和主色调柔光兜底
    for (let i = 0; i < 4; i++) {
      const phase = i * 1.65 + 0.5;
      const speed = 0.09 + i * 0.015;
      const cx = SIZE * (0.5 + 0.32 * Math.sin(t * speed + phase));
      const cy = SIZE * (0.5 + 0.3 * Math.cos(t * (speed - 0.02) + phase * 1.3));
      const r = SIZE * (0.48 + 0.08 * Math.sin(t * 0.12 + i * 1.8));
      const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      grad.addColorStop(0, withAlpha(cols[i % cols.length], 0.72));
      grad.addColorStop(0.6, withAlpha(cols[i % cols.length], 0.24));
      grad.addColorStop(1, withAlpha(cols[i % cols.length], 0));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, SIZE, SIZE);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    imgRef.current = null;
    if (coverUrl) {
      loadCorsCover(coverUrl).then(
        (img) => {
          if (!alive) return;
          imgRef.current = img;
          drawFrame(timeRef.current);
        },
        () => {},
      );
    }
    return () => {
      alive = false;
    };
  }, [coverUrl, drawFrame]);

  useEffect(() => {
    colorsRef.current = colors;
    drawFrame(timeRef.current);
  }, [colors, drawFrame]);

  // 约 30fps 慢速漂移；减弱动效时静态渲染一帧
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
