import { useState } from 'react';
import {
  ChevronDown,
  Heart,
  ListPlus,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useApp } from '../state/store';
import { FluidCoverCanvas } from './FluidCoverCanvas';
import { DepthLyricsView } from './DepthLyricsView';
import { SquigglySeekbar } from './SquigglySeekbar';
import { Cover } from './Cover';
import { QueueList } from './QueueList';
import { artistNames, formatTime } from '../utils/format';

type SubView = 'cover' | 'lyrics' | 'queue';

export function MobileImmersive({ open }: { open: boolean }) {
  const app = useApp();
  const [sub, setSub] = useState<SubView>('cover');
  const [showTranslation, setShowTranslation] = useState(true);
  const track = app.currentTrack;
  if (!track) return null;

  const resolved = app.payload?.resolvedTrack ?? track;
  const cover = resolved.coverUrl ?? track.coverUrl;
  const liked = app.liked.has(resolved.id);
  const restMs = Math.max(0, app.durationMs - app.currentTimeMs);
  const upcoming = Math.max(0, app.queue.items.length - (app.queue.currentIndex ?? -1) - 1);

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
      {app.isPlaying ? <Pause size={28} fill="currentColor" /> : <Play size={28} fill="currentColor" />}
    </button>
  );

  return (
    <div className={`m-imm${open ? ' open' : ''}`} aria-hidden={!open}>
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
          <div className="m-imm-drag" data-tauri-drag-region />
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
          <button
            type="button"
            className="m-imm-btn"
            aria-label={liked ? '取消喜欢' : '喜欢'}
            onClick={() => app.toggleLike(resolved)}
          >
            <Heart size={18} className={liked ? 'liked' : ''} />
          </button>
          <button type="button" className="m-imm-btn" aria-label="换源" onClick={() => app.openDialog('fallback')}>
            <ListPlus size={18} />
          </button>
        </div>
      </header>

      <div className="m-imm-body">
        {sub === 'cover' && (
          <div className="m-cover-view">
            <div className={`m-cover-wrap${app.isPlaying ? ' playing' : ''}`}>
              <Cover url={cover} className="m-cover" iconSize={44} />
            </div>
            <div className="m-meta min0">
              <h1 className="m-title ellipsis">{track.title}</h1>
              <p className="m-sub ellipsis">{artistNames(resolved)}</p>
            </div>
            <div className="m-progress">
              {seekbar}
              <div className="m-times tnum">
                <span>{formatTime(app.currentTimeMs)}</span>
                <span>{formatTime(app.durationMs)}</span>
              </div>
            </div>
            <div className="m-ctrls">
              <button
                type="button"
                className={`m-play${app.queue.shuffle ? ' on' : ''}`}
                aria-label="随机播放"
                aria-pressed={app.queue.shuffle}
                onClick={app.toggleShuffleMode}
              >
                <Shuffle size={17} />
              </button>
              <button type="button" className="m-play" aria-label="上一首" onClick={app.prev}>
                <SkipBack size={22} fill="currentColor" />
              </button>
              {mainPlay}
              <button type="button" className="m-play" aria-label="下一首" onClick={app.next}>
                <SkipForward size={22} fill="currentColor" />
              </button>
              <button
                type="button"
                className={`m-play${app.queue.repeatMode !== 'off' ? ' on' : ''}`}
                aria-label="循环模式"
                onClick={app.cycleRepeatMode}
              >
                {app.queue.repeatMode === 'single' ? <Repeat1 size={17} /> : <Repeat size={17} />}
              </button>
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
                  className={`m-imm-btn${app.queue.shuffle ? ' on' : ''}`}
                  aria-label="随机播放"
                  aria-pressed={app.queue.shuffle}
                  onClick={app.toggleShuffleMode}
                >
                  <Shuffle size={17} />
                </button>
                <button
                  type="button"
                  className={`m-imm-btn${app.queue.repeatMode !== 'off' ? ' on' : ''}`}
                  aria-label="循环模式"
                  onClick={app.cycleRepeatMode}
                >
                  {app.queue.repeatMode === 'single' ? <Repeat1 size={17} /> : <Repeat size={17} />}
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
          className={sub === 'lyrics' ? 'on' : ''}
          aria-label="歌词"
          aria-pressed={sub === 'lyrics'}
          onClick={() => setSub(sub === 'lyrics' ? 'cover' : 'lyrics')}
        >
          <Music2 size={19} />
        </button>
        <button
          type="button"
          className={sub === 'queue' ? 'on' : ''}
          aria-label="播放队列"
          aria-pressed={sub === 'queue'}
          onClick={() => setSub(sub === 'queue' ? 'cover' : 'queue')}
        >
          <ListPlus size={19} />
        </button>
      </footer>
    </div>
  );
}
