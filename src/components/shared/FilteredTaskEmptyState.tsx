import { ListFilter } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { TaskStatusFilter } from '../../lib/taskStatusFilter';

export function FilteredTaskEmptyState({
  filter,
  onShowAll,
}: {
  filter: Exclude<TaskStatusFilter, 'all'>;
  onShowAll: () => void;
}) {
  const { t } = useTranslation();

  return (
    <div className="flex min-h-[180px] flex-col items-center justify-center py-12 text-center">
      <ListFilter size={32} strokeWidth={1.5} aria-hidden className="mb-3 text-[var(--ink-muted)]" />
      <p className="mb-4 text-[13.5px] font-medium text-[var(--ink-secondary)]">
        {t(`filter.empty.${filter}`)}
      </p>
      <button
        type="button"
        onClick={onShowAll}
        className="h-8 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] px-3.5 text-[12px] font-medium text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors pressable"
      >
        {t('filter.showAll')}
      </button>
    </div>
  );
}
