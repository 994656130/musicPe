import { useEffect, useId, useLayoutEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Check, Disc, Disc3, Repeat, Repeat1, Shuffle, Square } from 'lucide-react';
import type { CoverStyle, PlaybackMode } from '../state/store';
import { CrossfadeCover } from './MotionPrimitives';
import '../styles/motion-controls.css';

interface StageProps {
  url: string | null | undefined;
  style: CoverStyle;
  playing: boolean;
  reducedMotion: boolean;
  iconSize?: number;
  className?: string;
}

export function AlbumCoverStage({
  url,
  style,
  playing,
  reducedMotion,
  iconSize = 44,
  className = '',
}: StageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const armGradId = useId();

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (reducedMotion || style !== 'square') return;
    const el = stageRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const nx = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
    const ny = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
    el.style.setProperty('--rx', `${(-ny * 9).toFixed(2)}deg`);
    el.style.setProperty('--ry', `${(nx * 9).toFixed(2)}deg`);
    el.style.setProperty('--gx', `${((nx + 0.5) * 100).toFixed(1)}%`);
    el.style.setProperty('--gy', `${((ny + 0.5) * 100).toFixed(1)}%`);
  };

  const onPointerLeave = () => {
    const el = stageRef.current;
    if (!el) return;
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--gx', '50%');
    el.style.setProperty('--gy', '20%');
  };

  return (
    <div
      ref={stageRef}
      className={`cover-stage mode-${style}${playing ? ' playing' : ''}${className ? ` ${className}` : ''}`}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
    >
      {style === 'square' && (
        <div className="stage-square">
          <CrossfadeCover url={url} className="imm-cover" iconSize={iconSize} reducedMotion={reducedMotion} />
          <span className="stage-glare" aria-hidden="true" />
        </div>
      )}

      {style === 'vinyl' && (
        <div className="stage-vinyl">
          <div className="vinyl-platter">
            <div className="vinyl-grooves" aria-hidden="true" />
            <div className="vinyl-art-ring">
              <CrossfadeCover url={url} className="vinyl-art" iconSize={Math.round(iconSize * 0.72)} reducedMotion={reducedMotion} />
            </div>
            <span className="vinyl-spindle" aria-hidden="true" />
          </div>
          <div className="vinyl-arm" aria-hidden="true">
            <svg viewBox="0 0 120 156" className="vinyl-arm-svg">
              <defs>
                <linearGradient id={armGradId} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#f3f4f6" />
                  <stop offset="50%" stopColor="#cbd5e1" />
                  <stop offset="100%" stopColor="#64748b" />
                </linearGradient>
              </defs>
              <circle cx="88" cy="24" r="15" fill="rgba(15, 23, 42, 0.72)" stroke="rgba(255, 255, 255, 0.24)" strokeWidth="1.5" />
              <circle cx="88" cy="24" r="7.5" fill={`url(#${armGradId})`} />
              <path
                d="M86 30 L74 98 Q72 108 63 116 L46 130"
                fill="none"
                stroke={`url(#${armGradId})`}
                strokeWidth="4.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <rect
                x="35"
                y="124"
                width="17"
                height="10"
                rx="3"
                transform="rotate(-38 43 129)"
                fill="#e2e8f0"
                stroke="rgba(15, 23, 42, 0.55)"
                strokeWidth="1.2"
              />
            </svg>
          </div>
        </div>
      )}

      {style === 'disc' && (
        <div className="stage-disc">
          <div className="disc-platter">
            <CrossfadeCover url={url} className="disc-art" iconSize={iconSize} reducedMotion={reducedMotion} />
            <span className="disc-rim" aria-hidden="true" />
            <span className="disc-hub" aria-hidden="true" />
          </div>
        </div>
      )}
    </div>
  );
}

const STYLE_ITEMS: { key: CoverStyle; label: string; Icon: typeof Square }[] = [
  { key: 'square', label: '经典方封', Icon: Square },
  { key: 'vinyl', label: '黑胶唱片', Icon: Disc3 },
  { key: 'disc', label: '旋转光碟', Icon: Disc },
];

const POP_OPEN: Keyframe[] = [
  { opacity: 0, transform: 'translate3d(-50%, 8px, 0) scale(0.92)' },
  { opacity: 1, transform: 'translate3d(-50%, -2px, 0) scale(1.015)', offset: 0.72 },
  { opacity: 1, transform: 'translate3d(-50%, 0, 0) scale(1)' },
];

const POP_CLOSE: Keyframe[] = [
  { opacity: 1, transform: 'translate3d(-50%, 0, 0) scale(1)' },
  { opacity: 0, transform: 'translate3d(-50%, 6px, 0) scale(0.94)' },
];

export function CoverStyleMenu({
  value,
  reducedMotion,
  onSelect,
  buttonClassName = 'imm-ctrl',
}: {
  value: CoverStyle;
  reducedMotion: boolean;
  onSelect: (style: CoverStyle) => void;
  buttonClassName?: string;
}) {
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
      animRef.current = el.animate(POP_OPEN, {
        duration: 240,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
      });
      return;
    }
    const anim = el.animate(POP_CLOSE, {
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
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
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

  const ActiveIcon = value === 'vinyl' ? Disc3 : value === 'disc' ? Disc : Square;

  return (
    <div ref={wrapRef} className="qmenu-wrap">
      <button
        type="button"
        className={`${buttonClassName}${open ? ' on' : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="切换唱片形态"
        title="唱片形态"
        onClick={() => setOpen((v) => !v)}
      >
        <span key={value} className="mode-glyph">
          <ActiveIcon size={18} />
        </span>
      </button>

      {mounted && (
        <div ref={menuRef} className="qmenu dark style-menu" role="menu" aria-label="唱片形态">
          {STYLE_ITEMS.map(({ key, label, Icon }) => {
            const selected = key === value;
            return (
              <button
                key={key}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                className={`qmenu-item style-item${selected ? ' on' : ''}`}
                onClick={() => {
                  onSelect(key);
                  setOpen(false);
                }}
              >
                <span className="style-item-main">
                  <Icon size={14} />
                  <span>{label}</span>
                </span>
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

export function PlaybackModeIcon({ mode, size = 16 }: { mode: PlaybackMode; size?: number }) {
  return (
    <span key={mode} className="mode-glyph" aria-hidden="true">
      {mode === 'single' ? <Repeat1 size={size} /> : mode === 'shuffle' ? <Shuffle size={size} /> : <Repeat size={size} />}
    </span>
  );
}
