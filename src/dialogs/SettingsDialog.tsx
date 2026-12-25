import { useRef, useState } from 'react';
import { Download, Trash2, Upload } from 'lucide-react';
import * as api from '../services/tauri';
import {
  importLxSource,
  removeLxSource,
  setLxSourceEnabled,
  type LxSourceView,
} from '../services/lxSources';
import { useLxSources } from '../hooks/useLxSources';
import { useApp } from '../state/store';
import type { AudioQuality } from '../types/music';
import { Modal } from '../components/Modal';
import { QUALITY_LABEL, QUALITY_ORDER } from '../utils/format';

const LX_PLATFORM_LABEL: Record<string, string> = {
  kw: '酷我',
  kg: '酷狗',
  tx: 'QQ',
  wy: '网易',
  mg: '咪咕',
  local: '本地',
};

function lxStatusLabel(source: LxSourceView): string {
  if (!source.enabled) return '已停用';
  if (source.status === 'ready') return '已就绪';
  if (source.status === 'error') return source.error ?? '初始化失败';
  if (source.status === 'loading') return '初始化中…';
  return '未启动';
}

export function SettingsDialog() {
  const app = useApp();
  const open = app.dialog === 'settings';
  const fileRef = useRef<HTMLInputElement>(null);
  const jsFileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [lxBusy, setLxBusy] = useState(false);
  const lxSources = useLxSources();

  const doImportLx = (file: File) => {
    setLxBusy(true);
    void file.text().then(
      (text) => {
        importLxSource(text).then(
          (meta) => {
            setLxBusy(false);
            app.showToast(`已导入音源：${meta.name}`);
          },
          (err) => {
            setLxBusy(false);
            app.showToast(String(err) || '导入音源失败');
          },
        );
      },
      () => {
        setLxBusy(false);
        app.showToast('读取音源文件失败');
      },
    );
  };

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

      <div className="set-block lx-block">
        <div className="set-row">
          <span>自定义音源</span>
          <button
            type="button"
            className="pill-btn ghost"
            disabled={lxBusy}
            onClick={() => jsFileRef.current?.click()}
          >
            <Upload size={14} />
            {lxBusy ? '导入中…' : '导入音源'}
          </button>
        </div>
        {lxSources.length === 0 ? (
          <p className="lx-hint">
            支持导入洛雪（LX Music）自定义源 .js 文件，仅用于解析网易云 / QQ 音乐的播放链接。
          </p>
        ) : (
          <ul className="lx-list">
            {lxSources.map((source) => (
              <li key={source.id} className="lx-item">
                <div className="lx-info">
                  <span className="lx-name">
                    {source.name}
                    {source.version ? ` v${source.version}` : ''}
                  </span>
                  <span className={`lx-status lx-status-${source.enabled ? source.status : 'off'}`}>
                    {lxStatusLabel(source)}
                  </span>
                  {Object.keys(source.platforms).length > 0 && (
                    <span className="lx-caps">
                      {Object.entries(source.platforms)
                        .map(
                          ([key, caps]) =>
                            `${LX_PLATFORM_LABEL[key] ?? key} ${caps.qualitys.join('/') || '—'}`,
                        )
                        .join(' · ')}
                    </span>
                  )}
                </div>
                <div className="lx-actions">
                  <input
                    type="checkbox"
                    aria-label={`启用 ${source.name}`}
                    checked={source.enabled}
                    onChange={(e) =>
                      void setLxSourceEnabled(source.id, e.target.checked).catch(() =>
                        app.showToast('操作失败'),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="lx-remove"
                    aria-label={`删除 ${source.name}`}
                    onClick={() =>
                      void removeLxSource(source.id).catch(() => app.showToast('删除失败'))
                    }
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <input
          ref={jsFileRef}
          type="file"
          accept=".js,text/javascript,application/javascript"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) doImportLx(file);
          }}
        />
      </div>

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
