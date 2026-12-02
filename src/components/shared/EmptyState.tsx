import type { ReactNode } from 'react';

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description?: string;
}

export function EmptyState({ icon, title, description }: EmptyStateProps) {
  return (
    <div className="text-center py-16">
      <div className="mx-auto mb-3.5 text-[var(--ink-muted)] flex items-center justify-center opacity-50">
        {icon}
      </div>
      <p className="text-[14px] text-[var(--ink-secondary)] mb-1 font-medium tracking-[-0.01em]">{title}</p>
      {description && (
        <p className="text-[12.5px] text-[var(--ink-tertiary)]">{description}</p>
      )}
    </div>
  );
}
