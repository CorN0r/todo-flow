import { useState } from 'react';
import { Check, ListFilter } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  TASK_STATUS_FILTERS,
  type TaskStatusCounts,
  type TaskStatusFilter,
} from '../../lib/taskStatusFilter';
import { Portal } from './Portal';
import { cn } from '../../lib/cn';

interface TaskStatusFilterControlProps {
  value: TaskStatusFilter;
  counts: TaskStatusCounts;
  onChange: (value: TaskStatusFilter) => void;
}

const PRIMARY_FILTERS: TaskStatusFilter[] = ['all', 'active', 'completed'];
const SECONDARY_FILTERS: TaskStatusFilter[] = ['suspended', 'abandoned', 'overdue'];

export function TaskStatusFilterControl({ value, counts, onChange }: TaskStatusFilterControlProps) {
  const { t } = useTranslation();
  const [openMenu, setOpenMenu] = useState<'secondary' | 'compact' | null>(null);
  const [menuPosition, setMenuPosition] = useState({ top: 4, left: 8 });

  const label = (filter: TaskStatusFilter) => t(`filter.status.${filter}`);
  const labelWithCount = (filter: TaskStatusFilter) => `${label(filter)} ${counts[filter]}`;
  const selectedSecondary = SECONDARY_FILTERS.includes(value) ? value : null;
  const menuOptions = openMenu === 'compact' ? [...TASK_STATUS_FILTERS] : SECONDARY_FILTERS;

  const choose = (filter: TaskStatusFilter) => {
    onChange(filter);
    setOpenMenu(null);
  };

  const toggleMenu = (kind: 'secondary' | 'compact', button: HTMLButtonElement) => {
    if (openMenu === kind) {
      setOpenMenu(null);
      return;
    }
    const rect = button.getBoundingClientRect();
    setMenuPosition({ top: rect.bottom + 6, left: Math.max(8, rect.right - 180) });
    setOpenMenu(kind);
  };

  return (
    <>
      <div className="hidden xl:flex items-center gap-0.5" aria-label={t('filter.statusMenu')}>
        {PRIMARY_FILTERS.map((filter) => (
          <button
            key={filter}
            type="button"
            aria-pressed={value === filter}
            onClick={() => choose(filter)}
            className={cn(
              'h-[26px] inline-flex items-center px-2 rounded-md text-[12px] tabular-nums transition-colors duration-150',
              value === filter
                ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
            )}
          >
            {labelWithCount(filter)}
          </button>
        ))}
        <button
          type="button"
          aria-label={t('filter.moreStatuses')}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'secondary'}
          aria-pressed={!!selectedSecondary}
          onClick={(event) => toggleMenu('secondary', event.currentTarget)}
          className={cn(
            'h-[26px] inline-flex items-center gap-1 px-2 rounded-md text-[12px] tabular-nums transition-colors duration-150',
            selectedSecondary
              ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
              : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
          )}
        >
          <ListFilter size={12} aria-hidden />
          {selectedSecondary ? labelWithCount(selectedSecondary) : t('filter.moreStatuses')}
        </button>
      </div>

      <button
        type="button"
        aria-label={t('filter.statusMenu')}
        aria-haspopup="menu"
        aria-expanded={openMenu === 'compact'}
        onClick={(event) => toggleMenu('compact', event.currentTarget)}
        className="xl:hidden h-[28px] inline-flex items-center gap-1.5 px-2.5 rounded-md text-[12px] font-medium tabular-nums text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150"
      >
        <ListFilter size={13} aria-hidden className="text-[var(--ink-tertiary)]" />
        {labelWithCount(value)}
      </button>

      {openMenu && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setOpenMenu(null)} />
          <div
            role="menu"
            aria-label={t('filter.statusMenu')}
            className="fixed z-50 min-w-[180px] rounded-xl popover-surface border p-1"
            style={menuPosition}
          >
            {menuOptions.map((filter) => (
              <button
                key={filter}
                type="button"
                role="menuitemradio"
                aria-checked={value === filter}
                onClick={() => choose(filter)}
                className={cn(
                  'flex min-h-8 w-full items-center justify-between gap-4 rounded-lg px-2.5 text-left text-[13px] transition-colors duration-150',
                  value === filter
                    ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <span>{label(filter)}</span>
                <span className="flex items-center gap-2 tabular-nums text-[12px] text-[var(--ink-tertiary)]">
                  {counts[filter]}
                  {value === filter && <Check size={13} aria-hidden className="text-[var(--ink-primary)]" />}
                </span>
              </button>
            ))}
          </div>
        </Portal>
      )}
    </>
  );
}
