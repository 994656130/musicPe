import { Music2 } from 'lucide-react';
import type { ReactNode } from 'react';

export function Cover({
  url,
  alt = '',
  className = '',
  iconSize = 18,
}: {
  url: string | null | undefined;
  alt?: string;
  className?: string;
  iconSize?: number;
}) {
  return (
    <div className={`cover ${className}`}>
      {url ? (
        <img src={url} alt={alt} draggable={false} loading="lazy" />
      ) : (
        <span className="cover-fallback">
          <Music2 size={iconSize} aria-hidden="true" />
        </span>
      )}
    </div>
  );
}

export function PlatformDot({
  platform,
  size = 6,
  dim = false,
}: {
  platform: 'netease' | 'qqmusic';
  size?: number;
  dim?: boolean;
}) {
  return (
    <span
      className={`platform-dot${dim ? ' dim' : ''}`}
      data-platform={platform}
      style={{ width: size, height: size }}
      aria-hidden="true"
    />
  );
}

export function EmptyState({
  text,
  actionLabel,
  onAction,
  icon,
}: {
  text: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: ReactNode;
}) {
  return (
    <div className="empty">
      {icon && <div className="empty-icon">{icon}</div>}
      <p>{text}</p>
      {actionLabel && onAction && (
        <button type="button" className="pill-btn" onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
