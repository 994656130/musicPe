import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import type { AudioQuality } from '../types/music';
import { QUALITY_LABEL } from '../utils/format';
import '../styles/motion-controls.css';

interface Props {
  value: AudioQuality;
  actual?: AudioQuality;
  tone: 'light' | 'dark';
  reducedMotion: boolean;
  onSelect: (q: AudioQuality) => void;
  buttonClassName?: string;
}

const ITEMS: { key: AudioQuality; label: string; spec: string }[] = [
  { key: 'hiRes', label: 'Hi-Res', spec: '24bit' },
  { key: 'lossless', label: '无损', spec: 'FLAC' },
  { key: 'high', label: '高品', spec: '320k' },
  { key: 'standard', label: '标准', spec: '128k' },
];

const MENU_OPEN: Keyframe[] = [
  { opacity: 0, transform: 'translate3d(-50%, 8px, 0) scale(0.92)' },
  { opacity: 1, transform: 'translate3d(-50%, -2px, 0) scale(1.015)', offset: 0.72 },
  { opacity: 1, transform: 'translate3d(-50%, 0, 0) scale(1)' },
];

const MENU_CLOSE: Keyframe[] = [
  { opacity: 1, transform: 'translate3d(-50%, 0, 0) scale(1)' },
  { opacity: 0, transform: 'translate3d(-50%, 6px, 0) scale(0.94)' },
];

export function QualityMenu({ value, actual, tone, reducedMotion, onSelect, buttonClassName = '' }: Props) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const animRef = useRef<Animation | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) {
      if (open) setMounted(true);
      return;
    }
    animRef.current?.cancel();
    animRef.current = null;
    if (reducedMotion) {
      setMounted(open);
      return;
    }
    if (open) {
      animRef.current = el.animate(MENU_OPEN, {
        duration: 240,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
      });
      return;
    }
    const anim = el.animate(MENU_CLOSE, {
      duration: 150,
      easing: 'cubic-bezier(0.4, 0, 1, 1)',
      fill: 'forwards',
    });
    animRef.current = anim;
    anim.onfinish = () => {
      if (!openRef.current) setMounted(false);
    };
  }, [open, mounted, reducedMotion]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const activeLabel = QUALITY_LABEL[actual ?? value];

  return (
    <div ref={wrapRef} className="qmenu-wrap">
      <button
        type="button"
        className={`qmenu-trigger ${buttonClassName}${open ? ' open' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="选择音质"
        onClick={() => setOpen((v) => !v)}
      >
        {activeLabel}
      </button>

      {mounted && (
        <div
          ref={menuRef}
          className={`qmenu ${tone === 'dark' ? 'dark' : 'light glass'}`}
          role="menu"
          aria-label="音质选择"
        >
          {ITEMS.map((item) => {
            const selected = item.key === value;
            return (
              <button
                key={item.key}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`qmenu-item${selected ? ' on' : ''}`}
                onClick={() => {
                  if (item.key !== value) onSelect(item.key);
                  setOpen(false);
                }}
              >
                <span className="qmenu-label">{item.label}</span>
                <span className="qmenu-spec tnum">{item.spec}</span>
                <span className="qmenu-check" aria-hidden="true">
                  {selected && <Check size={13} strokeWidth={2.4} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
