import { useState } from 'react';
import {
  ChevronDown,
  Heart,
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
import { SquigglySeekbar } from './SquigglySeekbar';
import { Cover } from './Cover';
import { artistNames, formatTime, QUALITY_LABEL } from '../utils/format';

export function ImmersivePlayer({ open }: { open: boolean }) {
  const app = useApp();
  const [showTranslation, setShowTranslation] = useState(true);
  const track = app.currentTrack;
  if (!track) return null;

  const resolved = app.payload?.resolvedTrack ?? track;
  const cover = resolved.coverUrl ?? track.coverUrl;
  const liked = app.liked.has(resolved.id);
  const muted = app.volume <= 0.001;
  const restMs = Math.max(0, app.durationMs - app.currentTimeMs);

  return (
    <div className={`immersive${open ? ' open' : ''}`} aria-hidden={!open}>
      <FluidCoverCanvas coverUrl={cover} seed={track.id} reducedMotion={app.reducedMotion || !open} />

      <div className="imm-inner">
        <header className="imm-top" data-tauri-drag-region>
          <button type="button" className="imm-btn" aria-label="收起" onClick={() => app.setImmersive(false)}>
            <ChevronDown size={20} />
          </button>
          <div className="imm-drag" data-tauri-drag-region />
          <button
            type="button"
            className={`imm-btn text${showTranslation ? ' on' : ''}`}
            aria-label="切换译文"
            aria-pressed={showTranslation}
            onClick={() => setShowTranslation((v) => !v)}
          >
            译
          </button>
        </header>

        <div className="imm-body">
          <section className="imm-left">
            <div className={`imm-cover-wrap${app.isPlaying ? ' playing' : ''}`}>
              <Cover url={cover} className="imm-cover" iconSize={44} />
            </div>

            <div className="imm-meta">
              <div className="min0">
                <h1 className="imm-title ellipsis">{track.title}</h1>
                <p className="imm-sub ellipsis">
                  {artistNames(resolved)}
                  {resolved.album?.name ? ` — ${resolved.album.name}` : ''}
                </p>
              </div>
              <div className="imm-acts">
                <button
                  type="button"
                  className="imm-btn"
                  aria-label={liked ? '取消喜欢' : '喜欢'}
                  onClick={() => app.toggleLike(resolved)}
                >
                  <Heart size={18} className={liked ? 'liked' : ''} />
                </button>
                <button type="button" className="imm-btn" aria-label="换源" onClick={() => app.openDialog('fallback')}>
                  <ListPlus size={18} />
                </button>
              </div>
            </div>

            <div className="imm-progress">
              <SquigglySeekbar
                progressMs={app.currentTimeMs}
                durationMs={app.durationMs}
                playing={app.isPlaying}
                reducedMotion={app.reducedMotion}
                onSeek={app.seekTo}
              />
              <div className="imm-times tnum">
                <span>{formatTime(app.currentTimeMs)}</span>
                <button type="button" className="imm-chip" title="切换音质" onClick={app.cycleQuality}>
                  {QUALITY_LABEL[app.payload?.quality ?? app.settings.preferredQuality]}
                </button>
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
                <Shuffle size={19} />
              </button>
              <button type="button" className="imm-ctrl" aria-label="上一首" onClick={app.prev}>
                <SkipBack size={24} fill="currentColor" />
              </button>
              <button
                type="button"
                className="imm-ctrl main"
                aria-label={app.isPlaying ? '暂停' : '播放'}
                onClick={app.togglePlay}
              >
                {app.isPlaying ? <Pause size={30} fill="currentColor" /> : <Play size={30} fill="currentColor" />}
              </button>
              <button type="button" className="imm-ctrl" aria-label="下一首" onClick={app.next}>
                <SkipForward size={24} fill="currentColor" />
              </button>
              <button
                type="button"
                className={`imm-ctrl${app.queue.repeatMode !== 'off' ? ' on' : ''}`}
                aria-label="循环模式"
                onClick={app.cycleRepeatMode}
              >
                {app.queue.repeatMode === 'single' ? <Repeat1 size={19} /> : <Repeat size={19} />}
              </button>
            </div>

            <div className="imm-vol">
              <button
                type="button"
                className="imm-btn"
                aria-label={muted ? '取消静音' : '静音'}
                onClick={() => app.setVolume(muted ? 0.8 : 0)}
              >
                {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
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
            </div>
          </section>

          <section className="imm-right">
            <DepthLyricsView
              lyric={app.lyric}
              loading={app.lyricLoading}
              currentTimeMs={app.currentTimeMs}
              showTranslation={showTranslation}
              reducedMotion={app.reducedMotion}
              onSeek={app.seekTo}
            />
          </section>
        </div>
      </div>
    </div>
  );
}
