import {
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  ArrowLeftRight,
  ChevronDown,
  Heart,
  ListMusic,
  Music2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { PLAYBACK_MODE_LABEL, useApp } from '../state/store';
import { AlbumCoverStage, CoverStyleMenu, PlaybackModeIcon } from './AlbumCoverStage';
import { FluidCoverCanvas } from './FluidCoverCanvas';
import { DepthLyricsView } from './DepthLyricsView';
import { SquigglySeekbar } from './SquigglySeekbar';
import { Cover } from './Cover';
import { QueueList } from './QueueList';
import { QualityMenu } from './QualityMenu';
import { artistNames, formatTime } from '../utils/format';

type SubView = 'cover' | 'lyrics' | 'queue';

interface DragState {
  startX: number;
  startY: number;
  startT: number;
  dy: number;
  active: boolean;
}

export function MobileImmersive({ open }: { open: boolean }) {
  const app = useApp();
  const [sub, setSub] = useState<SubView>('cover');
  const [showTranslation, setShowTranslation] = useState(true);
  const [mounted, setMounted] = useState(open);
  const rootRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const animsRef = useRef<Animation[]>([]);
  const dragRef = useRef<DragState | null>(null);
  const draggedRef = useRef(false);
  const dragResetTimerRef = useRef<number | null>(null);
  const dragDismissYRef = useRef<number | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const track = app.currentTrack;

  useLayoutEffect(() => {
    if (open) setMounted(true);
  }, [open]);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!mounted || !root) return;
    animsRef.current.forEach((a) => a.cancel());
    animsRef.current = [];
    if (app.reducedMotion) {
      if (!open) setMounted(false);
      return;
    }
    const stored = app.immersiveOriginRef.current?.capsule ?? null;
    const liveCap = document.querySelector<HTMLElement>('[data-player-capsule]');
    const rect = open && stored && stored.width > 0 ? stored : liveCap ? liveCap.getBoundingClientRect() : stored;
    const w = Math.max(1, root.clientWidth || window.innerWidth);
    const h = Math.max(1, root.clientHeight || window.innerHeight);
    const collapsed =
      rect && rect.width > 0 && rect.height > 0
        ? `inset(${Math.max(0, rect.top).toFixed(1)}px ${Math.max(0, w - rect.right).toFixed(1)}px ${Math.max(0, h - rect.bottom).toFixed(1)}px ${Math.max(0, rect.left).toFixed(1)}px round ${Math.round(rect.height / 2)}px)`
        : `inset(${Math.max(0, h - 76)}px 12px 12px 12px round 28px)`;
    const expanded = 'inset(0px 0px 0px 0px round 0px)';

    if (open) {
      animsRef.current.push(
        root.animate(
          [
            { clipPath: collapsed, opacity: 0.72 },
            { clipPath: expanded, opacity: 1 },
          ],
          { duration: 460, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' },
        ),
      );
      if (bodyRef.current) {
        animsRef.current.push(
          bodyRef.current.animate(
            [
              { transform: 'translate3d(0, 34px, 0) scale(0.94)', opacity: 0.35 },
              { transform: 'translate3d(0, -4px, 0) scale(1.015)', opacity: 1, offset: 0.7 },
              { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
            ],
            { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
          ),
        );
      }
    } else {
      const dragY = dragDismissYRef.current;
      dragDismissYRef.current = null;
      const anim =
        dragY !== null
          ? root.animate(
              [
                {
                  transform: `translate3d(0, ${dragY.toFixed(1)}px, 0) scale(${(1 - Math.min(dragY / 2200, 0.06)).toFixed(4)})`,
                  borderRadius: `${Math.min(dragY * 0.2, 28).toFixed(1)}px`,
                  opacity: 1,
                },
                {
                  transform: `translate3d(0, ${Math.max(h, dragY + 260).toFixed(1)}px, 0) scale(0.92)`,
                  borderRadius: '28px',
                  opacity: 0.2,
                },
              ],
              { duration: 260, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
            )
          : root.animate(
              [
                { clipPath: expanded, opacity: 1 },
                { clipPath: collapsed, opacity: 0.85, offset: 0.78 },
                { clipPath: collapsed, opacity: 0 },
              ],
              { duration: 340, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
            );
      animsRef.current.push(anim);
      void anim.finished.then(
        () => {
          if (!openRef.current) setMounted(false);
        },
        () => {},
      );
    }
  }, [open, mounted, app.reducedMotion, app.immersiveOriginRef]);

  const onDragStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!open) return;
    const target = e.target as HTMLElement;
    if (!target.closest('.m-imm-top, .m-cover-view')) return;
    if (target.closest('button, input, [role="slider"], .qmenu-wrap, .lyrics-scroll, .m-queue-list')) return;
    if (dragResetTimerRef.current !== null) {
      window.clearTimeout(dragResetTimerRef.current);
      dragResetTimerRef.current = null;
    }
    draggedRef.current = false;
    dragRef.current = {
      startX: e.clientX,
      startY: e.clientY,
      startT: performance.now(),
      dy: 0,
      active: false,
    };
  };

  const onDragMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    const root = rootRef.current;
    if (!st || !root) return;
    const dy = e.clientY - st.startY;
    const dx = e.clientX - st.startX;
    if (!st.active) {
      if (dy <= 10 || dy <= Math.abs(dx) * 1.25) return;
      st.active = true;
      draggedRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // 忽略非活动指针捕获
      }
    }
    st.dy = Math.max(0, dy);
    root.style.transition = '';
    root.style.transform = `translate3d(0, ${st.dy}px, 0) scale(${1 - Math.min(st.dy / 2200, 0.06)})`;
    root.style.borderRadius = `${Math.min(st.dy * 0.2, 28)}px`;
  };

  const onDragEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
    const st = dragRef.current;
    dragRef.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // 忽略已释放指针
      }
    }
    if (!st || !st.active) {
      draggedRef.current = false;
      return;
    }
    const root = rootRef.current;
    if (!root) return;
    const velocity = st.dy / Math.max(1, performance.now() - st.startT);
    if (st.dy > 96 || velocity > 0.55) {
      dragDismissYRef.current = st.dy;
      root.style.transition = '';
      root.style.transform = '';
      root.style.borderRadius = '';
      draggedRef.current = false;
      app.setImmersive(false);
      return;
    }
    root.style.transition =
      'transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), border-radius 0.34s cubic-bezier(0.22, 1, 0.36, 1)';
    root.style.transform = 'translate3d(0, 0, 0) scale(1)';
    root.style.borderRadius = '0';
    dragResetTimerRef.current = window.setTimeout(() => {
      dragResetTimerRef.current = null;
      root.style.transition = '';
      root.style.transform = '';
      root.style.borderRadius = '';
      draggedRef.current = false;
    }, 360);
  };

  if (!track || !mounted) return null;

  const resolved = app.payload?.resolvedTrack ?? track;
  const cover = resolved.coverUrl ?? track.coverUrl;
  const liked = app.liked.has(resolved.id);
  const restMs = Math.max(0, app.durationMs - app.currentTimeMs);
  const upcoming = Math.max(0, app.queue.items.length - (app.queue.currentIndex ?? -1) - 1);
  const lines = app.lyric?.lines ?? [];
  let previewIdx = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startMs <= app.currentTimeMs) previewIdx = i;
    else break;
  }
  const previewLine = previewIdx >= 0 ? lines[previewIdx] : null;
  const previewSub = previewLine?.translation ?? (previewIdx >= 0 ? (lines[previewIdx + 1]?.text ?? null) : null);

  const handleStageTap = () => {
    if (draggedRef.current) {
      draggedRef.current = false;
      return;
    }
    setSub('lyrics');
  };

  const handleStageKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    handleStageTap();
  };

  const seekbar = (
    <SquigglySeekbar
      progressMs={app.currentTimeMs}
      durationMs={app.durationMs}
      playing={app.isPlaying && open}
      reducedMotion={app.reducedMotion}
      onSeek={app.seekTo}
    />
  );

  const mainPlay = (
    <button
      type="button"
      className="m-play main"
      aria-label={app.isPlaying ? '暂停' : '播放'}
      onClick={app.togglePlay}
    >
      {app.isPlaying ? (
        <Pause size={26} fill="currentColor" />
      ) : (
        <Play size={26} fill="currentColor" className="m-play-glyph" />
      )}
    </button>
  );

  return (
    <div
      ref={rootRef}
      className={`m-imm${open ? ' open' : ''}`}
      aria-hidden={!open}
      onPointerDown={onDragStart}
      onPointerMove={onDragMove}
      onPointerUp={onDragEnd}
      onPointerCancel={onDragEnd}
    >
      <FluidCoverCanvas coverUrl={cover} seed={track.id} reducedMotion={app.reducedMotion || !open} />

      <header className="m-imm-top">
        <button type="button" className="m-imm-btn" aria-label="收起" onClick={() => app.setImmersive(false)}>
          <ChevronDown size={22} />
        </button>
        {sub !== 'cover' ? (
          <button type="button" className="m-compact min0" onClick={() => setSub('cover')}>
            <Cover url={cover} className="m-compact-cover" iconSize={13} />
            <span className="min0 m-compact-text">
              <span className="m-compact-title ellipsis">{track.title}</span>
              <span className="m-compact-sub ellipsis">{artistNames(resolved)}</span>
            </span>
          </button>
        ) : (
          <div className="m-imm-pill" aria-hidden="true" />
        )}
        <div className="m-imm-acts">
          {sub === 'lyrics' && (
            <button
              type="button"
              className={`m-imm-btn text${showTranslation ? ' on' : ''}`}
              aria-label="切换译文"
              aria-pressed={showTranslation}
              onClick={() => setShowTranslation((v) => !v)}
            >
              译
            </button>
          )}
        </div>
      </header>

      <div ref={bodyRef} className="m-imm-body">
        {sub === 'cover' && (
          <div className="m-cover-view">
            <div
              className="m-stage-tap"
              role="button"
              tabIndex={0}
              aria-label="查看歌词"
              onClick={handleStageTap}
              onKeyDown={handleStageKey}
            >
              <div className={`m-cover-wrap${app.isPlaying ? ' playing' : ''}`}>
                <AlbumCoverStage
                  url={cover}
                  style={app.coverStyle}
                  playing={app.isPlaying && open}
                  reducedMotion={app.reducedMotion}
                  iconSize={46}
                  className="m-cover-stage"
                />
              </div>
              <div className="m-lyric-preview">
                <span className="m-lyric-preview-line ellipsis">{previewLine?.text ?? ''}</span>
                <span className="m-lyric-preview-sub ellipsis">{previewSub ?? ''}</span>
              </div>
            </div>

            <div className="m-meta-row">
              <div className="m-meta min0">
                <h1 className="m-title ellipsis">{track.title}</h1>
                <p className="m-sub ellipsis">{artistNames(resolved)}</p>
              </div>
              <div className="m-meta-acts">
                <button
                  type="button"
                  className="m-meta-btn"
                  aria-label={liked ? '取消喜欢' : '喜欢'}
                  onClick={() => app.toggleLike(resolved)}
                >
                  <Heart size={20} className={liked ? 'liked' : ''} />
                </button>
                <button
                  type="button"
                  className="m-meta-btn"
                  aria-label="换源"
                  onClick={() => app.openDialog('fallback')}
                >
                  <ArrowLeftRight size={18} />
                </button>
              </div>
            </div>

            <div className="m-progress">
              {seekbar}
              <div className="m-times-bar tnum">
                <span>{formatTime(app.currentTimeMs)}</span>
                <QualityMenu
                  value={app.settings.preferredQuality}
                  actual={app.payload?.quality}
                  tone="dark"
                  reducedMotion={app.reducedMotion}
                  onSelect={(q) => app.patchSettings({ preferredQuality: q })}
                  buttonClassName="m-qual-pill"
                />
                <span>-{formatTime(restMs)}</span>
              </div>
            </div>

            <div className="m-ctrls">
              <button
                type="button"
                className="m-play"
                aria-label={`播放模式：${PLAYBACK_MODE_LABEL[app.playbackMode]}`}
                title={PLAYBACK_MODE_LABEL[app.playbackMode]}
                onClick={app.cyclePlaybackMode}
              >
                <PlaybackModeIcon mode={app.playbackMode} size={17} />
              </button>
              <button type="button" className="m-play" aria-label="上一首" onClick={app.prev}>
                <SkipBack size={22} fill="currentColor" />
              </button>
              {mainPlay}
              <button type="button" className="m-play" aria-label="下一首" onClick={app.next}>
                <SkipForward size={22} fill="currentColor" />
              </button>
              <CoverStyleMenu
                value={app.coverStyle}
                reducedMotion={app.reducedMotion}
                onSelect={app.setCoverStyle}
                buttonClassName="m-play"
              />
            </div>
          </div>
        )}

        {sub === 'lyrics' && (
          <div className="m-lyrics-view">
            <div className="m-lyrics-wrap min0">
              <DepthLyricsView
                lyric={app.lyric}
                loading={app.lyricLoading}
                currentTimeMs={app.currentTimeMs}
                showTranslation={showTranslation}
                reducedMotion={app.reducedMotion}
                onSeek={app.seekTo}
                tapToToggle
                onTapStage={() => setSub('cover')}
              />
            </div>
            <div className="m-lyrics-foot">
              <div className="m-progress">
                {seekbar}
                <div className="m-times tnum">
                  <span>{formatTime(app.currentTimeMs)}</span>
                  <span>-{formatTime(restMs)}</span>
                </div>
              </div>
              <div className="m-ctrls sm">
                <button type="button" className="m-play" aria-label="上一首" onClick={app.prev}>
                  <SkipBack size={20} fill="currentColor" />
                </button>
                {mainPlay}
                <button type="button" className="m-play" aria-label="下一首" onClick={app.next}>
                  <SkipForward size={20} fill="currentColor" />
                </button>
              </div>
            </div>
          </div>
        )}

        {sub === 'queue' && (
          <div className="m-queue-view">
            <div className="m-queue-head">
              <h2 className="m-queue-title">
                接下来播放
                <span className="tnum m-queue-count">{upcoming}</span>
              </h2>
              <div className="m-queue-tools">
                <button
                  type="button"
                  className="m-imm-btn"
                  aria-label={`播放模式：${PLAYBACK_MODE_LABEL[app.playbackMode]}`}
                  title={PLAYBACK_MODE_LABEL[app.playbackMode]}
                  onClick={app.cyclePlaybackMode}
                >
                  <PlaybackModeIcon mode={app.playbackMode} size={17} />
                </button>
              </div>
            </div>
            <div className="m-queue-list scroll">
              {app.queue.items.length ? (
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
            <div className="m-progress m-queue-progress">
              {seekbar}
              <div className="m-times tnum">
                <span>{formatTime(app.currentTimeMs)}</span>
                <span>-{formatTime(restMs)}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <footer className="m-imm-foot">
        <button
          type="button"
          className={`m-imm-foot-btn${sub === 'lyrics' ? ' on' : ''}`}
          aria-label="歌词"
          aria-pressed={sub === 'lyrics'}
          onClick={() => setSub(sub === 'lyrics' ? 'cover' : 'lyrics')}
        >
          <Music2 size={19} />
        </button>
        <button
          type="button"
          className={`m-imm-foot-btn${sub === 'queue' ? ' on' : ''}`}
          aria-label="播放队列"
          aria-pressed={sub === 'queue'}
          onClick={() => setSub(sub === 'queue' ? 'cover' : 'queue')}
        >
          <ListMusic size={19} />
        </button>
      </footer>
    </div>
  );
}
