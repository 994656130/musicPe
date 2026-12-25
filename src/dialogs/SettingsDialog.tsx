import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import * as api from '../services/tauri';
import { useApp } from '../state/store';
import type { AudioQuality } from '../types/music';
import { Modal } from '../components/Modal';
import { QUALITY_LABEL, QUALITY_ORDER } from '../utils/format';

export function SettingsDialog() {
  const app = useApp();
  const open = app.dialog === 'settings';
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const doExport = () => {
    setBusy(true);
    api.exportBackup(false).then(
      (json) => {
        setBusy(false);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'musicpe-backup.json';
        a.click();
        URL.revokeObjectURL(url);
        app.showToast('备份已导出');
      },
      () => {
        setBusy(false);
        app.showToast('导出失败');
      },
    );
  };

  const doImport = (file: File) => {
    setBusy(true);
    void file.text().then((text) => {
      api.importBackup(text, false).then(
        () => {
          setBusy(false);
          app.showToast('备份已导入');
          app.reloadFromStore();
        },
        () => {
          setBusy(false);
          app.showToast('导入失败');
        },
      );
    });
  };

  return (
    <Modal open={open} title="设置" onClose={app.closeDialog} className="modal-narrow">
      <div className="set-row">
        <label htmlFor="settings-quality">默认音质</label>
        <select
          id="settings-quality"
          name="preferredQuality"
          className="set-select"
          value={app.settings.preferredQuality}
          onChange={(e) => app.patchSettings({ preferredQuality: e.target.value as AudioQuality })}
        >
          {QUALITY_ORDER.map((q) => (
            <option key={q} value={q}>
              {QUALITY_LABEL[q]}
            </option>
          ))}
        </select>
      </div>

      <div className="set-block">
        <div className="set-row">
          <span>缓存上限</span>
          <span className="tnum">{app.settings.cacheLimitMb} MB</span>
        </div>
        <input
          type="range"
          min={64}
          max={4096}
          step={64}
          value={app.settings.cacheLimitMb}
          aria-label="缓存上限"
          onChange={(e) => app.patchSettings({ cacheLimitMb: Number(e.target.value) })}
        />
      </div>

      <label className="set-row set-switch">
        <span>减弱动效</span>
        <input
          type="checkbox"
          checked={app.settings.reducedMotion}
          onChange={(e) => app.patchSettings({ reducedMotion: e.target.checked })}
        />
      </label>

      <label className="set-row set-switch">
        <span>关闭时最小化到托盘</span>
        <input
          type="checkbox"
          checked={app.settings.minimizeToTray}
          onChange={(e) => app.patchSettings({ minimizeToTray: e.target.checked })}
        />
      </label>

      <div className="set-backup">
        <button type="button" className="pill-btn ghost" disabled={busy} onClick={doExport}>
          <Download size={14} />
          导出备份
        </button>
        <button type="button" className="pill-btn ghost" disabled={busy} onClick={() => fileRef.current?.click()}>
          <Upload size={14} />
          导入备份
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) doImport(file);
          }}
        />
      </div>

      <div className="set-version">
        <span className="set-ver-label">
          版本 <span className="tnum">v{app.appVersion}</span>
          {app.updateInfo?.hasUpdate && <span className="set-ver-dot" aria-label="有新版本" />}
        </span>
        <button
          type="button"
          className="pill-btn ghost set-ver-btn"
          disabled={app.updateChecking || app.updateInstalling}
          onClick={() =>
            app.updateInfo?.hasUpdate ? app.openDialog('update') : app.checkForUpdates(true)
          }
        >
          {app.updateChecking
            ? '检查中...'
            : app.updateInfo?.hasUpdate
              ? `更新至 v${app.updateInfo.latestVersion}`
              : '检查更新'}
        </button>
      </div>
    </Modal>
  );
}
