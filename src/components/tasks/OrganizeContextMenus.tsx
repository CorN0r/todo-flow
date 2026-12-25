import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowUpRight,
  CheckCheck,
  FileText,
  PauseCircle,
  Pencil,
  Play,
  Plus,
  Sun,
  SunDim,
  Tag,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Portal } from '../shared/Portal';
import type { Task } from '../../types/task';
import type { TagWithCount } from '../../types/tag';

export interface OrganizeTaskMenuState {
  x: number;
  y: number;
  task: Task;
  targetIds: string[];
}

export interface OrganizeTagMenuState {
  x: number;
  y: number;
  tag: TagWithCount;
  depth: number;
}

function useClampedMenuPosition(menu: { x: number; y: number } | null) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [adjusted, setAdjusted] = useState<{
    source: { x: number; y: number };
    coords: { x: number; y: number };
  } | null>(null);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const padding = 8;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    let { x, y } = menu;

    if (x + rect.width + padding > viewportW) x = viewportW - rect.width - padding;
    if (x < padding) x = padding;
    if (y + rect.height + padding > viewportH) y = viewportH - rect.height - padding;
    if (y < padding) y = padding;

    if (x !== menu.x || y !== menu.y) {
      setAdjusted({ source: menu, coords: { x, y } });
    }
  }, [menu]);

  const pos = menu ? (adjusted?.source === menu ? adjusted.coords : menu) : null;
  return { menuRef, pos };
}

function useDismissMenu(
  open: boolean,
  menuRef: React.RefObject<HTMLDivElement | null>,
  onClose: () => void,
) {
  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    // 捕获阶段优先拦截 Escape，关闭菜单而不误清多选或退出整理模式
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open, menuRef, onClose]);
}

const MENU_ITEM_CLS =
  'w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[12.5px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150 cursor-pointer';

export function OrganizeTaskContextMenu({
  menu,
  targetTasks,
  today,
  onClose,
  onComplete,
  onAbandon,
  onToggleSuspend,
  onToggleMyDay,
  onPromote,
  onClearTags,
  onRename,
  onOpenDetail,
  onDelete,
}: {
  menu: OrganizeTaskMenuState | null;
  targetTasks: Task[];
  today: string;
  onClose: () => void;
  onComplete: (taskIds: string[]) => void;
  onAbandon: (taskIds: string[]) => void;
  onToggleSuspend: (taskIds: string[]) => void;
  onToggleMyDay: (taskIds: string[], add: boolean) => void;
  onPromote: (taskIds: string[]) => void;
  onClearTags: (taskIds: string[]) => void;
  onRename: (taskId: string) => void;
  onOpenDetail: (taskId: string) => void;
  onDelete: (taskIds: string[]) => void;
}) {
  const { menuRef, pos } = useClampedMenuPosition(menu);
  useDismissMenu(Boolean(menu), menuRef, onClose);

  if (!menu || !pos || targetTasks.length === 0) return null;

  const isBatch = targetTasks.length > 1;
  const targetIds = targetTasks.map((t) => t.id);
  const allSuspended = targetTasks.every((t) => t.is_suspended);
  const allInMyDay = targetTasks.every((t) => t.my_day_date === today);
  const promotableIds = targetTasks.filter((t) => t.parent_task_id !== null).map((t) => t.id);
  const hasAnyTags = targetTasks.some((t) => t.tag_ids.length > 0);

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[190]"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
        aria-hidden="true"
      />
      <div
        ref={menuRef}
        role="menu"
        data-testid="organize-task-context-menu"
        style={{ left: pos.x, top: pos.y }}
        className="fixed z-[220] popover-surface border rounded-xl p-1 w-[192px]"
      >
        <div
          className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1 truncate"
          title={isBatch ? `已选 ${targetTasks.length} 项任务` : menu.task.title}
        >
          {isBatch ? `已选 ${targetTasks.length} 项任务` : menu.task.title}
        </div>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onComplete(targetIds);
          }}
          className={MENU_ITEM_CLS}
        >
          <CheckCheck size={14} className="text-[var(--signal-success)] shrink-0" />
          <span>{isBatch ? `完成 ${targetTasks.length} 项` : '标记完成'}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onAbandon(targetIds);
          }}
          className={MENU_ITEM_CLS}
        >
          <XCircle size={14} className="text-[var(--signal-warning)] shrink-0" />
          <span>{isBatch ? `放弃 ${targetTasks.length} 项` : '放弃任务'}</span>
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onToggleSuspend(targetIds);
          }}
          className={MENU_ITEM_CLS}
        >
          {allSuspended ? (
            <>
              <Play size={14} className="text-[var(--ink-tertiary)] shrink-0" />
              <span>恢复挂起</span>
            </>
          ) : (
            <>
              <PauseCircle size={14} className="text-[var(--ink-tertiary)] shrink-0" />
              <span>暂缓 / 挂起</span>
            </>
          )}
        </button>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onToggleMyDay(targetIds, !allInMyDay);
          }}
          className={MENU_ITEM_CLS}
        >
          {allInMyDay ? (
            <>
              <SunDim size={14} className="text-[var(--ink-tertiary)] shrink-0" />
              <span>移出我的一天</span>
            </>
          ) : (
            <>
              <Sun size={14} className="text-[var(--signal-warning)] shrink-0" />
              <span>加入我的一天</span>
            </>
          )}
        </button>

        {promotableIds.length > 0 && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onPromote(promotableIds);
            }}
            className={MENU_ITEM_CLS}
          >
            <ArrowUpRight size={14} className="text-[var(--accent-ink)] shrink-0" />
            <span>转为独立任务</span>
          </button>
        )}

        {hasAnyTags && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onClearTags(targetIds);
            }}
            className={MENU_ITEM_CLS}
          >
            <Tag size={14} className="text-[var(--ink-tertiary)] shrink-0" />
            <span>清除标签</span>
          </button>
        )}

        {!isBatch && (
          <>
            <div className="border-t border-[var(--line-hairline)] my-1" />
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onRename(menu.task.id);
              }}
              className={MENU_ITEM_CLS}
            >
              <Pencil size={14} className="text-[var(--ink-tertiary)] shrink-0" />
              <span>重命名</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onClose();
                onOpenDetail(menu.task.id);
              }}
              className={MENU_ITEM_CLS}
            >
              <FileText size={14} className="text-[var(--ink-tertiary)] shrink-0" />
              <span>查看详情</span>
            </button>
          </>
        )}

        <div className="border-t border-[var(--line-hairline)] mt-1 pt-1">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onDelete(targetIds);
            }}
            className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[12.5px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors duration-150 cursor-pointer"
          >
            <Trash2 size={14} className="shrink-0" />
            <span>{isBatch ? `删除 ${targetTasks.length} 项` : '删除任务'}</span>
          </button>
        </div>
      </div>
    </Portal>
  );
}

export function OrganizeTagContextMenu({
  menu,
  onClose,
  onRename,
  onAddChild,
}: {
  menu: OrganizeTagMenuState | null;
  onClose: () => void;
  onRename: (tag: TagWithCount) => void;
  onAddChild: (parentTag: TagWithCount) => void;
}) {
  const { menuRef, pos } = useClampedMenuPosition(menu);
  useDismissMenu(Boolean(menu), menuRef, onClose);

  if (!menu || !pos) return null;

  return (
    <Portal>
      <div
        className="fixed inset-0 z-[190]"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
        aria-hidden="true"
      />
      <div
        ref={menuRef}
        role="menu"
        data-testid="organize-tag-context-menu"
        style={{ left: pos.x, top: pos.y }}
        className="fixed z-[220] popover-surface border rounded-xl p-1 w-[164px]"
      >
        <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1 flex items-center gap-1.5">
          <span
            className="w-[7px] h-[7px] rounded-full shrink-0"
            style={{ backgroundColor: menu.tag.color }}
          />
          <span className="truncate">{menu.tag.name}</span>
        </div>

        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onRename(menu.tag);
          }}
          className={MENU_ITEM_CLS}
        >
          <Pencil size={13.5} className="text-[var(--ink-tertiary)] shrink-0" />
          <span>重命名标签</span>
        </button>

        {menu.depth === 0 && (
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onAddChild(menu.tag);
            }}
            className={MENU_ITEM_CLS}
          >
            <Plus size={13.5} className="text-[var(--ink-tertiary)] shrink-0" />
            <span>添加子标签</span>
          </button>
        )}
      </div>
    </Portal>
  );
}
