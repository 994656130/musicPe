import { useEffect, useState } from 'react';
import { Play } from 'lucide-react';
import * as api from '../services/tauri';
import { useApp } from '../state/store';
import type { Platform, Playlist, Track } from '../types/music';
import { Cover, EmptyState, PlatformDot } from '../components/Cover';
import { TrackRow } from '../components/TrackRow';
import { formatCount, platformName } from '../utils/format';
import { BackButton } from './BackButton';

export function PlaylistPage({ platform, rawId }: { platform: Platform; rawId: string }) {
  const app = useApp();
  const [data, setData] = useState<[Playlist, Track[]] | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setData(null);
    api.getPlaylistDetail(platform, rawId).then(
      (d) => {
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
  }, [platform, rawId]);

  if (loading) {
    return (
      <div className="page">
        <div className="page-head">
          <BackButton />
        </div>
        <p className="page-hint">正在加载</p>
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
  );
}
