import { getCoverProxyUrl } from '../services/tauri';

const PALETTES: string[][] = [
  ['#24354f', '#36557d', '#547aa8', '#152033'],
  ['#5a4641', '#8b6f66', '#a88f84', '#382a26'],
  ['#372c4e', '#584478', '#7d65a3', '#1f182e'],
  ['#1d4547', '#2f6b6e', '#4f9294', '#122c2e'],
  ['#5c3a2b', '#8d5b42', '#b68162', '#331f17'],
];

export const WARM_PALETTE = ['#53433f', '#896f66', '#a68d82', '#372a27'];

export function fallbackPalette(seed: string): string[] {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return PALETTES[h % PALETTES.length];
}

export function withAlpha(hex: string, alpha: number): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const cache = new Map<string, string[]>();

export async function loadCorsCover(url: string): Promise<HTMLImageElement> {
  const src = await getCoverProxyUrl(url);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image'));
    img.src = src;
  });
}

export async function extractPalette(url: string | null | undefined, fallback: string[]): Promise<string[]> {
  if (!url) return fallback;
  const hit = cache.get(url);
  if (hit) return hit;
  try {
    const img = await loadCorsCover(url);
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return fallback;
    ctx.drawImage(img, 0, 0, 32, 32);
    const { data } = ctx.getImageData(0, 0, 32, 32);
    const buckets = new Map<number, { r: number; g: number; b: number; n: number }>();
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      if (data[i + 3] < 128) continue;
      const lum = (r * 0.299 + g * 0.587 + b * 0.114) / 255;
      if (lum < 0.08 || lum > 0.94) continue;
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5);
      const cur = buckets.get(key);
      if (cur) {
        cur.r += r;
        cur.g += g;
        cur.b += b;
        cur.n += 1;
      } else {
        buckets.set(key, { r, g, b, n: 1 });
      }
    }
    const top = [...buckets.values()]
      .sort((x, y) => y.n - x.n)
      .slice(0, 4)
      .map((c) => {
        const ch = [c.r / c.n, c.g / c.n, c.b / c.n].map((v) =>
          Math.round(v).toString(16).padStart(2, '0'),
        );
        return `#${ch.join('')}`;
      });
    if (!top.length) return fallback;
    const palette = fallback.map((f, i) => top[i] ?? top[i % top.length] ?? f);
    if (cache.size < 80) cache.set(url, palette);
    return palette;
  } catch {
    return fallback;
  }
}
