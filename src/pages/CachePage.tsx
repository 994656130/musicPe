import { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import * as api from '../services/tauri';
import { useApp } from '../state/store';
import type { CacheStats } from '../types/music';
import { BackButton } from './BackButton';
import { formatBytes } from '../utils/format';

export function CachePage() {
  const app = useApp();
  const [stats, setStats] = useState<CacheStats | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.getCacheStats().then(setStats, () => setStats(null));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const clearAll = () => {
    setBusy(true);
    api.clearCache().then(
      () => {
        setBusy(false);
        app.showToast('缓存已清空');
        load();
      },
      () => {
        setBusy(false);
        app.showToast('清空失败');
      },
    );
  };

  const limit = app.settings.cacheLimitMb;

  return (
    <div className="page cache-page">
      <div className="page-head">
        <BackButton />
        <h1 className="page-title">缓存管理</h1>
      </div>

      <div className="cache-card">
        <div className="cache-stat">
          <span className="cache-label">已用空间</span>
          <span className="cache-value tnum">{stats ? formatBytes(stats.sizeBytes) : '—'}</span>
        </div>
        <div className="cache-stat">
          <span className="cache-label">缓存歌曲</span>
          <span className="cache-value tnum">{stats ? `${stats.entryCount} 首` : '—'}</span>
        </div>
      </div>

      <div className="cache-limit">
        <div className="cache-limit-head">
          <span className="cache-label">缓存上限</span>
          <span className="cache-value tnum">{limit} MB</span>
        </div>
        <input
          type="range"
          min={64}
          max={4096}
          step={64}
          value={limit}
          aria-label="缓存上限"
          onChange={(e) => app.patchSettings({ cacheLimitMb: Number(e.target.value) })}
        />
      </div>

      <button type="button" className="pill-btn ghost cache-clear" disabled={busy} onClick={clearAll}>
        清空缓存
      </button>
      {stats && stats.entryCount === 0 && (
        <p className="page-hint">
          <Download size={14} />
          暂无缓存
        </p>
      )}
    </div>
  );
}
