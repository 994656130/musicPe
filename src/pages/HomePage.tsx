import { useEffect, useState, type CSSProperties } from 'react';
import { ChevronLeft, ChevronRight, Headphones, Heart, Play, RefreshCw } from 'lucide-react';
import { useApp } from '../state/store';
import { useIsMobile } from '../hooks/useMediaQuery';
import { usePalette } from '../hooks/usePalette';
import { WARM_PALETTE } from '../utils/color';
import { artistNames, formatDateLabel, greetingFor, heroArtists } from '../utils/format';
import type { Track } from '../types/music';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { HorizontalShelf } from '../components/HorizontalShelf';
import { PlaylistCard } from '../components/PlaylistCard';
import { HomeSkeleton } from '../components/Skeletons';
import { MobileHome } from './MobileHome';

export function HomePage() {
  const isMobile = useIsMobile();
  return isMobile ? <MobileHome /> : <DesktopHome />;
}

function DesktopHome() {
  const app = useApp();
  const [page, setPage] = useState(0);

  useEffect(() => {
    setPage(0);
  }, [app.filter]);

  const daily = app.feed?.dailyTracks ?? [];
  const listeners = app.feed?.everyoneListening ?? [];
  const heroTracks = daily.length > 0 ? daily : listeners;
  const heroTitle = daily.length > 0 ? '每日推荐' : '今日精选';
  const palette = usePalette(heroTracks[0]?.coverUrl ?? null, WARM_PALETTE);
  const playlists = app.feed?.recommendedPlaylists ?? [];
  const pageCount = Math.max(1, Math.ceil(listeners.length / 6));
  const pageIndex = Math.min(page, pageCount - 1);
  const visible = listeners.slice(pageIndex * 6, pageIndex * 6 + 6);

  const greet = `${greetingFor()}${app.nickname ? `，${app.nickname}` : ''}`;

  const heroStyle = {
    '--ha': palette[0],
    '--hb': palette[1],
    '--hc': palette[2],
  } as CSSProperties;

  const playDaily = () => {
    if (heroTracks.length) app.playTrack(heroTracks[0], heroTracks);
  };

  const showSkeleton = app.feedRefreshing || (!app.feed && app.feedLoading);

  return (
    <div className="page home">
      <div className="home-head">
        <h1 className="greeting">{greet}</h1>
        <button type="button" className="icon-btn" aria-label="换一批" title="换一批" onClick={app.reloadFeed}>
          <RefreshCw size={17} className={app.feedLoading ? 'spin' : ''} />
        </button>
      </div>

      {showSkeleton ? (
        <HomeSkeleton />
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
            <section className="hero" style={heroStyle}>
              {heroTracks[0]?.coverUrl && (
                <div className="hero-bg" aria-hidden="true">
                  <img src={heroTracks[0].coverUrl} alt="" className="hero-bg-img" draggable={false} />
                </div>
              )}
              <div className="hero-left min0">
                <div className="hero-title-row">
                  <h2>{heroTitle}</h2>
                  <span className="date-pill">{formatDateLabel()}</span>
                </div>
                <p className="hero-artists ellipsis">{heroArtists(heroTracks)}</p>
                <button type="button" className="hero-play" onClick={playDaily}>
                  <Play size={12} fill="currentColor" />
                  播放
                </button>
              </div>
              <div className="hero-art" aria-hidden="true">
                <div className="hero-vinyl" />
                <div className="hero-covers">
                  {heroTracks[1] && <Cover url={heroTracks[1].coverUrl} className="hero-cover c2" iconSize={20} />}
                  {heroTracks[0] && <Cover url={heroTracks[0].coverUrl} className="hero-cover c1" iconSize={20} />}
                </div>
              </div>
            </section>
          )}

          {listeners.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2>大家都在听</h2>
                <div className="pager">
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label="上一页"
                    disabled={pageIndex <= 0}
                    onClick={() => setPage(pageIndex - 1)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn sm"
                    aria-label="下一页"
                    disabled={pageIndex >= pageCount - 1}
                    onClick={() => setPage(pageIndex + 1)}
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
              <div className="listen-grid">
                {visible.map((track: Track, i) => (
                  <div key={`${track.id}-${i}`} className="listen-item">
                    <button
                      type="button"
                      className="listen-press"
                      aria-label={`播放 ${track.title}`}
                      onClick={() => app.playTrack(track, listeners)}
                    >
                      <Cover url={track.coverUrl} className="listen-cover" iconSize={18} />
                      <span className="listen-play">
                        <Play size={15} fill="currentColor" />
                      </span>
                    </button>
                    <div className="listen-text min0">
                      <div className="listen-title ellipsis">{track.title}</div>
                      <div className="listen-artist ellipsis">
                        <PlatformDot platform={track.platform} size={5} />
                        <span className="ellipsis">{artistNames(track)}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`icon-btn sm listen-like${app.liked.has(track.id) ? ' is-liked' : ''}`}
                      aria-label={app.liked.has(track.id) ? '取消喜欢' : '喜欢'}
                      onClick={() => app.toggleLike(track)}
                    >
                      <Heart size={14} className={app.liked.has(track.id) ? 'liked' : ''} />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}

          {playlists.length > 0 && (
            <HorizontalShelf
              title="今日为你推荐"
              itemCount={playlists.length}
              resetKey={app.filter}
              reducedMotion={app.reducedMotion}
            >
              {playlists.map((pl) => (
                <PlaylistCard
                  key={pl.id}
                  playlist={pl}
                  onOpen={(p) => app.navigate({ kind: 'playlist', platform: p.platform, rawId: p.rawId })}
                />
              ))}
            </HorizontalShelf>
          )}
        </div>
      )}
    </div>
  );
}
