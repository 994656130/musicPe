import { useCallback, useEffect, useState } from 'react';
import { LogOut, RefreshCw } from 'lucide-react';
import * as api from '../services/tauri';
import { useApp } from '../state/store';
import type { AuthAccount, Platform, QrLoginSession } from '../types/music';
import { Modal } from '../components/Modal';
import { Cover, PlatformDot } from '../components/Cover';
import { platformName } from '../utils/format';

export function AccountDialog() {
  const app = useApp();
  const [platform, setPlatform] = useState<Platform>('netease');
  const open = app.dialog === 'account';
  const account = app.accounts.find((a) => a.platform === platform && a.isLoggedIn);

  return (
    <Modal open={open} title="账号" onClose={app.closeDialog} className="modal-narrow">
      <div className="seg modal-seg" role="tablist" aria-label="平台">
        {(['netease', 'qqmusic'] as const).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={platform === p}
            className={`seg-btn${platform === p ? ' on' : ''}`}
            onClick={() => setPlatform(p)}
          >
            {platformName(p)}
          </button>
        ))}
      </div>

      {open &&
        (account ? (
          <AccountPanel account={account} />
        ) : (
          <>
            <QrLogin key={platform} platform={platform} />
            <CookieForm key={`${platform}-cookie`} platform={platform} />
          </>
        ))}
    </Modal>
  );
}

function AccountPanel({ account }: { account: AuthAccount }) {
  const app = useApp();
  const [busy, setBusy] = useState(false);

  const logout = () => {
    setBusy(true);
    api.logoutAccount(account.platform).then(
      () => {
        setBusy(false);
        app.refreshAccounts();
        app.showToast('已退出登录');
      },
      () => {
        setBusy(false);
        app.showToast('退出失败');
      },
    );
  };

  return (
    <div className="acc-panel">
      <div className="acc-card">
        <Cover url={account.avatarUrl} className="acc-card-avatar" iconSize={22} />
        <div className="min0">
          <div className="acc-card-name ellipsis">{account.nickname}</div>
          <div className="acc-card-sub ellipsis">
            <PlatformDot platform={account.platform} size={6} />
            {account.vipLabel ?? platformName(account.platform)}
          </div>
        </div>
      </div>
      <button type="button" className="pill-btn ghost" disabled={busy} onClick={logout}>
        <LogOut size={14} />
        退出登录
      </button>
    </div>
  );
}

function QrLogin({ platform }: { platform: Platform }) {
  const { refreshAccounts, showToast } = useApp();
  const [session, setSession] = useState<QrLoginSession | null>(null);
  const [state, setState] = useState<'waiting' | 'scanned' | 'expired' | 'error'>('waiting');
  const [scannedName, setScannedName] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  const restart = useCallback(() => {
    setSession(null);
    setState('waiting');
    setScannedName(null);
    setRound((r) => r + 1);
  }, []);

  useEffect(() => {
    let alive = true;
    api.startQrLogin(platform).then(
      (s) => {
        if (alive) setSession(s);
      },
      () => {
        if (alive) setState('error');
      },
    );
    return () => {
      alive = false;
    };
  }, [platform, round]);

  useEffect(() => {
    if (!session) return;
    let alive = true;
    let timer = 0;
    const poll = () => {
      api.pollQrLogin(platform, session.key).then(
        (res) => {
          if (!alive) return;
          if (res.status === 'confirmed') {
            refreshAccounts();
            showToast('登录成功');
            return;
          }
          if (res.status === 'expired') {
            setState('expired');
            return;
          }
          if (res.status === 'scanned') {
            setState('scanned');
            setScannedName(res.data.nickname);
          }
          timer = window.setTimeout(poll, 2000);
        },
        () => {
          if (alive) timer = window.setTimeout(poll, 2000);
        },
      );
    };
    timer = window.setTimeout(poll, 2000);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [session, platform, refreshAccounts, showToast]);

  return (
    <div className="qr-panel">
      {state === 'error' ? (
        <p className="qr-tip">二维码获取失败</p>
      ) : state === 'expired' ? (
        <p className="qr-tip">二维码已过期</p>
      ) : session ? (
        <img className="qr-img" src={session.qrImageDataUrl} alt="登录二维码" draggable={false} />
      ) : (
        <div className="qr-img qr-placeholder" />
      )}
      <p className="qr-status">
        {state === 'scanned' ? (scannedName ? `已扫描，请在手机上确认 · ${scannedName}` : '已扫描，请在手机上确认') : '扫码登录'}
      </p>
      {(state === 'expired' || state === 'error') && (
        <button type="button" className="pill-btn ghost" onClick={restart}>
          <RefreshCw size={13} />
          重新获取
        </button>
      )}
    </div>
  );
}

function CookieForm({ platform }: { platform: Platform }) {
  const app = useApp();
  const [cookie, setCookie] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = () => {
    const value = cookie.trim();
    if (!value) return;
    setBusy(true);
    api.loginWithCookie(platform, value).then(
      () => {
        setBusy(false);
        setCookie('');
        app.refreshAccounts();
        app.showToast('登录成功');
      },
      () => {
        setBusy(false);
        app.showToast('登录信息无效');
      },
    );
  };

  return (
    <div className="cookie-form">
      <label className="field-label" htmlFor="cookie-input">
        Cookie 登录
      </label>
      <textarea
        id="cookie-input"
        className="cookie-input"
        rows={3}
        value={cookie}
        placeholder="粘贴 Cookie"
        onChange={(e) => setCookie(e.target.value)}
      />
      <button type="button" className="pill-btn" disabled={busy || !cookie.trim()} onClick={submit}>
        登录
      </button>
    </div>
  );
}
