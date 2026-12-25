import { useApp } from '../state/store';
import { Modal } from '../components/Modal';

const formatMb = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function UpdateDialog() {
  const app = useApp();
  const info = app.updateInfo;
  const progress = app.updateProgress;
  const installing = app.updateInstalling;

  if (!info) return null;

  let stageText = '';
  if (installing && progress) {
    if (progress.stage === 'downloading') {
      const size = progress.total
        ? `${formatMb(progress.downloaded)} / ${formatMb(progress.total)}`
        : formatMb(progress.downloaded);
      stageText = `下载中 ${progress.percent}% · ${size}`;
    } else {
      stageText = progress.stage === 'verifying' ? '校验安装包...' : '正在启动安装...';
    }
  }

  return (
    <Modal
      open={app.dialog === 'update'}
      title="发现新版本"
      onClose={() => {
        if (!installing) app.closeDialog();
      }}
      className="modal-narrow"
    >
      <div className="upd-ver">
        <span className="tnum">v{info.currentVersion}</span>
        <span aria-hidden="true">→</span>
        <span className="upd-badge tnum">v{info.latestVersion}</span>
        {info.publishedAt && <span className="upd-date tnum">{info.publishedAt.slice(0, 10)}</span>}
      </div>

      {info.notes.trim() !== '' && <div className="upd-notes">{info.notes}</div>}

      {installing && progress && (
        <div className="upd-progress">
          <div className="upd-progress-row">
            <span>{stageText}</span>
          </div>
          <div className="upd-bar">
            <div className="upd-bar-fill" style={{ width: `${progress.percent}%` }} />
          </div>
        </div>
      )}

      <div className="upd-acts">
        <button type="button" className="pill-btn ghost" disabled={installing} onClick={app.closeDialog}>
          稍后
        </button>
        <button type="button" className="pill-btn" disabled={installing} onClick={app.startUpdate}>
          {installing ? '更新中...' : '立即更新'}
        </button>
      </div>
    </Modal>
  );
}
