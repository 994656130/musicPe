import { X } from 'lucide-react';
import { useApp } from '../state/store';
import { QueueList } from './QueueList';

export function QueueDrawer() {
  const app = useApp();
  return (
    <aside className="queue-drawer glass" aria-label="播放队列">
      <header className="qd-head">
        <h3>播放队列</h3>
        <span className="qd-count tnum">{app.queue.items.length} 首</span>
        <button type="button" className="icon-btn sm" aria-label="关闭队列" onClick={() => app.setQueueOpen(false)}>
          <X size={15} />
        </button>
      </header>
      <div className="qd-body scroll">
        {app.queue.items.length > 0 ? (
          <QueueList
            queue={app.queue}
            isPlaying={app.isPlaying}
            onPlay={app.playQueueIndex}
            onRemove={app.removeQueueItem}
            onReorder={app.reorderQueueItems}
          />
        ) : (
          <p className="qd-empty">队列是空的</p>
        )}
      </div>
    </aside>
  );
}
