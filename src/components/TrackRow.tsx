import { Heart, ListPlus } from 'lucide-react';
import type { Track } from '../types/music';
import { Cover, PlatformDot } from './Cover';
import { artistNames, formatTime } from '../utils/format';

interface Props {
  track: Track;
  index: number;
  active: boolean;
  liked: boolean;
  onPlay: (track: Track) => void;
  onNext: (track: Track) => void;
  onLike: (track: Track) => void;
}

export function TrackRow({ track, index, active, liked, onPlay, onNext, onLike }: Props) {
  return (
    <li className={`track-row${active ? ' active' : ''}`}>
      <span className="track-idx tnum">{index}</span>
      <button type="button" className="track-press" onClick={() => onPlay(track)}>
        <Cover url={track.coverUrl} className="track-cover" iconSize={16} />
        <span className="track-text min0">
          <span className="track-title ellipsis">{track.title}</span>
          <span className="track-sub ellipsis">
            <PlatformDot platform={track.platform} size={5} />
            <span className="ellipsis">{artistNames(track)}</span>
          </span>
        </span>
      </button>
      <span className="track-dur tnum">{formatTime(track.durationMs)}</span>
      <div className="track-acts">
        <button
          type="button"
          className="icon-btn sm"
          aria-label="下一首播放"
          title="下一首播放"
          onClick={() => onNext(track)}
        >
          <ListPlus size={15} />
        </button>
        <button
          type="button"
          className={`icon-btn sm${liked ? ' liked' : ''}`}
          aria-label={liked ? '取消喜欢' : '喜欢'}
          onClick={() => onLike(track)}
        >
          <Heart size={15} className={liked ? 'liked' : ''} />
        </button>
      </div>
    </li>
  );
}
