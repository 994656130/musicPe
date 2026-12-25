import type { CSSProperties } from 'react';

export interface SegmentOption<T extends string> {
  key: T;
  label: string;
}

interface Props<T extends string> {
  options: readonly SegmentOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  ariaLabel,
  className = '',
}: Props<T>) {
  const activeIndex = Math.max(
    0,
    options.findIndex((o) => o.key === value),
  );
  const style = {
    '--seg-count': options.length,
    '--seg-idx': activeIndex,
  } as CSSProperties;

  return (
    <div className={`seg${className ? ` ${className}` : ''}`} role="tablist" aria-label={ariaLabel} style={style}>
      <span className="seg-thumb" aria-hidden="true" />
      {options.map((opt) => (
        <button
          key={opt.key}
          type="button"
          role="tab"
          aria-selected={value === opt.key}
          className={`seg-btn${value === opt.key ? ' on' : ''}`}
          onClick={() => onChange(opt.key)}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}
