import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../state/store';
import { QueueList } from './QueueList';

const OPEN_KEYFRAMES: Keyframe[] = [
  { opacity: 0, transform: 'translate3d(0, 14px, 0) scale(0.92)' },
  { opacity: 1, transform: 'translate3d(0, -2px, 0) scale(1.01)', offset: 0.72 },
  { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
];

const CLOSE_KEYFRAMES: Keyframe[] = [
  { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
  { opacity: 0, transform: 'translate3d(0, 10px, 0) scale(0.94)' },
];

export function QueueDrawer({ open }: { open: boolean }) {
  const app = useApp();
  const asideRef = useRef<HTMLElement>(null);
  const animRef = useRef<Animation | null>(null);
  const openRef = useRef(open);
  const [mounted, setMounted] = useState(open);
  openRef.current = open;

  useLayoutEffect(() => {
    const el = asideRef.current;
    if (!el) {
      if (open) setMounted(true);
      return;
    }
    animRef.current?.cancel();
    animRef.current = null;

    if (app.reducedMotion) {
      setMounted(open);
      return;
    }

    if (open) {
      animRef.current = el.animate(OPEN_KEYFRAMES, {
        duration: 340,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
      });
      return;
    }

    const anim = el.animate(CLOSE_KEYFRAMES, {
      duration: 180,
      easing: 'cubic-bezier(0.4, 0, 1, 1)',
      fill: 'forwards',
    });
    animRef.current = anim;
    anim.onfinish = () => {
      if (!openRef.current) setMounted(false);
    };
  }, [open, mounted, app.reducedMotion]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') app.setQueueOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, app.setQueueOpen]);

  if (!mounted) return null;

  return (
    <aside ref={asideRef} className="queue-drawer obsidian-glass" aria-label="播放队列">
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
