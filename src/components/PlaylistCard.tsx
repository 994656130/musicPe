import { Play } from 'lucide-react';
import type { Playlist } from '../types/music';
import { Cover } from './Cover';
import { formatCount } from '../utils/format';

export function PlaylistCard({ playlist, onOpen }: { playlist: Playlist; onOpen: (p: Playlist) => void }) {
  return (
    <button type="button" className="pl-card" onClick={() => onOpen(playlist)}>
      <div className="pl-cover">
        <Cover url={playlist.coverUrl} className="pl-img" iconSize={28} />
        {playlist.playCount > 0 && (
          <span className="pl-badge tnum">
            <Play size={9} fill="currentColor" />
            {formatCount(playlist.playCount)}
          </span>
        )}
        <span className="pl-hover-play" aria-hidden="true">
          <Play size={14} fill="currentColor" />
        </span>
      </div>
      <span className="pl-name clamp2">{playlist.name}</span>
    </button>
  );
}
