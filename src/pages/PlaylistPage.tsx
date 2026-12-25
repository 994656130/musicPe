import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import * as api from '../services/tauri';
import { useApp } from '../state/store';
import type { Platform, Playlist, Track } from '../types/music';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { PlaylistSkeleton } from '../components/Skeletons';
import { TrackRow } from '../components/TrackRow';
import { formatCount, platformName } from '../utils/format';
import { BackButton } from './BackButton';

const playlistCache = new Map<string, [Playlist, Track[]]>();

function rememberPlaylist(key: string, value: [Playlist, Track[]]) {
  if (playlistCache.has(key)) playlistCache.delete(key);
  playlistCache.set(key, value);
  if (playlistCache.size > 16) {
    const oldest = playlistCache.keys().next().value;
    if (oldest) playlistCache.delete(oldest);
  }
}

export function PlaylistPage({ platform, rawId }: { platform: Platform; rawId: string }) {
  const app = useApp();
  const cacheKey = `${platform}:${rawId}`;
  const [data, setData] = useState<[Playlist, Track[]] | null>(() => playlistCache.get(cacheKey) ?? null);
  const [loading, setLoading] = useState(() => !playlistCache.has(cacheKey));

  useEffect(() => {
    const cached = playlistCache.get(cacheKey);
    if (cached) {
      setData(cached);
      setLoading(false);
      return;
    }
    let alive = true;
    setLoading(true);
    setData(null);
    api.getPlaylistDetail(platform, rawId).then(
      (d) => {
        rememberPlaylist(cacheKey, d);
        if (!alive) return;
        setData(d);
        setLoading(false);
      },
      () => {
        if (alive) setLoading(false);
      },
    );
    return () => {
      alive = false;
    };
  }, [cacheKey, platform, rawId]);

  if (loading) {
    return (
      <div className="page">
        <div className="page-head">
          <BackButton />
        </div>
        <PlaylistSkeleton />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page">
        <div className="page-head">
          <BackButton />
        </div>
        <EmptyState text="歌单加载失败" />
      </div>
    );
  }

  const [playlist, tracks] = data;

  return (
    <div className="page playlist-page">
      <div className="page-head">
        <BackButton />
      </div>

      <div key={cacheKey} className="stage-enter">
        <header className="pl-head">
          <Cover url={playlist.coverUrl} className="pl-head-cover" iconSize={36} />
          <div className="pl-head-text min0">
            <h1 className="pl-head-title clamp2">{playlist.name}</h1>
            <p className="pl-head-meta ellipsis">
              <PlatformDot platform={playlist.platform} size={6} />
              <span className="ellipsis">
                {playlist.creator || '未知'} · {platformName(playlist.platform)} · {playlist.trackCount} 首
              </span>
            </p>
            {playlist.description && <p className="pl-head-desc clamp2">{playlist.description}</p>}
            <div className="pl-head-actions">
              <button
                type="button"
                className="pill-btn"
                disabled={!tracks.length}
                onClick={() => tracks.length && app.playTrack(tracks[0], tracks)}
              >
                <Play size={12} fill="currentColor" />
                播放全部
              </button>
              {playlist.playCount > 0 && (
                <span className="pl-head-count tnum">{formatCount(playlist.playCount)} 次播放</span>
              )}
            </div>
          </div>
        </header>

        {tracks.length ? (
          <ul className="track-list">
            {tracks.map((track, i) => (
              <TrackRow
                key={`${track.id}-${i}`}
                track={track}
                index={i + 1}
                active={app.currentTrack?.id === track.id}
                liked={app.liked.has(track.id)}
                onPlay={(t) => app.playTrack(t, tracks)}
                onNext={app.enqueueNextTrack}
                onLike={app.toggleLike}
              />
            ))}
          </ul>
        ) : (
          <EmptyState text="歌单里还没有歌曲" />
        )}
      </div>
    </div>
  );
}
