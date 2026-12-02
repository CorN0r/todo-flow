import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

export function SettingsSectionHeader({
  title,
  description,
  trailing,
}: {
  title: string;
  description?: string;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-3 mb-3">
      <div className="min-w-0">
        <h4 className="text-[13px] font-semibold text-[var(--ink-primary)] tracking-[-0.01em]">{title}</h4>
        {description && (
          <p className="text-[12px] text-[var(--ink-tertiary)] mt-0.5 leading-relaxed">{description}</p>
        )}
      </div>
      {trailing && <div className="shrink-0">{trailing}</div>}
    </div>
  );
}

export function SettingsCard({
  children,
  divided = false,
  className,
}: {
  children: ReactNode;
  divided?: boolean;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)]',
        divided && 'divide-y divide-[var(--line-hairline)]',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function SettingsRow({
  icon,
  title,
  description,
  control,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  control: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-4 px-4 py-3.5', className)}>
      <div className="flex items-start gap-3 min-w-0">
        {icon && <div className="text-[var(--ink-tertiary)] mt-0.5 shrink-0">{icon}</div>}
        <div className="min-w-0">
          <div className="text-[13px] font-medium text-[var(--ink-primary)]">{title}</div>
          {description && (
            <p className="text-[11.5px] text-[var(--ink-tertiary)] mt-0.5 leading-relaxed">
              {description}
            </p>
          )}
        </div>
      </div>
      <div className="shrink-0">{control}</div>
    </div>
  );
}

export function SettingsToggle({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative w-9 h-5 rounded-full transition-colors shrink-0 disabled:opacity-45',
        checked ? 'bg-[var(--action-primary)]' : 'bg-[var(--line-strong)]',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0 w-4 h-4 rounded-full shadow-xs transition-transform',
          checked ? 'bg-[var(--action-primary-ink)] translate-x-[18px]' : 'bg-[var(--surface-elevated)] translate-x-0.5',
        )}
      />
    </button>
  );
}
