import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_TASK_STATUS_FILTER,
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

type BaseStatusFilter = Exclude<TaskStatusFilter, 'overdue'>;

const MENU_GROUPS: BaseStatusFilter[][] = [
  ['open', 'active', 'suspended'],
  ['completed', 'abandoned'],
  ['all'],
];

const FLAT_OPTIONS: BaseStatusFilter[] = MENU_GROUPS.flat();
const MENU_WIDTH = 200;

function StatusDot({ filter }: { filter: BaseStatusFilter }) {
  if (filter === 'open') {
    return (
      <span
        aria-hidden
        className="w-[7px] h-[7px] rounded-full shrink-0"
        style={{
          background: 'linear-gradient(135deg, var(--signal-info) 50%, var(--signal-warning) 50%)',
        }}
      />
    );
  }
  if (filter === 'all') {
    return (
      <span
        aria-hidden
        className="w-[7px] h-[7px] rounded-full shrink-0 border border-[var(--ink-tertiary)] opacity-75"
      />
    );
  }
  const colorByFilter: Record<Exclude<BaseStatusFilter, 'open' | 'all'>, string> = {
    active: 'var(--signal-info)',
    suspended: 'var(--signal-warning)',
    completed: 'var(--signal-success)',
    abandoned: 'var(--ink-muted)',
  };
  return (
    <span
      aria-hidden
      className="w-[7px] h-[7px] rounded-full shrink-0"
      style={{ backgroundColor: colorByFilter[filter] }}
    />
  );
}

export function TaskStatusFilterControl({ value, counts, onChange }: TaskStatusFilterControlProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState({ top: 4, left: 8 });
  const [focusedIndex, setFocusedIndex] = useState(0);
  const [lastBaseFilter, setLastBaseFilter] = useState<BaseStatusFilter>(DEFAULT_TASK_STATUS_FILTER);

  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const isOverdue = value === 'overdue';
  const displayBase: BaseStatusFilter = isOverdue ? lastBaseFilter : value;
  const isNonDefault = !isOverdue && value !== DEFAULT_TASK_STATUS_FILTER;

  const menuLabel = (filter: TaskStatusFilter) => t(`filter.status.${filter}`);
  const triggerLabel = (filter: BaseStatusFilter) =>
    filter === 'all' ? t('filter.statusShort.all') : t(`filter.status.${filter}`);

  const closeMenu = (restoreFocus = false) => {
    setOpen(false);
    if (restoreFocus) {
      triggerRef.current?.focus();
    }
  };

  const choose = (filter: BaseStatusFilter) => {
    setLastBaseFilter(filter);
    onChange(filter);
    closeMenu(false);
  };

  const toggleOverdue = () => {
    closeMenu(false);
    if (isOverdue) {
      onChange(lastBaseFilter);
      return;
    }
    setLastBaseFilter(value);
    onChange('overdue');
  };

  const toggleMenu = (button: HTMLButtonElement) => {
    if (open) {
      closeMenu(false);
      return;
    }
    const rect = button.getBoundingClientRect();
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const viewportH = typeof window !== 'undefined' ? window.innerHeight : 768;
    const left = Math.max(8, Math.min(rect.left, viewportW - MENU_WIDTH - 8));
    const estimatedHeight = 236;
    const top =
      rect.bottom + 6 + estimatedHeight > viewportH - 8 && rect.top - estimatedHeight - 6 > 8
        ? rect.top - estimatedHeight - 6
        : rect.bottom + 6;
    const initialIdx = !isOverdue ? FLAT_OPTIONS.indexOf(value) : -1;
    setFocusedIndex(initialIdx >= 0 ? initialIdx : 0);
    setMenuPosition({ top, left });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    itemRefs.current[focusedIndex]?.focus();
  }, [open, focusedIndex]);

  useEffect(() => {
    if (!open) return;
    const onResize = () => setOpen(false);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [open]);

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const count = FLAT_OPTIONS.length;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu(true);
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setFocusedIndex((prev) => (prev + 1) % count);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      setFocusedIndex((prev) => (prev - 1 + count) % count);
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      setFocusedIndex(0);
      return;
    }
    if (event.key === 'End') {
      event.preventDefault();
      setFocusedIndex(count - 1);
      return;
    }
    if (event.key === 'Tab') {
      closeMenu(false);
    }
  };

  const showOverduePill = counts.overdue > 0 || isOverdue;
  const groupOffsets = useMemo(
    () =>
      MENU_GROUPS.map((_, groupIdx) =>
        MENU_GROUPS.slice(0, groupIdx).reduce((sum, prev) => sum + prev.length, 0),
      ),
    [],
  );

  return (
    <div className="inline-flex items-center gap-1.5 shrink-0">
      {/* 统一轻量状态下拉胶囊：全屏宽保持一致，不挤压右侧工具栏 */}
      <div
        className={cn(
          'inline-flex items-center rounded-md border transition-colors duration-150',
          isOverdue
            ? 'border-[var(--line-hairline)] bg-transparent text-[var(--ink-secondary)] opacity-70 hover:opacity-100'
            : open || isNonDefault
              ? 'border-[var(--line-subtle)] bg-[var(--surface-selected)] text-[var(--ink-primary)]'
              : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/70 text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] hover:border-[var(--line-subtle)]',
        )}
      >
        <button
          ref={triggerRef}
          type="button"
          title={t('filter.statusMenu')}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={(event) => toggleMenu(event.currentTarget)}
          className={cn(
            'h-[26px] inline-flex items-center gap-1 pl-2 text-[12px] font-medium tabular-nums cursor-pointer whitespace-nowrap',
            isNonDefault ? 'pr-0.5' : 'pr-1.5',
          )}
        >
          <StatusDot filter={displayBase} />
          <span>{triggerLabel(displayBase)}</span>{' '}
          <span className="text-[var(--ink-tertiary)]">{counts[displayBase]}</span>
          <ChevronDown
            size={11.5}
            aria-hidden
            className={cn(
              'text-[var(--ink-tertiary)] opacity-75 shrink-0 transition-transform duration-150',
              open && 'rotate-180',
            )}
          />
        </button>
        {isNonDefault && (
          <button
            type="button"
            aria-label={t('filter.resetDefault')}
            title={t('filter.resetDefault')}
            onClick={() => choose(DEFAULT_TASK_STATUS_FILTER)}
            className="mr-1 w-[18px] h-[18px] rounded inline-flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-active)] transition-colors cursor-pointer"
          >
            <X size={11} aria-hidden />
          </button>
        )}
      </div>

      {/* 独立逾期警示胶囊：有逾期任务时零点击暴露，点击一键聚焦/再点退出 */}
      {showOverduePill && (
        <button
          type="button"
          aria-pressed={isOverdue}
          title={
            isOverdue
              ? t('filter.overdueExit')
              : t('filter.overdueEnter', { count: counts.overdue })
          }
          onClick={toggleOverdue}
          className={cn(
            'h-[26px] inline-flex items-center gap-1 px-2 rounded-md border text-[12px] font-medium tabular-nums transition-colors duration-150 cursor-pointer whitespace-nowrap',
            isOverdue
              ? 'bg-[var(--signal-danger-soft)] border-[var(--signal-danger)] text-[var(--signal-danger)] ring-1 ring-[var(--signal-danger)]/25'
              : 'bg-[var(--signal-danger-soft)] border-[var(--signal-danger-border)] text-[var(--signal-danger)] hover:border-[var(--signal-danger)]/55',
          )}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--signal-danger)] shrink-0" aria-hidden />
          <span>{menuLabel('overdue')}</span>{' '}
          <span>{counts.overdue}</span>
          {isOverdue && <X size={10.5} aria-hidden className="ml-0.5 opacity-80" />}
        </button>
      )}

      {open && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => closeMenu(false)} />
          <div
            role="menu"
            aria-label={t('filter.statusMenu')}
            onKeyDown={handleMenuKeyDown}
            className="fixed z-50 w-[200px] rounded-xl popover-surface border p-1"
            style={menuPosition}
          >
            {MENU_GROUPS.map((group, groupIdx) => {
              const offset = groupOffsets[groupIdx];
              return (
                <div key={group.join('-')}>
                  {groupIdx > 0 && (
                    <div
                      role="separator"
                      className="my-1 border-t border-[var(--line-hairline)]"
                    />
                  )}
                  {group.map((filter, idxInGroup) => {
                    const flatIndex = offset + idxInGroup;
                    const selected = value === filter;
                    return (
                      <button
                        key={filter}
                        ref={(el) => {
                          itemRefs.current[flatIndex] = el;
                        }}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        tabIndex={focusedIndex === flatIndex ? 0 : -1}
                        onClick={() => choose(filter)}
                        onMouseEnter={() => setFocusedIndex(flatIndex)}
                        className={cn(
                          'flex min-h-8 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] transition-colors duration-150 cursor-pointer outline-none focus-visible:ring-1 focus-visible:ring-[var(--accent-ring)]',
                          selected
                            ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                        )}
                      >
                        <StatusDot filter={filter} />
                        <span className="flex-1 truncate">{menuLabel(filter)}</span>{' '}
                        <span className="tabular-nums text-[12px] text-[var(--ink-tertiary)] text-right min-w-[26px]">
                          {counts[filter]}
                        </span>
                        <span
                          aria-hidden
                          className="w-4 inline-flex items-center justify-center shrink-0 text-[var(--ink-primary)]"
                        >
                          {selected && <Check size={13} strokeWidth={2.2} />}
                        </span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </Portal>
      )}
    </div>
  );
}
