import { useId, useState } from 'react';
import {
  BarChart3,
  ChevronDown,
  Download,
  History,
  Home,
  RefreshCw,
  Search,
  Settings,
} from 'lucide-react';
import { useApp, type PageKind } from '../state/store';
import { Cover, PlatformDot } from './Cover';
import { SegmentedControl } from './SegmentedControl';
import { SidebarPlaylistsSkeleton } from './Skeletons';
import { WindowDots } from './WindowDots';

type IconComponent = typeof Home;

const NAV: { kind: PageKind; label: string; Icon: IconComponent }[] = [
  { kind: 'home', label: '首页', Icon: Home },
  { kind: 'search', label: '搜索', Icon: Search },
  { kind: 'charts', label: '排行榜', Icon: BarChart3 },
  { kind: 'recent', label: '最近播放', Icon: History },
  { kind: 'cache', label: '缓存管理', Icon: Download },
];

const FILTERS = [
  { key: 'all', label: '全部' },
  { key: 'netease', label: '网易云' },
  { key: 'qqmusic', label: 'QQ音乐' },
] as const;

const HEART_PATH =
  'M12 8.95C13.05 7.25 15.85 7.15 17.15 8.65C18.45 10.15 18.2 12.65 16.55 14.3C15.15 15.7 13.15 17.05 12.35 17.65C12.14 17.8 11.86 17.8 11.65 17.65C10.85 17.05 8.85 15.7 7.45 14.3C5.8 12.65 5.55 10.15 6.85 8.65C8.15 7.15 10.95 7.25 12 8.95Z';

function LikedTileIcon() {
  const uid = useId();
  const bgId = `${uid}-bg`;
  const rimId = `${uid}-rim`;
  const auraId = `${uid}-aura`;
  const heartId = `${uid}-heart`;

  return (
    <span className="like-tile" aria-hidden="true">
      <svg viewBox="0 0 24 24" className="like-tile-svg">
        <defs>
          <linearGradient id={bgId} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="56%" stopColor="#fff1f4" />
            <stop offset="100%" stopColor="#ffdfe7" />
          </linearGradient>
          <linearGradient id={rimId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.96" />
            <stop offset="45%" stopColor="#f43f5e" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#e11d48" stopOpacity="0.24" />
          </linearGradient>
          <radialGradient id={auraId} cx="50%" cy="56%" r="48%">
            <stop offset="0%" stopColor="#fb7185" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#fb7185" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={heartId} x1="0.18" y1="0.12" x2="0.86" y2="0.94">
            <stop offset="0%" stopColor="#ff7392" />
            <stop offset="46%" stopColor="#f43f5e" />
            <stop offset="100%" stopColor="#c81040" />
          </linearGradient>
        </defs>
        <rect x="0.6" y="0.6" width="22.8" height="22.8" rx="6.6" fill={`url(#${bgId})`} stroke={`url(#${rimId})`} strokeWidth="1" />
        <circle cx="12" cy="13.4" r="7.4" fill={`url(#${auraId})`} />
        <g className="like-tile-heart">
          <path d={HEART_PATH} transform="translate(0 0.9)" fill="#be123c" fillOpacity="0.18" />
          <path d={HEART_PATH} fill={`url(#${heartId})`} />
          <path
            d="M8.55 9.45C9.05 8.78 9.95 8.66 10.58 9.1"
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.54"
            strokeWidth="0.95"
            strokeLinecap="round"
          />
        </g>
      </svg>
    </span>
  );
}

export function Sidebar() {
  const app = useApp();
  const [openPlaylists, setOpenPlaylists] = useState(true);
  const [openFavs, setOpenFavs] = useState(true);

  const account = app.accounts.find((a) => a.isLoggedIn);
  const logged = new Set(app.accounts.filter((a) => a.isLoggedIn).map((a) => a.platform));
  const favs = (app.feed?.recommendedPlaylists ?? []).slice(0, 6);
  const likedList = [...app.liked.values()];

  const playLiked = () => {
    if (!likedList.length) {
      app.showToast('还没有喜欢的歌曲');
      return;
    }
    app.playTrack(likedList[0], likedList);
  };

  return (
    <aside className="sidebar">
      <div className="side-top" data-tauri-drag-region>
        <WindowDots />
      </div>

      <SegmentedControl
        options={FILTERS}
        value={app.filter}
        onChange={app.setFilter}
        ariaLabel="数据源"
      />

      <nav className="side-nav">
        {NAV.some((item) => item.kind === app.page.kind) && (
          <div
            className="nav-indicator"
            style={{
              transform: `translateY(${NAV.findIndex((item) => item.kind === app.page.kind) * 38}px)`,
            }}
            aria-hidden="true"
          />
        )}
        {NAV.map(({ kind, label, Icon }) => (
          <button
            key={kind}
            type="button"
            className={`nav-item${app.page.kind === kind ? ' on' : ''}`}
            onClick={() => app.navigate({ kind })}
          >
            <Icon size={17} strokeWidth={1.85} />
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <div className="side-scroll scroll">
        <section className="side-group">
          <div className="side-head">
            <button type="button" className="side-title" onClick={() => setOpenPlaylists((v) => !v)}>
              <span>我的歌单</span>
              <ChevronDown size={13} className={openPlaylists ? '' : 'rot'} />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="刷新歌单"
              title="刷新歌单"
              onClick={app.refreshPlaylists}
            >
              <RefreshCw size={13} />
            </button>
          </div>
          {openPlaylists && (
            <>
              <button type="button" className="side-item like-entry" onClick={playLiked}>
                <LikedTileIcon />
                <span className="ellipsis">我喜欢</span>
              </button>
              <ul className="side-list">
                {app.playlists.map((pl) => (
                  <li key={pl.id}>
                    <button
                      type="button"
                      className="side-item"
                      onClick={() => app.navigate({ kind: 'playlist', platform: pl.platform, rawId: pl.rawId })}
                    >
                      <PlatformDot platform={pl.platform} size={6} />
                      <span className="ellipsis">{pl.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {(favs.length > 0 || app.feedLoading) && (
          <section className="side-group">
            <div className="side-head">
              <button type="button" className="side-title" onClick={() => setOpenFavs((v) => !v)}>
                <span>精选歌单</span>
                <ChevronDown size={13} className={openFavs ? '' : 'rot'} />
              </button>
            </div>
            {openFavs &&
              (favs.length > 0 && !app.feedRefreshing ? (
                <ul key={app.filter} className="side-list stage-enter">
                  {favs.map((pl) => (
                    <li key={pl.id}>
                      <button
                        type="button"
                        className="side-item side-pl"
                        onClick={() => app.navigate({ kind: 'playlist', platform: pl.platform, rawId: pl.rawId })}
                      >
                        <Cover url={pl.coverUrl} className="side-thumb" iconSize={12} />
                        <span className="ellipsis">{pl.name}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <SidebarPlaylistsSkeleton count={5} />
              ))}
          </section>
        )}
      </div>

      <div className="side-foot">
        <button type="button" className="nav-item" onClick={() => app.openDialog('settings')}>
          <Settings size={17} strokeWidth={1.9} />
          <span>设置</span>
        </button>
        <button type="button" className="account-bar" onClick={() => app.openDialog('account')}>
          <Cover url={account?.avatarUrl ?? null} className="acc-avatar" iconSize={14} />
          <span className="acc-name ellipsis min0">{account?.nickname ?? '未登录'}</span>
          <span className="acc-dots" aria-label={`网易云${logged.has('netease') ? '已登录' : '未登录'}，QQ音乐${logged.has('qqmusic') ? '已登录' : '未登录'}`}>
            <PlatformDot platform="netease" size={7} dim={!logged.has('netease')} />
            <PlatformDot platform="qqmusic" size={7} dim={!logged.has('qqmusic')} />
          </span>
        </button>
      </div>
    </aside>
  );
}
