import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import * as api from '../services/tauri';
import { useApp } from '../state/store';
import type { FallbackMatch } from '../types/music';
import { Modal } from '../components/Modal';
import { Cover, PlatformDot } from '../components/Cover';
import { FallbackSkeleton } from '../components/Skeletons';
import { artistNames, formatTime, platformName } from '../utils/format';

export function FallbackDialog() {
  const app = useApp();
  const track = app.currentTrack;
  const open = app.dialog === 'fallback';
  const trackId = track?.id ?? null;
  const [candidates, setCandidates] = useState<FallbackMatch[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || !trackId) return;
    let alive = true;
    setCandidates(null);
    const source = app.currentTrack;
    if (!source) return;
    api.searchFallbackCandidates(source).then(
      (list) => {
        if (alive) setCandidates(list);
      },
      () => {
        if (alive) setCandidates([]);
      },
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, trackId]);

  const manual = app.payload?.fallbackMatch?.manual ?? false;

  const apply = (match: FallbackMatch) => {
    if (!track) return;
    setBusy(true);
    api.setManualFallback(track, match.targetTrack).then(
      () => {
        setBusy(false);
        app.closeDialog();
        app.showToast('已切换音源');
        app.reloadPlayback();
      },
      () => {
        setBusy(false);
        app.showToast('切换失败');
      },
    );
  };

  const clear = () => {
    if (!track) return;
    setBusy(true);
    api.clearFallback(track.id).then(
      () => {
        setBusy(false);
        app.closeDialog();
        app.showToast('已清除换源');
        app.reloadPlayback();
      },
      () => {
        setBusy(false);
        app.showToast('清除失败');
      },
    );
  };

  return (
    <Modal open={open} title="换源" onClose={app.closeDialog} className="modal-wide">
      {track && (
        <div className="fb-source">
          <Cover url={track.coverUrl} className="fb-source-cover" iconSize={16} />
          <div className="min0">
            <div className="fb-source-title ellipsis">{track.title}</div>
            <div className="fb-source-sub ellipsis">
              <PlatformDot platform={track.platform} size={5} />
              <span className="ellipsis">{artistNames(track)}</span>
            </div>
          </div>
          {manual && (
            <button type="button" className="chip" disabled={busy} onClick={clear}>
              清除换源
            </button>
          )}
        </div>
      )}

      {candidates === null ? (
        <FallbackSkeleton count={4} />
      ) : candidates.length === 0 ? (
        <p className="page-hint">没有找到可用的音源</p>
      ) : (
        <ul className="fb-list">
          {candidates.map((m) => (
            <li key={m.targetTrack.id} className="fb-row">
              <Cover url={m.targetTrack.coverUrl} className="fb-cover" iconSize={16} />
              <div className="min0 fb-text">
                <div className="fb-title ellipsis">{m.targetTrack.title}</div>
                <div className="fb-sub ellipsis">
                  <PlatformDot platform={m.targetTrack.platform} size={5} />
                  <span className="ellipsis">
                    {artistNames(m.targetTrack)} · {platformName(m.targetTrack.platform)} ·{' '}
                    {formatTime(m.targetTrack.durationMs)}
                  </span>
                </div>
              </div>
              <span className="fb-score tnum">{Math.round(m.score * (m.score <= 1 ? 100 : 1))}%</span>
              <button type="button" className="pill-btn ghost fb-use" disabled={busy} onClick={() => apply(m)}>
                <Check size={13} />
                使用
              </button>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
