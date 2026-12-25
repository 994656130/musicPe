import { useRef, type CSSProperties, type PointerEvent as ReactPointerEvent } from 'react';
import {
  Heart,
  ListMusic,
  Maximize2,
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
import { usePalette } from '../hooks/usePalette';
import { SquigglySeekbar } from './SquigglySeekbar';
import { BlurSwapText, CrossfadeCover, MorphToggleIcon } from './MotionPrimitives';
import { QualityMenu } from './QualityMenu';
import { VolumeSlider } from './VolumeSlider';
import { artistNames, formatTime } from '../utils/format';

const DOCK_FALLBACK = ['#5c7cfa', '#495057', '#212529', '#12141a'];

export function PlayerCapsule() {
  const app = useApp();
  const capsuleRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const track = app.currentTrack;
  const resolved = app.payload?.resolvedTrack ?? track;
  const coverUrl = resolved?.coverUrl ?? track?.coverUrl ?? null;
  const dockPalette = usePalette(coverUrl, DOCK_FALLBACK);
  if (!track || !resolved) return null;

  const needFallback = Boolean(app.payload?.fallbackMatch) || !track.playable;
  const liked = app.liked.has(resolved.id);
  const muted = app.volume <= 0.001;
  const dockStyle = { '--cap-glow': dockPalette[0] } as CSSProperties;

  const openFromCapsule = () => app.openImmersiveFrom(capsuleRef.current, coverRef.current);

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${(((e.clientX - r.left) / r.width) * 100).toFixed(1)}%`);
  };

  return (
    <div className={`capsule-wrap${app.immersive ? ' is-hidden' : ''}`}>
      <div
        ref={capsuleRef}
        data-player-capsule
        className="capsule glass"
        style={dockStyle}
        role="region"
        aria-label="播放控制"
        onPointerMove={onPointerMove}
      >
        <div className="cap-sheen" aria-hidden="true" />

        <div className="cap-left min0">
          <button type="button" className="cap-open-hit min0" aria-label="展开播放页" onClick={openFromCapsule}>
            <div ref={coverRef} data-player-cover className="cap-cover-holder">
              <CrossfadeCover
                url={resolved.coverUrl ?? track.coverUrl}
                className="cap-cover"
                iconSize={16}
                reducedMotion={app.reducedMotion}
              />
            </div>
            <div className="cap-meta min0">
              <BlurSwapText swapKey={track.id} className="cap-title ellipsis">
                {track.title}
              </BlurSwapText>
              <BlurSwapText swapKey={track.id} className="cap-artist ellipsis">
                {artistNames(resolved)}
              </BlurSwapText>
            </div>
          </button>
          <button
            type="button"
            className="icon-btn sm cap-like"
            aria-label={liked ? '取消喜欢' : '喜欢'}
            onClick={() => app.toggleLike(resolved)}
          >
            <Heart size={15} className={liked ? 'liked heart-pop' : ''} />
          </button>
          {needFallback && (
            <button type="button" className="chip" onClick={() => app.openDialog('fallback')}>
              替补
            </button>
          )}
        </div>

        <div className="cap-mid">
          <div className="cap-ctrls">
            <button
              type="button"
              className={`ctrl-btn${app.queue.shuffle ? ' on' : ''}`}
              aria-label="随机播放"
              aria-pressed={app.queue.shuffle}
              onClick={app.toggleShuffleMode}
            >
              <Shuffle size={14} />
            </button>
            <button type="button" className="ctrl-btn" aria-label="上一首" onClick={app.prev}>
              <SkipBack size={15} fill="currentColor" />
            </button>
            <button
              type="button"
              className="ctrl-btn play"
              aria-label={app.isPlaying ? '暂停' : '播放'}
              onClick={app.togglePlay}
            >
              <MorphToggleIcon
                active={app.isPlaying}
                activeIcon={<Pause size={18} fill="currentColor" />}
                inactiveIcon={<Play size={18} fill="currentColor" />}
              />
            </button>
            <button type="button" className="ctrl-btn" aria-label="下一首" onClick={app.next}>
              <SkipForward size={15} fill="currentColor" />
            </button>
            <button
              type="button"
              className={`ctrl-btn${app.queue.repeatMode !== 'off' ? ' on' : ''}`}
              aria-label="循环模式"
              onClick={app.cycleRepeatMode}
            >
              <MorphToggleIcon
                active={app.queue.repeatMode === 'single'}
                activeIcon={<Repeat1 size={14} />}
                inactiveIcon={<Repeat size={14} />}
              />
            </button>
          </div>
          <div className="cap-progress">
            <span className="time tnum">{formatTime(app.currentTimeMs)}</span>
            <SquigglySeekbar
              progressMs={app.currentTimeMs}
              durationMs={app.durationMs}
              playing={app.isPlaying && !app.immersive}
              reducedMotion={app.reducedMotion}
              onSeek={app.seekTo}
            />
            <span className="time tnum">{formatTime(app.durationMs)}</span>
          </div>
        </div>

        <div className="cap-right">
          <QualityMenu
            value={app.settings.preferredQuality}
            actual={app.payload?.quality}
            tone="light"
            reducedMotion={app.reducedMotion}
            onSelect={(q) => app.patchSettings({ preferredQuality: q })}
            buttonClassName="cap-qbtn"
          />
          <div className="cap-vol-group">
            <button
              type="button"
              className="icon-btn sm"
              aria-label={muted ? '取消静音' : '静音'}
              onClick={() => app.setVolume(muted ? 0.8 : 0)}
            >
              <MorphToggleIcon
                active={muted}
                activeIcon={<VolumeX size={15} />}
                inactiveIcon={<Volume2 size={15} />}
              />
            </button>
            <VolumeSlider value={app.volume} onChange={app.setVolume} tone="light" className="cap-vol" />
          </div>
          <div className="cap-tool-group">
            <button
              type="button"
              className="icon-btn sm"
              aria-label="播放队列"
              aria-expanded={app.queueOpen}
              onClick={() => app.setQueueOpen(!app.queueOpen)}
            >
              <ListMusic size={15} />
            </button>
            <button type="button" className="icon-btn sm" aria-label="展开播放页" onClick={openFromCapsule}>
              <Maximize2 size={14} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
