import { useEffect, useState } from 'react';
import { extractPalette } from '../utils/color';

/** 从封面提取 4 色主色，失败时返回传入的兜底调色板。 */
export function usePalette(url: string | null | undefined, fallback: string[]): string[] {
  const [palette, setPalette] = useState(fallback);
  const key = fallback.join();

  useEffect(() => {
    setPalette(fallback);
    if (!url) return;
    let alive = true;
    void extractPalette(url, fallback).then((p) => {
      if (alive) setPalette(p);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, key]);

  return palette;
}
