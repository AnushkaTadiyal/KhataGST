import React from 'react';
import { ChevronDown } from 'lucide-react';

/* ============================================================
   KhataGST UI primitives — soft neo-brutalist fintech.
   Every surface uses a 1.5px black border + a SOLID offset
   shadow (no blur). Hover lifts, press sinks.
   ============================================================ */

export const cn = (...parts: Array<string | false | null | undefined>): string =>
  parts.filter(Boolean).join(' ');

/* ------------------------------------------------------------
   Card
   ------------------------------------------------------------ */
interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  /** `raised` = interactive (lifts on hover); `flat` = static. */
  interactive?: boolean;
  padding?: 'none' | 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}

const PADDING = {
  none: '',
  sm: 'p-3',
  md: 'p-5',
  lg: 'p-6',
} as const;

export const Card: React.FC<CardProps> = ({
  interactive = false,
  padding = 'md',
  className,
  children,
  ...rest
}) => (
  <div
    className={cn('nb-card', interactive && 'nb-hover cursor-pointer', PADDING[padding], className)}
    {...rest}
  >
    {children}
  </div>
);

/* ------------------------------------------------------------
   Button
   ------------------------------------------------------------ */
type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Disabled keeps the shape but drops the shadow, per spec C8. */
  block?: boolean;
}

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-ink text-white border-ink',
  accent: 'bg-green text-ink border-ink',
  secondary: 'bg-white text-ink border-ink',
  ghost: 'bg-transparent text-ink border-transparent shadow-none',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'px-3.5 py-2 text-[13px]',
  md: 'px-5 py-2.5 text-[14px]',
  lg: 'px-6 py-3 text-[15px]',
};

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  block = false,
  className,
  children,
  disabled,
  ...rest
}) => (
  <button
    type="button"
    disabled={disabled}
    className={cn(
      'nb-pill inline-flex items-center justify-center gap-2 font-semibold',
      'border-[1.5px]',
      VARIANTS[variant],
      SIZES[size],
      block && 'w-full',
      disabled
        ? 'cursor-not-allowed opacity-60 shadow-none'
        : 'nb-hover',
      className
    )}
    {...rest}
  >
    {children}
  </button>
);

/* ------------------------------------------------------------
   IconButton — circular, 44px, black border + offset shadow
   ------------------------------------------------------------ */
interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
}

export const IconButton: React.FC<IconButtonProps> = ({
  label,
  active = false,
  className,
  children,
  ...rest
}) => (
  <button
    type="button"
    aria-label={label}
    title={label}
    className={cn(
      'nb-pill nb-hover inline-flex h-11 w-11 items-center justify-center border-[1.5px] border-ink',
      active ? 'bg-green text-ink' : 'bg-white text-ink',
      className
    )}
    {...rest}
  >
    {children}
  </button>
);

/* ------------------------------------------------------------
   Badge — pill, always paired with a text label (never colour alone)
   ------------------------------------------------------------ */
export type BadgeTone = 'ok' | 'pending' | 'danger' | 'warn' | 'neutral';

const BADGE_TONES: Record<BadgeTone, string> = {
  ok: 'nb-badge-ok',
  pending: 'nb-badge-pending',
  danger: 'nb-badge-danger',
  warn: 'nb-badge-warn',
  neutral: 'bg-white text-ink',
};

export const Badge: React.FC<{
  tone?: BadgeTone;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', children, className }) => (
  <span className={cn('nb-badge px-2.5 py-1 text-[12px] border-[1.5px]', BADGE_TONES[tone], className)}>
    {children}
  </span>
);

/* ------------------------------------------------------------
   StatTile — big square tile (spec C4)
   ------------------------------------------------------------ */
type TileTone = 'green' | 'lavender' | 'ink' | 'plain';

const TILE_TONES: Record<TileTone, string> = {
  green: 'nb-tile-green',
  lavender: 'nb-tile-lavender',
  ink: 'nb-tile-ink',
  plain: 'nb-tile-plain',
};

interface StatTileProps {
  tone: TileTone;
  label: string;
  value: string | number;
  icon?: React.ReactNode;
  hint?: string;
  onClick?: () => void;
  ariaLabel?: string;
}

export const StatTile: React.FC<StatTileProps> = ({
  tone,
  label,
  value,
  icon,
  hint,
  onClick,
  ariaLabel,
}) => {
  const content = (
    <>
      {icon ? <span className="mb-1 opacity-90">{icon}</span> : null}
      <span className={cn('text-[13px] font-medium', tone === 'ink' ? 'text-white/80' : 'text-ink/80')}>
        {label}
      </span>
      <span className="text-stat-lg mt-0.5 tracking-tight">{value}</span>
      {hint ? (
        <span className={cn('mt-1 text-[12px]', tone === 'ink' ? 'text-white/70' : 'text-ink/70')}>
          {hint}
        </span>
      ) : null}
    </>
  );

  const classes = cn(
    TILE_TONES[tone],
    'flex flex-col items-start justify-center p-5 min-h-[132px] w-full text-left'
  );

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel || `${label}: ${value}`}
        className={cn(classes, 'nb-hover')}
      >
        {content}
      </button>
    );
  }

  return (
    <div className={classes} aria-label={ariaLabel || `${label}: ${value}`}>
      {content}
    </div>
  );
};

/* ------------------------------------------------------------
   SectionHeader — title + muted description + right-hand controls
   ------------------------------------------------------------ */
export const SectionHeader: React.FC<{
  title: string;
  description?: string;
  right?: React.ReactNode;
  className?: string;
}> = ({ title, description, right, className }) => (
  <div className={cn('flex flex-wrap items-end justify-between gap-3', className)}>
    <div className="min-w-0">
      <h2 className="text-section-title text-ink nb-safe-text">{title}</h2>
      {description ? (
        <p className="mt-1 text-[14px] text-muted nb-safe-text">{description}</p>
      ) : null}
    </div>
    {right ? <div className="flex flex-wrap items-center gap-2">{right}</div> : null}
  </div>
);

/* ------------------------------------------------------------
   Dropdown — native <select> styled as a pill.
   Native so it is keyboard + screen-reader correct, and so the
   filter genuinely applies to the data it is bound to.
   ------------------------------------------------------------ */
export interface DropdownOption {
  value: string;
  label: string;
}

interface DropdownProps {
  label: string;
  value: string;
  options: DropdownOption[];
  onChange: (value: string) => void;
  /** Hide the visible label but keep it for assistive tech. */
  srOnlyLabel?: boolean;
  className?: string;
}

export const Dropdown: React.FC<DropdownProps> = ({
  label,
  value,
  options,
  onChange,
  srOnlyLabel = false,
  className,
}) => {
  const id = React.useId();
  return (
    <div className={cn('relative inline-flex items-center', className)}>
      <label
        htmlFor={id}
        className={cn(
          'mr-2 text-[13px] font-medium text-muted',
          srOnlyLabel && 'sr-only'
        )}
      >
        {label}
      </label>
      <div className="relative">
        <select
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className={cn(
            'nb-pill nb-hover appearance-none border-[1.5px] border-ink bg-white',
            'pl-4 pr-9 py-2 text-[13px] font-semibold text-ink cursor-pointer'
          )}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown
          className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink"
          aria-hidden="true"
        />
      </div>
    </div>
  );
};

/* ------------------------------------------------------------
   Legend (spec C3)
   ------------------------------------------------------------ */
export const Legend: React.FC<{
  items: Array<{ kind: 'ok' | 'total' | 'pending'; label: string }>;
  className?: string;
}> = ({ items, className }) => (
  <ul className={cn('flex flex-wrap items-center gap-x-4 gap-y-1.5', className)}>
    {items.map((item) => (
      <li key={item.label} className="flex items-center gap-1.5 text-[12px] text-muted">
        <span className={cn('nb-dot', `nb-dot-${item.kind}`)} aria-hidden="true" />
        <span>{item.label}</span>
      </li>
    ))}
  </ul>
);

/* ------------------------------------------------------------
   Row-style table (spec C7): separate bordered boxes, no inner grid
   ------------------------------------------------------------ */
export const RowGroup: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className }) => (
  <div className={cn('flex flex-col gap-3', className)}>{children}</div>
);

export const RowItem: React.FC<{
  children: React.ReactNode;
  onClick?: () => void;
  className?: string;
  ariaLabel?: string;
}> = ({ children, onClick, className, ariaLabel }) => {
  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel}
        className={cn('nb-row nb-hover w-full px-4 py-4 text-left', className)}
      >
        {children}
      </button>
    );
  }
  return <div className={cn('nb-row px-4 py-4', className)}>{children}</div>;
};

/** Muted caption used above row groups and inside tiles. */
export const Label: React.FC<{ children: React.ReactNode; className?: string }> = ({
  children,
  className,
}) => <span className={cn('text-[13px] text-muted', className)}>{children}</span>;

/* ------------------------------------------------------------
   Skeleton — used for loading states (no spinners, per UI wording)
   ------------------------------------------------------------ */
export const Skeleton: React.FC<{ className?: string }> = ({ className }) => (
  <div
    className={cn('nb-card animate-pulse bg-sunken', className)}
    aria-hidden="true"
  />
);
