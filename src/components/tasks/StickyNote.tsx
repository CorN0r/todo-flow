import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { cn } from '../../lib/cn';
import { toast } from 'sonner';
import { formatDate, isOverdue, todayISO } from '../../lib/date';
import { Flag, Calendar, Sun, Check, CheckSquare, RotateCcw, Trash2, Copy, SunDim, PauseCircle, Play, XCircle, Pin } from 'lucide-react';
import { priorityColors, priorityLabels } from '../../lib/priority';
import { useUpdateTask, useDeleteTask, useCreateTask, useToggleMyDay } from '../../hooks/useTasks';
import { useUIStore } from '../../stores/uiStore';
import { Portal } from '../shared/Portal';
import type { Task } from '../../types/task';
import { stripHtml } from '../../lib/html';
import { buildSubtaskRestoreInput, getSubtaskProgress, getSubtaskStatusRestorePatch } from '../../lib/subtask';

interface StickyNoteProps {
  task: Task;
  colors: {
    bg: string;
    border: string;
    darkBg: string;
    darkBorder: string;
    accent?: string;
    darkAccent?: string;
    divider?: string;
    darkDivider?: string;
    glassBg?: string;
    glassBorder?: string;
    tape?: string;
    darkTape?: string;
    topGlow?: string;
    darkTopGlow?: string;
  };
  rotation: number;
  isExpanded?: boolean;
  onExpand?: () => void;
}

export function StickyNote({ task, colors, rotation, onExpand }: StickyNoteProps) {
  const selectionMode = useUIStore((s) => s.selectionMode);
  const selectedTaskIds = useUIStore((s) => s.selectedTaskIds);
  const enterSelectionMode = useUIStore((s) => s.enterSelectionMode);
  const toggleTaskSelection = useUIStore((s) => s.toggleTaskSelection);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const theme = useUIStore((s) => s.theme);
  const isDark = theme === 'dark' || theme === 'glass' || theme === 'warm' || (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const isSelected = selectedTaskIds.has(task.id);
  const overdue = !task.is_suspended && !task.is_abandoned && isOverdue(task.due_date);

  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const createTask = useCreateTask();
  const toggleMyDay = useToggleMyDay();

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; rawX: number; rawY: number } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const doDelete = () => {
    const deleted = task;
    const deletedChildren = task.children || [];
    if (selectedTaskIds.has(task.id)) setSelectedTaskId(null);
    deleteTask.mutate(task.id);
    toast.success(
      () => (
        <span>
          任务已删除 &middot;{' '}
          <button
            onClick={async () => {
              const parent = await createTask.mutateAsync({
                title: deleted.title,
                description: deleted.description,
                priority: deleted.priority,
                due_date: deleted.due_date || undefined,
                tag_ids: deleted.tag_ids,
                parent_task_id: deleted.parent_task_id || undefined,
              });
              for (const child of deletedChildren) {
                const rebuilt = await createTask.mutateAsync(buildSubtaskRestoreInput(child, parent.id));
                const patch = rebuilt?.id ? getSubtaskStatusRestorePatch(child, rebuilt.id) : null;
                if (patch) updateTask.mutate(patch);
              }
              toast.dismiss();
            }}
            className="font-semibold underline underline-offset-2 px-1 text-xs"
          >
            撤销
          </button>
        </span>
      ),
      { duration: 8000 },
    );
    setContextMenu(null);
  };

  const handleDeleteClick = () => {
    if ((task.children?.length || 0) > 0) {
      setShowDeleteConfirm(true);
      return;
    }
    doDelete();
  };
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = (e: MouseEvent) => { if (menuRef.current && !menuRef.current.contains(e.target as Node)) setContextMenu(null); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [contextMenu]);

  useLayoutEffect(() => {
    if (!contextMenu || !menuRef.current) return;
    const menu = menuRef.current;
    const rect = menu.getBoundingClientRect();
    const padding = 8;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    let { x, y } = contextMenu;

    if (x + rect.width + padding > viewportW) x = viewportW - rect.width - padding;
    if (x - padding < 0) x = padding;
    if (y + rect.height + padding > viewportH) y = viewportH - rect.height - padding;
    if (y - padding < 0) y = padding;

    if (x !== contextMenu.x || y !== contextMenu.y) {
      setContextMenu(prev => prev ? { ...prev, x, y } : null);
    }
  }, [contextMenu?.x, contextMenu?.y]);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, rawX: e.clientX, rawY: e.clientY });
  };

  const isGlass = theme === 'glass';
  const surfaceBg = isGlass
    ? (colors.glassBg || 'rgba(255,255,255,0.06)')
    : (isDark ? colors.darkBg : colors.bg);
  const border = isGlass
    ? (colors.glassBorder || colors.darkBorder)
    : (isDark ? colors.darkBorder : colors.border);
  const dividerColor = isDark
    ? (colors.darkDivider || 'var(--line-hairline)')
    : (colors.divider || 'var(--line-hairline)');
  const fallbackAccent = (isDark ? colors.darkAccent : colors.accent) || colors.accent;
  const tapeBg = (isDark ? colors.darkTape : colors.tape)
    || (fallbackAccent ? `color-mix(in srgb, ${fallbackAccent} 62%, transparent)` : (isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(20, 20, 19, 0.14)'));
  const tapeEdge = isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.42)';
  const tapeTilt = rotation || -1.2;
  const menuItemCls = 'w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150';

  const subtaskProgress = getSubtaskProgress(task.children, task.children_count);
  const hasMeta = task.priority > 0 || !!task.my_day_date || !!task.due_date || subtaskProgress.rawTotal > 0;

  return (
    <div
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey) {
          e.preventDefault();
          if (selectionMode) { toggleTaskSelection(task.id); } else { enterSelectionMode(task.id); }
          return;
        }
        if (selectionMode) { toggleTaskSelection(task.id); return; }
        onExpand?.();
      }}
      onContextMenu={handleContextMenu}
      className={cn(
        'relative pt-1.5 flex flex-col cursor-pointer select-none transition-[transform,filter,opacity] duration-150 ease-out hover:-translate-y-0.5',
        task.is_completed && 'opacity-55 saturate-50',
        task.is_suspended && 'opacity-60 saturate-50',
        task.is_abandoned && 'opacity-45 saturate-50',
      )}
    >
      {/* Subtle tilted mini Washi masking tape straddling the top edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2 top-[1px] z-10 w-[48px] h-[11px] washi-tape"
        style={{
          transform: `translateX(-50%) rotate(${tapeTilt}deg)`,
          background: tapeBg,
          borderTop: `1px solid ${tapeEdge}`,
          borderBottom: `1px solid ${tapeEdge}`,
          boxShadow: isDark ? '0 2px 5px rgba(0, 0, 0, 0.24)' : '0 1px 3px rgba(30, 24, 14, 0.12)',
        }}
      />

      <div
        className={cn(
          'relative flex-1 rounded-xl border overflow-hidden flex flex-col transition-[border-color,box-shadow] duration-150 ease-out',
          isGlass && 'backdrop-blur-[14px]',
          isSelected && 'ring-1 ring-[var(--ink-primary)]',
        )}
        style={{
          background: surfaceBg,
          borderColor: border,
          boxShadow: isDark
            ? '0 3px 12px rgba(0, 0, 0, 0.24), inset 0 1px 0 rgba(255, 255, 255, 0.07)'
            : '0 2px 6px rgba(30, 28, 24, 0.055), inset 0 1px 0 rgba(255, 255, 255, 0.55)',
        }}
      >
      <div className="px-4 pt-4 pb-3.5 flex-1 flex flex-col">
        {selectionMode && (
          <div className="absolute top-3 right-3">
            <div className={cn(
              'w-4 h-4 rounded-[4px] border-[1.5px] flex items-center justify-center transition-colors',
              isSelected
                ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--action-primary-ink)]'
                : 'border-[var(--line-strong)] bg-[var(--surface-elevated)]',
            )}>
              {isSelected && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
            </div>
          </div>
        )}

        {/* Title */}
        <div className="flex items-start gap-1.5 mb-1.5 pr-4">
          {task.is_pinned && <Pin size={12} strokeWidth={1.75} className="text-[var(--ink-secondary)] mt-1 shrink-0" />}
          <span className={cn(
            'text-[14px] font-semibold tracking-[-0.01em] leading-snug flex-1 break-words text-[var(--ink-primary)]',
            task.is_completed && 'line-through text-[var(--ink-secondary)] font-normal',
          )}>
            {task.title}
          </span>
        </div>

        {/* Description preview */}
        {task.description && (
          <p className={cn(
            'text-[12px] leading-relaxed line-clamp-2 mb-2',
            isDark ? 'text-[var(--ink-primary)]/75' : 'text-[var(--ink-secondary)]',
          )}>
            {stripHtml(task.description)}
          </p>
        )}

        <div className="flex-1" />

        {/* Color-matched hairline meta footer */}
        {hasMeta && (
          <div
            className="flex items-center gap-2.5 flex-wrap pt-2.5 mt-2 border-t"
            style={{ borderColor: dividerColor }}
          >
            {task.priority > 0 && (
              <span className={cn('text-[11px] flex items-center gap-1 font-medium', priorityColors[task.priority])}>
                <Flag size={10.5} strokeWidth={1.75} />{priorityLabels[task.priority]}
              </span>
            )}
            {task.my_day_date && (
              <span className="text-[var(--signal-warning)] opacity-90" title="我的一天">
                <Sun size={11.5} strokeWidth={1.75} />
              </span>
            )}
            {task.due_date && (
              <span className={cn(
                'text-[11px] tabular-nums flex items-center gap-1',
                overdue && !task.is_completed
                  ? 'text-[var(--signal-danger)] font-medium'
                  : (isDark ? 'text-[var(--ink-primary)]/70' : 'text-[var(--ink-tertiary)]'),
              )}>
                <Calendar size={10.5} strokeWidth={1.75} />{formatDate(task.due_date)}
              </span>
            )}
            {subtaskProgress.rawTotal > 0 && (
              <span className={cn(
                'ml-auto text-[11px] tabular-nums',
                subtaskProgress.allDone
                  ? 'text-[var(--signal-success)] font-medium'
                  : (isDark ? 'text-[var(--ink-primary)]/70' : 'text-[var(--ink-tertiary)]'),
              )}>
                {subtaskProgress.label}
              </span>
            )}
          </div>
        )}
      </div>
      </div>

      {/* Context menu */}
      {contextMenu && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setContextMenu(null)} />
          <div ref={menuRef} style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-[200] popover-surface border rounded-xl p-1 w-[180px]"
            onClick={(e) => e.stopPropagation()}>
            <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1 truncate" title={task.title}>{task.title}</div>
            <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_completed: !task.is_completed }); setContextMenu(null); }} className={menuItemCls}>
              {task.is_completed ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 标记未完成</> : <><Check size={14} className="text-[var(--ink-primary)]" /> 标记完成</>}
            </button>
            <button onClick={(e) => { e.stopPropagation(); const isMyDay = task.my_day_date === todayISO(); toggleMyDay(task, !isMyDay); toast.success(isMyDay ? '已移出我的一天' : '已加入我的一天'); setContextMenu(null); }} className={menuItemCls}>
              {task.my_day_date === todayISO() ? <><SunDim size={14} className="text-[var(--ink-tertiary)]" /> 移出我的一天</> : <><Sun size={14} className="text-[var(--signal-warning)]" /> 加入我的一天</>}
            </button>
            <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_pinned: !task.is_pinned }); setContextMenu(null); }} className={menuItemCls}>
              <Pin size={14} className={task.is_pinned ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]'} /> {task.is_pinned ? '取消置顶' : '置顶'}
            </button>
            <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_suspended: !task.is_suspended, is_abandoned: false }); setContextMenu(null); }} className={menuItemCls}>
              {task.is_suspended ? <><Play size={14} className="text-[var(--ink-tertiary)]" /> 恢复</> : <><PauseCircle size={14} className="text-[var(--ink-tertiary)]" /> 挂起</>}
            </button>
            <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_abandoned: !task.is_abandoned, is_suspended: false }); setContextMenu(null); }} className={menuItemCls}>
              {task.is_abandoned ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 重新激活</> : <><XCircle size={14} className="text-[var(--signal-danger)]" /> 放弃</>}
            </button>
            <button onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(task.title); toast.success('已复制标题'); setContextMenu(null); }} className={menuItemCls}>
              <Copy size={14} className="text-[var(--ink-tertiary)]" /> 复制标题
            </button>
            {!selectionMode && (
              <button onClick={(e) => { e.stopPropagation(); enterSelectionMode(task.id); setContextMenu(null); }} className={menuItemCls}>
                <CheckSquare size={14} className="text-[var(--ink-tertiary)]" /> 多选
              </button>
            )}
            <div className="border-t border-[var(--line-hairline)] mt-1 pt-1">
              <button onClick={handleDeleteClick}
                className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors">
                <Trash2 size={14} /> 删除
              </button>
            </div>
          </div>
        </Portal>
      )}

      {/* Delete confirm dialog */}
      {showDeleteConfirm && (
        <Portal>
          <div className="fixed inset-0 z-[300] bg-[var(--scrim)] flex items-center justify-center" onClick={() => setShowDeleteConfirm(false)}>
            <div className="popover-surface border rounded-xl p-6 mx-4 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
              <p className="text-[14.5px] text-[var(--ink-primary)] mb-1.5 font-semibold">确认删除</p>
              <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed mb-5">此任务包含 {task.children?.length || 0} 个子任务，删除后将一并移除，不可恢复。</p>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowDeleteConfirm(false)}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">取消</button>
                <button onClick={() => { setShowDeleteConfirm(false); doDelete(); }}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--signal-danger)] text-white hover:opacity-90 transition-opacity font-medium">删除</button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}
