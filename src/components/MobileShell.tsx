import { useEffect } from 'react';
import { Home, Pause, Play, Search, SkipForward, User } from 'lucide-react';
import { useApp, type PageKind } from '../state/store';
import { PageView } from '../pages/PageView';
import { Cover } from './Cover';
import { artistNames } from '../utils/format';
import * as api from '../services/tauri';

type IconComponent = typeof Home;

const NAV: { kind: PageKind; label: string; Icon: IconComponent }[] = [
  { kind: 'home', label: '首页', Icon: Home },
  { kind: 'search', label: '搜索', Icon: Search },
  { kind: 'my', label: '我的', Icon: User },
];

export function MobileShell() {
  const app = useApp();
  const pageKey = `${app.page.kind}:${app.page.rawId ?? ''}`;
  const activeIdx =
    app.page.kind === 'home' || app.page.kind === 'charts'
      ? 0
      : app.page.kind === 'search'
        ? 1
        : app.page.kind === 'my' || app.page.kind === 'recent' || app.page.kind === 'cache'
          ? 2
          : -1;

  useEffect(() => {
    void api.nativeSetStatusBarStyle(app.immersive);
    return () => {
      void api.nativeSetStatusBarStyle(false);
    };
  }, [app.immersive]);

  return (
    <div className="m-shell">
      <main className="m-scroll scroll" key={pageKey}>
        <PageView />
      </main>

      <div className="m-dock-stack">
        {app.currentTrack && <MiniPlayer />}
        <nav className="m-tabbar" aria-label="主导航">
          <span
            className="m-tab-thumb"
            aria-hidden="true"
            style={{
              opacity: activeIdx >= 0 ? 1 : 0,
              transform: `translate3d(${Math.max(0, activeIdx) * 100}%, 0, 0)`,
            }}
          />
          {NAV.map(({ kind, label, Icon }, idx) => {
            const active = activeIdx === idx;
            return (
              <button
                key={kind}
                type="button"
                className={`m-tab${active ? ' on' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => app.navigate({ kind })}
              >
                <Icon size={18} strokeWidth={active ? 2.2 : 1.8} />
                <span className="m-tab-label">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

function MiniPlayer() {
  const app = useApp();
  const track = app.currentTrack;
  if (!track) return null;
  const resolved = app.payload?.resolvedTrack ?? track;
  const cover = resolved.coverUrl ?? track.coverUrl;
  const pct =
    app.durationMs > 0
      ? Math.min(100, Math.max(0, (app.currentTimeMs / app.durationMs) * 100))
      : 0;

  return (
    <div className="m-mini glass" data-player-capsule>
      <button
        type="button"
        className="m-mini-main min0"
        onClick={(e) => {
          const cap = e.currentTarget.closest<HTMLElement>('[data-player-capsule]');
          const cov = e.currentTarget.querySelector<HTMLElement>('[data-player-cover]');
          app.openImmersiveFrom(cap, cov);
        }}
      >
        <div data-player-cover>
          <Cover url={cover} className="m-mini-cover" iconSize={16} />
        </div>
        <div className="m-mini-info min0">
          <span className="m-mini-title ellipsis">{track.title}</span>
          <span className="m-mini-artist ellipsis">{artistNames(resolved)}</span>
        </div>
      </button>
      <div className="m-mini-ctrls">
        <button
          type="button"
          className="m-mini-btn"
          aria-label={app.isPlaying ? '暂停' : '播放'}
          onClick={app.togglePlay}
        >
          {app.isPlaying ? (
            <Pause size={16} fill="currentColor" />
          ) : (
            <Play size={16} fill="currentColor" className="m-mini-play-glyph" />
          )}
        </button>
        <button type="button" className="m-mini-btn" aria-label="下一首" onClick={app.next}>
          <SkipForward size={16} fill="currentColor" />
        </button>
      </div>
      <div className="m-mini-progress" aria-hidden="true">
        <span className="m-mini-progress-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}
