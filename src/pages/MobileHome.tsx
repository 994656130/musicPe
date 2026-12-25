import type { CSSProperties } from 'react';
import { BarChart3, ChevronRight, Headphones, Play, RefreshCw } from 'lucide-react';
import { useApp, type Filter } from '../state/store';
import { SegmentedControl } from '../components/SegmentedControl';
import { usePalette } from '../hooks/usePalette';
import { WARM_PALETTE } from '../utils/color';
import { artistNames, formatDateLabel, greetingFor, heroArtists } from '../utils/format';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';
import { MobileHomeSkeleton } from '../components/Skeletons';

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'netease', label: '网易云' },
  { key: 'qqmusic', label: 'QQ音乐' },
];

export function MobileHome() {
  const app = useApp();
  const daily = app.feed?.dailyTracks ?? [];
  const listeners = app.feed?.everyoneListening ?? [];
  const playlists = app.feed?.recommendedPlaylists ?? [];
  const charts = app.feed?.charts ?? [];
  const heroTracks = daily.length > 0 ? daily : listeners;
  const heroTitle = daily.length > 0 ? '每日推荐' : '今日精选';
  const palette = usePalette(heroTracks[0]?.coverUrl ?? null, WARM_PALETTE);

  const greet = `${greetingFor()}${app.nickname ? `，${app.nickname}` : ''}`;
  const heroStyle = { '--ha': palette[0], '--hb': palette[1], '--hc': palette[2] } as CSSProperties;
  const showSkeleton = app.feedRefreshing || (!app.feed && app.feedLoading);

  return (
    <div className="m-page">
      <div className="m-home-head">
        <h1 className="m-greet">{greet}</h1>
        <button type="button" className="icon-btn" aria-label="换一批" onClick={app.reloadFeed}>
          <RefreshCw size={17} className={app.feedLoading ? 'spin' : ''} />
        </button>
      </div>

      <div className="m-home-seg">
        <SegmentedControl options={FILTERS} value={app.filter} onChange={app.setFilter} ariaLabel="平台筛选" />
      </div>

      {showSkeleton ? (
        <MobileHomeSkeleton />
      ) : !app.feed ? (
        <EmptyState
          text="登录后查看每日推荐"
          actionLabel="登录账号"
          onAction={() => app.openDialog('account')}
          icon={<Headphones size={22} />}
        />
      ) : (
        <div key={app.filter} className="stage-enter">
          {heroTracks.length > 0 && (
            <section className="m-hero" style={heroStyle}>
              {heroTracks[0]?.coverUrl && (
                <div className="m-hero-bg" aria-hidden="true">
                  <img src={heroTracks[0].coverUrl} alt="" className="m-hero-bg-img" draggable={false} />
                </div>
              )}
              <div className="m-hero-body min0">
                <div className="m-hero-title-row">
                  <h2 className="m-hero-title">{heroTitle}</h2>
                  <span className="m-hero-date">{formatDateLabel()}</span>
                </div>
                <p className="m-hero-sub ellipsis">{heroArtists(heroTracks)}</p>
                <button
                  type="button"
                  className="m-hero-play"
                  onClick={() => app.playTrack(heroTracks[0], heroTracks)}
                >
                  <Play size={12} fill="currentColor" />
                  播放
                </button>
              </div>
              <div className="m-hero-art" aria-hidden="true">
                <div className="m-hero-vinyl" />
                <div className="m-hero-covers">
                  {heroTracks[1] && <Cover url={heroTracks[1].coverUrl} className="m-hero-cover c2" iconSize={16} />}
                  {heroTracks[0] && <Cover url={heroTracks[0].coverUrl} className="m-hero-cover c1" iconSize={16} />}
                </div>
              </div>
            </section>
          )}

          <button type="button" className="m-chart-bar" onClick={() => app.navigate({ kind: 'charts' })}>
            <span className="m-chart-badge">
              <BarChart3 size={15} />
            </span>
            <span className="m-chart-text min0">
              <span className="m-chart-title">排行榜</span>
              <span className="m-chart-sub ellipsis">{charts.length ? `${charts.length} 个榜单` : '查看榜单'}</span>
            </span>
            <ChevronRight size={16} className="m-chart-arrow" />
          </button>

          {listeners.length > 0 && (
            <section className="m-section">
              <h2 className="m-h2">大家都在听</h2>
              <div className="m-listen-row scroll-x">
                {listeners.map((track, i) => (
                  <button
                    key={`${track.id}-${i}`}
                    type="button"
                    className="m-listen-card"
                    onClick={() => app.playTrack(track, listeners)}
                  >
                    <Cover url={track.coverUrl} className="m-listen-cover" iconSize={22} />
                    <span className="m-listen-title ellipsis">{track.title}</span>
                    <span className="m-listen-artist ellipsis">
                      <PlatformDot platform={track.platform} size={5} />
                      <span className="ellipsis">{artistNames(track)}</span>
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {playlists.length > 0 && (
            <section className="m-section">
              <h2 className="m-h2">推荐歌单</h2>
              <div className="m-pl-grid">
                {playlists.map((pl) => (
                  <PlaylistCard
                    key={pl.id}
                    playlist={pl}
                    onOpen={(p) => app.navigate({ kind: 'playlist', platform: p.platform, rawId: p.rawId })}
                  />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
