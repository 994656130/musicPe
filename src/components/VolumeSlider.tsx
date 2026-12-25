import { useEffect, useState, type CSSProperties } from 'react';
import '../styles/motion-controls.css';

interface VolumeSliderProps {
  value: number;
  onChange: (v: number) => void;
  ariaLabel?: string;
  tone?: 'light' | 'dark';
  className?: string;
}

export function VolumeSlider({ value, onChange, ariaLabel = '音量', tone = 'light', className = '' }: VolumeSliderProps) {
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) return;
    const stop = () => setDragging(false);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('blur', stop);
    return () => {
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('blur', stop);
    };
  }, [dragging]);

  const pct = Math.max(0, Math.min(100, value * 100));
  const edge = dragging ? (value <= 0.001 ? 'min' : value >= 0.999 ? 'max' : '') : '';

  return (
    <div
      className={`vol-slider ${tone} ${className}`}
      data-dragging={dragging}
      data-edge={edge}
      style={{ '--vol-pct': `${pct}%` } as CSSProperties}
    >
      <div className="vol-track" aria-hidden="true">
        <div className="vol-fill" />
      </div>
      <input
        className="vol-input"
        type="range"
        min={0}
        max={1}
        step={0.01}
        value={value}
        aria-label={ariaLabel}
        aria-valuetext={`${Math.round(pct)}%`}
        onChange={(e) => onChange(Number(e.target.value))}
        onPointerDown={() => setDragging(true)}
      />
    </div>
  );
}
