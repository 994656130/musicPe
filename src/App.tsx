import type { CSSProperties } from 'react';
import { AppProvider, useApp } from './state/store';
import { useIsMobile } from './hooks/useMediaQuery';
import { usePalette } from './hooks/usePalette';
import { Sidebar } from './components/Sidebar';
import { PlayerCapsule } from './components/PlayerCapsule';
import { QueueDrawer } from './components/QueueDrawer';
import { ImmersivePlayer } from './components/ImmersivePlayer';
import { MobileShell } from './components/MobileShell';
import { MobileImmersive } from './components/MobileImmersive';
import { PageView } from './pages/PageView';
import { AccountDialog } from './dialogs/AccountDialog';
import { FallbackDialog } from './dialogs/FallbackDialog';
import { SettingsDialog } from './dialogs/SettingsDialog';
import { UpdateDialog } from './dialogs/UpdateDialog';

const SHELL_FALLBACK = ['#8aa6b8', '#b8c4d0', '#d8dee6', '#eef1f5'];

function DesktopShell() {
  const app = useApp();
  const pageKey = `${app.page.kind}:${app.page.platform ?? ''}:${app.page.rawId ?? ''}`;
  const activeCover = app.payload?.resolvedTrack?.coverUrl ?? app.currentTrack?.coverUrl ?? null;
  const ambient = usePalette(activeCover, SHELL_FALLBACK);
  const shellStyle = {
    '--ambient-a': ambient[0],
    '--ambient-b': ambient[1],
  } as CSSProperties;

  return (
    <div className="app" style={shellStyle}>
      <Sidebar />
      <div className="main-col">
        <div className="drag-strip" data-tauri-drag-region />
        <main className="main-scroll scroll" key={pageKey}>
          <PageView />
        </main>
      </div>
      <PlayerCapsule />
      <QueueDrawer open={app.queueOpen} />
    </div>
  );
}

function Root() {
  const app = useApp();
  const isMobile = useIsMobile();

  return (
    <div className="app-root" data-reduced-motion={app.reducedMotion}>
      {isMobile ? <MobileShell /> : <DesktopShell />}
      {app.currentTrack &&
        (isMobile ? <MobileImmersive open={app.immersive} /> : <ImmersivePlayer open={app.immersive} />)}
      <AccountDialog />
      <FallbackDialog />
      <SettingsDialog />
      <UpdateDialog />
      {app.toast && (
        <div className="toast" role="status">
          {app.toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Root />
    </AppProvider>
  );
}
