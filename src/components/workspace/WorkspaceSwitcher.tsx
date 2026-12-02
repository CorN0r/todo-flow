import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Layers, Settings2 } from 'lucide-react';
import '../../i18n';
import { getRepositories } from '../../domain/repositories/current';
import type { WorkspaceInfo } from '../../domain/models/workspace';
import { useWorkspaces, useWorkspaceActions } from '../../hooks/useWorkspaces';
import { cn } from '../../lib/cn';
import { Portal } from '../shared/Portal';
import { menuSurface } from './popupSurface';
import { WorkspaceManagerDialog } from './WorkspaceManagerDialog';

interface MenuPlacement {
  left: number;
  top: number;
  width: number;
}

export function WorkspaceSwitcher({ collapsed, fallback }: { collapsed: boolean; fallback?: React.ReactNode }) {
  const { t } = useTranslation();
  const { data: workspaces } = useWorkspaces();
  const actions = useWorkspaceActions();
  const [open, setOpen] = useState(false);
  const [menuAt, setMenuAt] = useState<MenuPlacement | null>(null);
  const [managerOpen, setManagerOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (getRepositories().platform.kind !== 'desktop') return <>{fallback}</>;
  const list = workspaces ?? [];
  const active = list.find((workspace) => workspace.is_active) ?? list[0];
  if (!active) return <>{fallback}</>;

  const toggleMenu = (event: React.MouseEvent<HTMLButtonElement>) => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    setMenuAt(
      collapsed
        ? { left: rect.right + 6, top: rect.top, width: 216 }
        : { left: rect.left, top: rect.bottom + 6, width: Math.max(rect.width, 200) },
    );
    setOpen(true);
  };

  const choose = (workspace: WorkspaceInfo) => {
    setOpen(false);
    if (!workspace.is_active) void actions.activate(workspace.id);
  };

  const menu = open && menuAt && (
    <Portal>
      <div className="fixed inset-0 z-[190]" onClick={() => setOpen(false)} aria-hidden="true" data-testid="workspace-menu-backdrop" />
      <div
        role="menu"
        aria-label={t('workspace.switcherLabel', { name: active.name })}
        style={{ left: menuAt.left, top: menuAt.top, width: menuAt.width }}
        className={cn('fixed z-[200] rounded-xl p-1.5', menuSurface())}
        data-testid="workspace-menu"
      >
        {list.map((workspace) => (
          <button
            key={workspace.id}
            type="button"
            role="menuitem"
            onClick={() => choose(workspace)}
            className={cn(
              'w-full h-8 flex items-center gap-2 px-2.5 rounded-lg text-[13px] text-left transition-colors duration-150',
              workspace.is_active
                ? 'bg-[rgba(17,19,24,0.06)] sidebar-selected font-medium'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
            )}
            aria-current={workspace.is_active ? 'true' : undefined}
            data-testid="workspace-menu-item"
          >
            <Layers size={13.5} strokeWidth={1.75} className="shrink-0 opacity-80" />
            <span className="flex-1 truncate">{workspace.name}</span>
            {workspace.is_active && <span className="shrink-0 text-[11px] opacity-70">{t('workspace.current')}</span>}
          </button>
        ))}
        <div className="my-1 h-px bg-[var(--line-hairline)]" />
        <button
          type="button"
          role="menuitem"
          onClick={() => { setOpen(false); setManagerOpen(true); }}
          className="w-full h-8 flex items-center gap-2 px-2.5 rounded-lg text-[13px] text-left text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150"
          data-testid="workspace-open-manager"
        >
          <Settings2 size={13.5} strokeWidth={1.75} />
          <span className="flex-1">{t('workspace.manage')}</span>
        </button>
        <p className="px-2.5 pt-1.5 pb-1 text-[11px] leading-relaxed text-[var(--ink-tertiary)]">
          <span className="block">{t('workspace.restartHint')}</span>
          <span className="block">{t('workspace.reminderHint')}</span>
        </p>
      </div>
    </Portal>
  );

  if (collapsed) {
    return (
      <div className="shrink-0 w-full flex flex-col items-center">
        <button
          type="button"
          onClick={toggleMenu}
          aria-haspopup="menu"
          aria-expanded={open}
          title={active.name}
          aria-label={t('workspace.switcherLabel', { name: active.name })}
          className={cn(
            'mt-1.5 p-2 rounded-lg text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150 pressable',
            open && 'bg-[var(--surface-hover)] text-[var(--ink-primary)]',
          )}
          data-testid="workspace-switcher-collapsed"
        >
          <Layers size={16} strokeWidth={1.75} />
          <span className="sr-only">{active.name}</span>
        </button>
        <div className="mt-2 w-8 border-t border-[var(--line-hairline)]" />
        {menu}
        <WorkspaceManagerDialog open={managerOpen} onClose={() => setManagerOpen(false)} />
      </div>
    );
  }

  return (
    <div className="shrink-0 flex-1 min-w-0">
      <button
        type="button"
        onClick={toggleMenu}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('workspace.switcherLabel', { name: active.name })}
        className={cn(
          'w-full h-8 flex items-center gap-2 px-2 rounded-lg text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150',
          open && 'bg-[var(--surface-hover)]',
        )}
        data-testid="workspace-switcher"
      >
        <Layers size={13.5} strokeWidth={1.75} className="text-[var(--ink-secondary)] shrink-0" />
        <span className="flex-1 text-left truncate">{active.name}</span>
        <ChevronDown size={13} className={cn('text-[var(--ink-tertiary)] shrink-0 transition-transform duration-150', open && 'rotate-180')} />
      </button>
      {menu}
      <WorkspaceManagerDialog open={managerOpen} onClose={() => setManagerOpen(false)} />
    </div>
  );
}
