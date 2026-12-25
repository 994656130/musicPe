import type { CSSProperties } from 'react';
import { BarChart3, Headphones, Play } from 'lucide-react';
import { useApp } from '../state/store';
import { usePalette } from '../hooks/usePalette';
import { WARM_PALETTE } from '../utils/color';
import { artistNames, greetingFor, heroArtists } from '../utils/format';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { PlaylistCard } from '../components/PlaylistCard';
import { MobileHomeSkeleton } from '../components/Skeletons';

export function MobileHome() {
  const app = useApp();
  const daily = app.feed?.dailyTracks ?? [];
  const listeners = app.feed?.everyoneListening ?? [];
  const playlists = app.feed?.recommendedPlaylists ?? [];
  const charts = app.feed?.charts ?? [];
  const palette = usePalette(daily[0]?.coverUrl ?? null, WARM_PALETTE);

  const greet = `${greetingFor()}${app.nickname ? `，${app.nickname}` : ''}`;
  const dailyStyle = { '--ha': palette[0], '--hb': palette[1], '--hc': palette[2] } as CSSProperties;
  const showSkeleton = app.feedRefreshing || (!app.feed && app.feedLoading);

  if (showSkeleton || !app.feed) {
    return (
      <div className="m-page">
        <h1 className="m-greet">{greet}</h1>
        {showSkeleton ? (
          <MobileHomeSkeleton />
        ) : (
          <EmptyState
            text="登录后查看每日推荐"
            actionLabel="登录账号"
            onAction={() => app.openDialog('account')}
            icon={<Headphones size={22} />}
          />
        )}
      </div>
    );
  }

  return (
    <div className="m-page">
      <h1 className="m-greet">{greet}</h1>
      <div key={app.filter} className="stage-enter">

      <div className="m-duo">
        <button
          type="button"
          className="m-daily"
          style={dailyStyle}
          disabled={!daily.length}
          onClick={() => daily.length && app.playTrack(daily[0], daily)}
        >
          <span className="m-daily-icon">
            <Play size={13} fill="currentColor" />
          </span>
          <span className="m-daily-body min0">
            <span className="m-daily-title">每日推荐</span>
            <span className="m-daily-sub ellipsis">{heroArtists(daily)}</span>
          </span>
        </button>
        <button type="button" className="m-chart" onClick={() => app.navigate({ kind: 'charts' })}>
          <span className="m-chart-icon">
            <BarChart3 size={14} />
          </span>
          <span className="m-daily-body min0">
            <span className="m-daily-title">排行榜</span>
            <span className="m-daily-sub ellipsis">{charts.length ? `${charts.length} 个榜单` : '查看榜单'}</span>
          </span>
        </button>
      </div>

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
    </div>
  );
}
