import { isTauri } from '@tauri-apps/api/core';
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
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M5.25 5.25L10.75 10.75M10.75 5.25L5.25 10.75"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <button
        type="button"
        className="win-dot min"
        aria-label="最小化"
        title="最小化"
        onClick={() => void windowMinimize().catch(() => {})}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path
            d="M4.5 8H11.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
          />
        </svg>
      </button>
      <button
        type="button"
        className="win-dot max"
        aria-label="最大化或还原"
        title="最大化或还原"
        onClick={() => void windowToggleMaximize().catch(() => {})}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M5.1 5.1H9.3L5.1 9.3Z" fill="currentColor" />
          <path d="M10.9 10.9H6.7L10.9 6.7Z" fill="currentColor" />
        </svg>
      </button>
    </div>
  );
}
