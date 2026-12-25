import { useState } from 'react';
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

function LikedTileIcon() {
  return (
    <span className="like-tile" aria-hidden="true">
      <svg viewBox="0 0 16 16" className="like-tile-heart">
        <path
          d="M8 13.45C7.82 13.45 7.64 13.38 7.5 13.26C5.15 11.2 2.25 8.82 2.25 5.85C2.25 3.92 3.74 2.55 5.52 2.55C6.58 2.55 7.45 3.06 8 3.84C8.55 3.06 9.42 2.55 10.48 2.55C12.26 2.55 13.75 3.92 13.75 5.85C13.75 8.82 10.85 11.2 8.5 13.26C8.36 13.38 8.18 13.45 8 13.45Z"
          stroke="currentColor"
          strokeWidth="1.55"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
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
        <button type="button" className="account-bar min0" onClick={() => app.openDialog('account')}>
          <Cover url={account?.avatarUrl ?? null} className="acc-avatar" iconSize={14} />
          <span className="acc-name ellipsis min0">{account?.nickname ?? '未登录'}</span>
          <span className="acc-dots" aria-label={`网易云${logged.has('netease') ? '已登录' : '未登录'}，QQ音乐${logged.has('qqmusic') ? '已登录' : '未登录'}`}>
            <PlatformDot platform="netease" size={7} dim={!logged.has('netease')} />
            <PlatformDot platform="qqmusic" size={7} dim={!logged.has('qqmusic')} />
          </span>
        </button>
        <button
          type="button"
          className="settings-pill"
          aria-label="设置"
          onClick={() => app.openDialog('settings')}
        >
          <Settings size={16} strokeWidth={1.85} className="settings-gear" />
          <span className="settings-label" aria-hidden="true">设置</span>
        </button>
      </div>
    </aside>
  );
}
