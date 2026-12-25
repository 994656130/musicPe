import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Pause, Play, X } from 'lucide-react';
import type { QueueState } from '../types/music';
import { Cover, PlatformDot } from './Cover';
import { artistNames, formatTime } from '../utils/format';

interface Props {
  queue: QueueState;
  isPlaying: boolean;
  onPlay: (index: number) => void;
  onRemove: (index: number) => void;
  onReorder: (from: number, to: number) => void;
}

export function QueueList({ queue, isPlaying, onPlay, onRemove, onReorder }: Props) {
  const listRef = useRef<HTMLUListElement>(null);
  const dragRef = useRef<{ from: number; to: number } | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);

  const startDrag = (e: ReactPointerEvent<HTMLButtonElement>, index: number) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { from: index, to: index };
    setDrag({ from: index, to: index });
  };

  const moveDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    const rows = listRef.current?.children;
    if (!d || !rows) return;
    for (let i = 0; i < rows.length; i++) {
      const rect = rows[i].getBoundingClientRect();
      if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
        if (d.to !== i) {
          d.to = i;
          setDrag({ from: d.from, to: i });
        }
        break;
      }
    }
  };

  const endDrag = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const d = dragRef.current;
    dragRef.current = null;
    setDrag(null);
    if (!d) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (d.from !== d.to) onReorder(d.from, d.to);
  };

  return (
    <ul ref={listRef} className={`queue-list${drag ? ' dragging' : ''}`}>
      {queue.items.map((track, i) => {
        const current = i === queue.currentIndex;
        const isDragged = drag?.from === i;
        const isTarget = drag !== null && drag.to === i && drag.from !== i;
        const shiftUp = drag !== null && drag.from < drag.to && i > drag.from && i <= drag.to;
        const shiftDown = drag !== null && drag.from > drag.to && i >= drag.to && i < drag.from;
        return (
          <li
            key={`${track.id}-${i}`}
            className={`queue-row${current ? ' current' : ''}${isDragged ? ' dragged' : ''}${isTarget ? ' drop-target' : ''}${shiftUp ? ' shift-up' : ''}${shiftDown ? ' shift-down' : ''}`}
          >
            <button type="button" className="queue-press" onClick={() => onPlay(i)}>
              <Cover url={track.coverUrl} className="queue-cover" iconSize={16} />
              <span className="track-text min0">
                <span className="track-title ellipsis">
                  {current && (isPlaying ? <Pause size={11} /> : <Play size={11} />)}
                  {track.title}
                </span>
                <span className="track-sub ellipsis">
                  <PlatformDot platform={track.platform} size={5} />
                  <span className="ellipsis">{artistNames(track)}</span>
                </span>
              </span>
            </button>
            <span className="queue-dur tnum">{formatTime(track.durationMs)}</span>
            <button
              type="button"
              className="icon-btn sm queue-remove"
              aria-label="从队列移除"
              onClick={() => onRemove(i)}
            >
              <X size={14} />
            </button>
            <button
              type="button"
              className="queue-handle"
              aria-label="拖拽排序"
              onPointerDown={(e) => startDrag(e, i)}
              onPointerMove={moveDrag}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
            >
              <span className="handle-dots" aria-hidden="true" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
