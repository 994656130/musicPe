import { useEffect } from 'react';
import { History } from 'lucide-react';
import { useApp } from '../state/store';
import { EmptyState } from '../components/Cover';
import { TrackRow } from '../components/TrackRow';
import { BackButton } from './BackButton';

export function RecentPage() {
  const app = useApp();
  const { refreshRecent } = app;

  useEffect(() => {
    refreshRecent();
  }, [refreshRecent]);

  const recent = app.recent;

  return (
    <div className="page">
      <div className="page-head">
        <BackButton />
        <h1 className="page-title">最近播放</h1>
        <span className="page-count tnum">{recent.length} 首</span>
      </div>
      {recent.length ? (
        <ul className="track-list">
          {recent.map((track, i) => (
            <TrackRow
              key={`${track.id}-${i}`}
              track={track}
              index={i + 1}
              active={app.currentTrack?.id === track.id}
              liked={app.liked.has(track.id)}
              onPlay={(t) => app.playTrack(t, recent)}
              onNext={app.enqueueNextTrack}
              onLike={app.toggleLike}
            />
          ))}
        </ul>
      ) : (
        <EmptyState text="还没有播放记录" icon={<History size={20} />} />
      )}
    </div>
  );
}
