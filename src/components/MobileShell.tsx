import { Home, Pause, Play, Search, User } from 'lucide-react';
import { useApp, type PageKind } from '../state/store';
import { PageView } from '../pages/PageView';
import { Cover } from './Cover';

type IconComponent = typeof Home;

const NAV: { kind: PageKind; label: string; Icon: IconComponent }[] = [
  { kind: 'home', label: '首页', Icon: Home },
  { kind: 'search', label: '搜索', Icon: Search },
  { kind: 'my', label: '我的', Icon: User },
];

export function MobileShell() {
  const app = useApp();
  const pageKey = `${app.page.kind}:${app.page.rawId ?? ''}`;

  return (
    <div className="m-shell">
      <main className="m-scroll scroll" key={pageKey}>
        <PageView />
      </main>

      <div className="m-dock">
        <nav className="m-nav glass" aria-label="主导航">
          {NAV.map(({ kind, label, Icon }) => (
            <button
              key={kind}
              type="button"
              className={`m-nav-btn${app.page.kind === kind ? ' on' : ''}`}
              aria-current={app.page.kind === kind ? 'page' : undefined}
              onClick={() => app.navigate({ kind })}
            >
              <Icon size={19} strokeWidth={1.9} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
        <MiniPlayer />
      </div>
    </div>
  );
}

function MiniPlayer() {
  const app = useApp();
  const track = app.currentTrack;
  if (!track) return null;
  const cover = app.payload?.resolvedTrack?.coverUrl ?? track.coverUrl;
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
          <Cover url={cover} className="m-mini-cover" iconSize={13} />
        </div>
        <span className="m-mini-title ellipsis">{track.title}</span>
      </button>
      <button
        type="button"
        className="m-mini-play"
        aria-label={app.isPlaying ? '暂停' : '播放'}
        onClick={app.togglePlay}
      >
        {app.isPlaying ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
      </button>
    </div>
  );
}
