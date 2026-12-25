import { useLayoutEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Heart,
  ListMusic,
  ListPlus,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useApp } from '../state/store';
import { FluidCoverCanvas } from './FluidCoverCanvas';
import { DepthLyricsView } from './DepthLyricsView';
import { QueueList } from './QueueList';
import { SquigglySeekbar } from './SquigglySeekbar';
import { BlurSwapText, CrossfadeCover, MorphToggleIcon } from './MotionPrimitives';
import { QualityMenu } from './QualityMenu';
import { VolumeSlider } from './VolumeSlider';
import { artistNames, formatTime } from '../utils/format';

interface MorphRects {
  capsule: DOMRect | null;
  cover: DOMRect | null;
}

function resolveOriginRects(open: boolean, stored: MorphRects | null): MorphRects {
  if (open && stored?.capsule && stored.capsule.width > 0) {
    return stored;
  }
  const liveCap = document.querySelector<HTMLElement>('[data-player-capsule]');
  const liveCov = document.querySelector<HTMLElement>('[data-player-cover]');
  return {
    capsule: liveCap ? liveCap.getBoundingClientRect() : (stored?.capsule ?? null),
    cover: liveCov ? liveCov.getBoundingClientRect() : (stored?.cover ?? null),
  };
}

function capsuleClipInset(rect: DOMRect | null, w: number, h: number): string {
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    const top = Math.max(0, h - 84);
    const side = Math.round(w * 0.18);
    return `inset(${top}px ${side}px 16px ${side}px round 34px)`;
  }
  const top = Math.max(0, rect.top);
  const right = Math.max(0, w - rect.right);
  const bottom = Math.max(0, h - rect.bottom);
  const left = Math.max(0, rect.left);
  const radius = Math.round(rect.height / 2);
  return `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round ${radius}px)`;
}

export function ImmersivePlayer({ open }: { open: boolean }) {
  const app = useApp();
  const [showTranslation, setShowTranslation] = useState(true);
  const [rightTab, setRightTab] = useState<'lyrics' | 'queue'>('lyrics');
  const [mounted, setMounted] = useState(open);
  const rootRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLElement>(null);
  const coverWrapRef = useRef<HTMLDivElement>(null);
  const lowerRef = useRef<HTMLDivElement>(null);
  const rightRef = useRef<HTMLElement>(null);
  const animsRef = useRef<Animation[]>([]);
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

    const w = Math.max(1, root.clientWidth || window.innerWidth);
    const h = Math.max(1, root.clientHeight || window.innerHeight);
    const { capsule: capRect, cover: fromCoverRect } = resolveOriginRects(open, app.immersiveOriginRef.current);
    const collapsedClip = capsuleClipInset(capRect, w, h);
    const expandedClip = 'inset(0px 0px 0px 0px round 0px)';

    const coverEl = coverWrapRef.current;
    const lowerEl = lowerRef.current;
    const rightEl = rightRef.current;
    const topEl = topRef.current;

    let coverDelta: { dx: number; dy: number; scale: number } | null = null;
    if (coverEl && fromCoverRect && fromCoverRect.width > 0) {
      const targetRect = coverEl.getBoundingClientRect();
      if (targetRect.width > 0) {
        coverDelta = {
          dx: fromCoverRect.left + fromCoverRect.width / 2 - (targetRect.left + targetRect.width / 2),
          dy: fromCoverRect.top + fromCoverRect.height / 2 - (targetRect.top + targetRect.height / 2),
          scale: Math.max(0.1, Math.min(1, fromCoverRect.width / targetRect.width)),
        };
      }
    }

    if (open) {
      const sheetAnim = root.animate(
        [
          { clipPath: collapsedClip, opacity: 0.72 },
          { clipPath: expandedClip, opacity: 1 },
        ],
        { duration: 480, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'both' },
      );
      animsRef.current.push(sheetAnim);

      if (coverEl) {
        const startTransform = coverDelta
          ? `translate3d(${coverDelta.dx.toFixed(1)}px, ${coverDelta.dy.toFixed(1)}px, 0) scale(${coverDelta.scale.toFixed(3)})`
          : 'translate3d(0, 36px, 0) scale(0.74)';
        const overshootX = coverDelta ? (-coverDelta.dx * 0.025).toFixed(1) : '0';
        const coverAnim = coverEl.animate(
          [
            { transform: startTransform, opacity: 0.85 },
            { transform: `translate3d(${overshootX}px, -6px, 0) scale(1.032)`, opacity: 1, offset: 0.68 },
            { transform: 'translate3d(0, 1px, 0) scale(0.996)', opacity: 1, offset: 0.86 },
            { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
          ],
          { duration: 620, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
        );
        animsRef.current.push(coverAnim);
      }

      if (lowerEl) {
        const lowerAnim = lowerEl.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 26px, 0) scale(0.96)' },
            { opacity: 1, transform: 'translate3d(0, -3px, 0) scale(1.008)', offset: 0.72 },
            { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
          ],
          { duration: 540, delay: 70, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
        );
        animsRef.current.push(lowerAnim);
      }

      if (rightEl) {
        const rightAnim = rightEl.animate(
          [
            { opacity: 0, transform: 'translate3d(0, 32px, 0)' },
            { opacity: 1, transform: 'translate3d(0, -3px, 0)', offset: 0.74 },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ],
          { duration: 580, delay: 95, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
        );
        animsRef.current.push(rightAnim);
      }

      if (topEl) {
        const topAnim = topEl.animate(
          [
            { opacity: 0, transform: 'translate3d(0, -8px, 0)' },
            { opacity: 1, transform: 'translate3d(0, 0, 0)' },
          ],
          { duration: 360, delay: 120, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' },
        );
        animsRef.current.push(topAnim);
      }
    } else {
      const sheetAnim = root.animate(
        [
          { clipPath: expandedClip, opacity: 1 },
          { clipPath: collapsedClip, opacity: 0.88, offset: 0.78 },
          { clipPath: collapsedClip, opacity: 0 },
        ],
        { duration: 380, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
      );
      animsRef.current.push(sheetAnim);

      if (coverEl && coverDelta) {
        const coverBack = coverEl.animate(
          [
            { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 },
            {
              transform: `translate3d(${coverDelta.dx.toFixed(1)}px, ${coverDelta.dy.toFixed(1)}px, 0) scale(${coverDelta.scale.toFixed(3)})`,
              opacity: 0.9,
            },
          ],
          { duration: 340, easing: 'cubic-bezier(0.32, 0.08, 0.24, 1)', fill: 'forwards' },
        );
        animsRef.current.push(coverBack);
      }

      if (lowerEl) {
        animsRef.current.push(
          lowerEl.animate(
            [
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              { opacity: 0, transform: 'translate3d(0, 14px, 0)' },
            ],
            { duration: 180, easing: 'ease-out', fill: 'forwards' },
          ),
        );
      }

      if (rightEl) {
        animsRef.current.push(
          rightEl.animate(
            [
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              { opacity: 0, transform: 'translate3d(0, 16px, 0)' },
            ],
            { duration: 180, easing: 'ease-out', fill: 'forwards' },
          ),
        );
      }

      if (topEl) {
        animsRef.current.push(
          topEl.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 140, easing: 'ease-out', fill: 'forwards' }),
        );
      }

      void sheetAnim.finished.then(
        () => {
          if (!openRef.current) setMounted(false);
        },
        () => {},
      );
    }
  }, [open, mounted, app.reducedMotion, app.immersiveOriginRef]);

  if (!track || !mounted) return null;

  const resolved = app.payload?.resolvedTrack ?? track;
  const cover = resolved.coverUrl ?? track.coverUrl;
  const liked = app.liked.has(resolved.id);
  const muted = app.volume <= 0.001;
  const restMs = Math.max(0, app.durationMs - app.currentTimeMs);
  const hasTranslation = Boolean(app.lyric?.lines.some((l) => Boolean(l.translation)));

  return (
    <div ref={rootRef} className={`immersive${open ? ' open' : ''}`} aria-hidden={!open}>
      <FluidCoverCanvas coverUrl={cover} seed={track.id} reducedMotion={app.reducedMotion || !open} />

      <div className="imm-inner">
        <header ref={topRef} className="imm-top" data-tauri-drag-region>
          <button type="button" className="imm-btn" aria-label="收起" onClick={() => app.setImmersive(false)}>
            <ChevronDown size={20} />
          </button>
          <div className="imm-drag" data-tauri-drag-region />
        </header>

        <div className="imm-body">
          <section className="imm-left">
            <div ref={coverWrapRef} className={`imm-cover-wrap${app.isPlaying ? ' playing' : ''}`}>
              <CrossfadeCover url={cover} className="imm-cover" iconSize={44} reducedMotion={app.reducedMotion} />
            </div>

            <div ref={lowerRef} className="imm-left-lower">
              <div className="imm-meta">
                <div className="min0">
                  <BlurSwapText as="h1" swapKey={track.id} className="imm-title ellipsis">
                    {track.title}
                  </BlurSwapText>
                  <BlurSwapText as="p" swapKey={track.id} className="imm-sub ellipsis">
                    {artistNames(resolved)}
                    {resolved.album?.name ? ` — ${resolved.album.name}` : ''}
                  </BlurSwapText>
                </div>
                <div className="imm-acts">
                  <button
                    type="button"
                    className="imm-btn"
                    aria-label={liked ? '取消喜欢' : '喜欢'}
                    onClick={() => app.toggleLike(resolved)}
                  >
                    <Heart size={18} className={liked ? 'liked heart-pop' : ''} />
                  </button>
                  <button
                    type="button"
                    className="imm-btn"
                    aria-label="换源"
                    onClick={() => app.openDialog('fallback')}
                  >
                    <ListPlus size={18} />
                  </button>
                </div>
              </div>

              <div className="imm-progress">
                <SquigglySeekbar
                  progressMs={app.currentTimeMs}
                  durationMs={app.durationMs}
                  playing={app.isPlaying && open}
                  reducedMotion={app.reducedMotion}
                  onSeek={app.seekTo}
                />
                <div className="imm-times tnum">
                  <span>{formatTime(app.currentTimeMs)}</span>
                  <QualityMenu
                    value={app.settings.preferredQuality}
                    actual={app.payload?.quality}
                    tone="dark"
                    reducedMotion={app.reducedMotion}
                    onSelect={(q) => app.patchSettings({ preferredQuality: q })}
                    buttonClassName="imm-chip"
                  />
                  <span>-{formatTime(restMs)}</span>
                </div>
              </div>

              <div className="imm-ctrls">
                <button
                  type="button"
                  className={`imm-ctrl${app.queue.shuffle ? ' on' : ''}`}
                  aria-label="随机播放"
                  aria-pressed={app.queue.shuffle}
                  onClick={app.toggleShuffleMode}
                >
                  <Shuffle size={18} />
                </button>
                <button type="button" className="imm-ctrl" aria-label="上一首" onClick={app.prev}>
                  <SkipBack size={23} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className="imm-ctrl main"
                  aria-label={app.isPlaying ? '暂停' : '播放'}
                  onClick={app.togglePlay}
                >
                  <MorphToggleIcon
                    active={app.isPlaying}
                    activeIcon={<Pause size={30} fill="currentColor" />}
                    inactiveIcon={<Play size={30} fill="currentColor" />}
                  />
                </button>
                <button type="button" className="imm-ctrl" aria-label="下一首" onClick={app.next}>
                  <SkipForward size={23} fill="currentColor" />
                </button>
                <button
                  type="button"
                  className={`imm-ctrl${app.queue.repeatMode !== 'off' ? ' on' : ''}`}
                  aria-label="循环模式"
                  onClick={app.cycleRepeatMode}
                >
                  <MorphToggleIcon
                    active={app.queue.repeatMode === 'single'}
                    activeIcon={<Repeat1 size={18} />}
                    inactiveIcon={<Repeat size={18} />}
                  />
                </button>
              </div>

              <div className="imm-vol">
                <button
                  type="button"
                  className="imm-btn"
                  aria-label={muted ? '取消静音' : '静音'}
                  onClick={() => app.setVolume(muted ? 0.8 : 0)}
                >
                  <MorphToggleIcon
                    active={muted}
                    activeIcon={<VolumeX size={16} />}
                    inactiveIcon={<Volume2 size={16} />}
                  />
                </button>
                <VolumeSlider value={app.volume} onChange={app.setVolume} tone="dark" className="imm-vol-slider" />
              </div>
            </div>
          </section>

          <section ref={rightRef} className="imm-right">
            <div className="imm-lyrics-box">
              {rightTab === 'lyrics' ? (
                <div key="lyrics" className="imm-pane stage-enter">
                  <DepthLyricsView
                    lyric={app.lyric}
                    loading={app.lyricLoading}
                    currentTimeMs={app.currentTimeMs}
                    showTranslation={showTranslation}
                    reducedMotion={app.reducedMotion}
                    onSeek={app.seekTo}
                  />
                </div>
              ) : (
                <div key="queue" className="imm-pane imm-queue-pane stage-enter">
                  <div className="imm-queue-head">
                    <h2>接下来播放</h2>
                    <span className="imm-queue-count tnum">{app.queue.items.length} 首</span>
                  </div>
                  <div className="imm-queue-scroll scroll">
                    {app.queue.items.length > 0 ? (
                      <QueueList
                        queue={app.queue}
                        isPlaying={app.isPlaying}
                        onPlay={app.playQueueIndex}
                        onRemove={app.removeQueueItem}
                        onReorder={app.reorderQueueItems}
                      />
                    ) : (
                      <p className="lyrics-empty">队列是空的</p>
                    )}
                  </div>
                </div>
              )}
            </div>
            <div className="imm-lyric-tools">
              {hasTranslation && rightTab === 'lyrics' && (
                <button
                  type="button"
                  className={`imm-tool-btn text${showTranslation ? ' on' : ''}`}
                  aria-label="切换译文"
                  aria-pressed={showTranslation}
                  title={showTranslation ? '隐藏译文' : '显示译文'}
                  onClick={() => setShowTranslation((v) => !v)}
                >
                  译
                </button>
              )}
              <button
                type="button"
                className={`imm-tool-btn${rightTab === 'queue' ? ' on' : ''}`}
                aria-label={rightTab === 'queue' ? '返回歌词' : '播放队列'}
                aria-pressed={rightTab === 'queue'}
                title={rightTab === 'queue' ? '返回歌词' : '播放队列'}
                onClick={() => setRightTab((v) => (v === 'lyrics' ? 'queue' : 'lyrics'))}
              >
                <ListMusic size={15} />
              </button>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
