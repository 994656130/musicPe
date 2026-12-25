import { useRef, type PointerEvent as ReactPointerEvent } from 'react';
import {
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
import { SquigglySeekbar } from './SquigglySeekbar';
import { Cover } from './Cover';
import { artistNames, formatTime, QUALITY_LABEL } from '../utils/format';

export function PlayerCapsule() {
  const app = useApp();
  const capsuleRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const track = app.currentTrack;
  if (!track) return null;

  const resolved = app.payload?.resolvedTrack ?? track;
  const needFallback = Boolean(app.payload?.fallbackMatch) || !track.playable;
  const muted = app.volume <= 0.001;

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
        role="region"
        aria-label="播放控制"
        onPointerMove={onPointerMove}
      >
        <div className="cap-sheen" aria-hidden="true" />

        <div className="cap-left min0">
          <button type="button" className="cap-open-hit min0" aria-label="展开播放页" onClick={openFromCapsule}>
            <div ref={coverRef} data-player-cover className="cap-cover-holder">
              <Cover url={resolved.coverUrl ?? track.coverUrl} className="cap-cover" iconSize={16} />
            </div>
            <div className="cap-meta min0">
              <div className="cap-title ellipsis">{track.title}</div>
              <div className="cap-artist ellipsis">{artistNames(resolved)}</div>
            </div>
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
              <Shuffle size={15} />
            </button>
            <button type="button" className="ctrl-btn" aria-label="上一首" onClick={app.prev}>
              <SkipBack size={17} fill="currentColor" />
            </button>
            <button
              type="button"
              className="ctrl-btn play"
              aria-label={app.isPlaying ? '暂停' : '播放'}
              onClick={app.togglePlay}
            >
              {app.isPlaying ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
            </button>
            <button type="button" className="ctrl-btn" aria-label="下一首" onClick={app.next}>
              <SkipForward size={17} fill="currentColor" />
            </button>
            <button
              type="button"
              className={`ctrl-btn${app.queue.repeatMode !== 'off' ? ' on' : ''}`}
              aria-label="循环模式"
              onClick={app.cycleRepeatMode}
            >
              {app.queue.repeatMode === 'single' ? <Repeat1 size={15} /> : <Repeat size={15} />}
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
          <button type="button" className="chip quality" title="切换音质" onClick={app.cycleQuality}>
            {QUALITY_LABEL[app.payload?.quality ?? app.settings.preferredQuality]}
          </button>
          <button
            type="button"
            className="icon-btn sm"
            aria-label={muted ? '取消静音' : '静音'}
            onClick={() => app.setVolume(muted ? 0.8 : 0)}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            className="vol"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={app.volume}
            aria-label="音量"
            onChange={(e) => app.setVolume(Number(e.target.value))}
          />
          <button
            type="button"
            className="icon-btn sm"
            aria-label="播放队列"
            aria-expanded={app.queueOpen}
            onClick={() => app.setQueueOpen(!app.queueOpen)}
          >
            <ListMusic size={16} />
          </button>
          <button type="button" className="icon-btn sm" aria-label="展开播放页" onClick={openFromCapsule}>
            <Maximize2 size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}
