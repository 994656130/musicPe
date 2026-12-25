import { useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';
import { Minus, Square, X } from 'lucide-react';
import { windowClose, windowMinimize, windowToggleMaximize } from './services/tauri';
import icon from '../src-tauri/icons/icon.png';

const controls = [
  ['最小化', Minus, windowMinimize],
  ['最大化或还原', Square, windowToggleMaximize],
  ['关闭', X, windowClose],
] as const;

export default function App() {
  const [error, setError] = useState('');
  return (
    <main>
      {isTauri() && (
        <header data-tauri-drag-region>
          {controls.map(([label, Icon, action]) => (
            <button key={label} type="button" aria-label={label} title={label}
              onClick={() => action().then(() => setError(''), () => setError('窗口操作失败'))}>
              <Icon size={15} aria-hidden="true" />
            </button>
          ))}
        </header>
      )}
      <h1><img src={icon} width="64" height="64" alt="" draggable="false" />MusicPe</h1>
      {error && <p role="alert">{error}</p>}
    </main>
  );
}
