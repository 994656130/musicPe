import { isTauri } from '@tauri-apps/api/core';
import { Minus, Square, X } from 'lucide-react';
import { windowClose, windowMinimize, windowToggleMaximize } from '../services/tauri';

export function WindowDots() {
  if (!isTauri()) return <div className="win-dots-gap" />;
  return (
    <div className="win-dots" data-tauri-drag-region>
      <button
        type="button"
        className="win-dot close"
        aria-label="关闭"
        title="关闭"
        onClick={() => void windowClose().catch(() => {})}
      >
        <X size={7} strokeWidth={3} />
      </button>
      <button
        type="button"
        className="win-dot min"
        aria-label="最小化"
        title="最小化"
        onClick={() => void windowMinimize().catch(() => {})}
      >
        <Minus size={7} strokeWidth={3} />
      </button>
      <button
        type="button"
        className="win-dot max"
        aria-label="最大化或还原"
        title="最大化或还原"
        onClick={() => void windowToggleMaximize().catch(() => {})}
      >
        <Square size={6} strokeWidth={3} />
      </button>
    </div>
  );
}
