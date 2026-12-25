import { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { useUpdateTask, useDeleteTask, useCreateTask, useReorderTasks } from '../../hooks/useTasks';
import { useUIStore } from '../../stores/uiStore';
import { cn } from '../../lib/cn';
import { toast } from 'sonner';
import { priorityColors } from '../../lib/priority';
import { Flag, Pin, Check, CheckSquare, RotateCcw, Trash2, PauseCircle, XCircle, Sparkles } from 'lucide-react';
import { DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Task } from '../../types/task';
import { TaskDetail } from '../tasks/TaskDetail';
import { Portal } from '../shared/Portal';
import { mergeVisibleTaskOrder } from '../../lib/taskOrder';
import { isOverdue } from '../../lib/date';
import { buildSubtaskRestoreInput, getSubtaskProgress, getSubtaskStatusRestorePatch } from '../../lib/subtask';

interface UnifiedLayoutProps {
  tasks: Task[];
  reorderScope?: Task[];
}

export function UnifiedLayout({ tasks, reorderScope = tasks }: UnifiedLayoutProps) {
  const selectedTaskId = useUIStore((s) => s.selectedTaskId);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const selectionMode = useUIStore((s) => s.selectionMode);
  const enterSelectionMode = useUIStore((s) => s.enterSelectionMode);
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const createTask = useCreateTask();
  const reorderTasks = useReorderTasks();
  const selectedTask = tasks.find(
    (t) => t.id === selectedTaskId || (t.children || []).some((c) => c.id === selectedTaskId),
  );

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }));

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = tasks.findIndex((t) => t.id === active.id);
    const newIndex = tasks.findIndex((t) => t.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(tasks, oldIndex, newIndex);
    const mergedOrder = mergeVisibleTaskOrder(reorderScope, reordered);
    reorderTasks.mutate(mergedOrder.map((t, i) => ({ id: t.id, sort_order: i, parent_task_id: t.parent_task_id })));
  };

  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number; rawX: number; rawY: number; task: Task } | null>(null);
  const ctxMenuRef = useRef<HTMLDivElement>(null);
  const [deleteConfirmTask, setDeleteConfirmTask] = useState<Task | null>(null);

  const doDelete = (t: Task) => {
    const deletedChildren = t.children || [];
    setCtxMenu(null);
    setSelectedTaskId(null);
    deleteTask.mutate(t.id);
    toast.success(() => (
      <span>
        任务已删除 &middot;{' '}
        <button
          onClick={async () => {
            const parent = await createTask.mutateAsync({
              title: t.title,
              description: t.description,
              priority: t.priority,
              due_date: t.due_date || undefined,
              tag_ids: t.tag_ids,
              parent_task_id: t.parent_task_id || undefined,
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
    ), { duration: 8000 });
  };

  const handleDeleteClick = (t: Task) => {
    if ((t.children?.length || 0) > 0) {
      setDeleteConfirmTask(t);
      return;
    }
    doDelete(t);
  };
  useEffect(() => {
    if (!ctxMenu) return;
    const close = (e: MouseEvent) => { if (ctxMenuRef.current && !ctxMenuRef.current.contains(e.target as Node)) setCtxMenu(null); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [ctxMenu]);

  useLayoutEffect(() => {
    if (!ctxMenu || !ctxMenuRef.current) return;
    const menu = ctxMenuRef.current;
    const rect = menu.getBoundingClientRect();
    const padding = 8;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    let { x, y } = ctxMenu;

    if (x + rect.width + padding > viewportW) x = viewportW - rect.width - padding;
    if (x - padding < 0) x = padding;
    if (y + rect.height + padding > viewportH) y = viewportH - rect.height - padding;
    if (y - padding < 0) y = padding;

    if (x !== ctxMenu.x || y !== ctxMenu.y) {
      setCtxMenu(prev => prev ? { ...prev, x, y } : null);
    }
  }, [ctxMenu]);

  const [leftWidth, setLeftWidth] = useState(() => Number(localStorage.getItem('unifiedLeftWidth')) || 272);
  const handleResizeStart = (e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = leftWidth;
    const onMove = (ev: MouseEvent) => {
      setLeftWidth(Math.max(196, Math.min(480, startW + ev.clientX - startX)));
    };
    const onUp = () => {
      localStorage.setItem('unifiedLeftWidth', String(leftWidth));
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const idx = tasks.findIndex((t) => t.id === selectedTaskId);
      if (e.key === 'ArrowDown') { e.preventDefault(); const next = Math.min(idx + 1, tasks.length - 1); if (tasks[next]) setSelectedTaskId(tasks[next].id); }
      if (e.key === 'ArrowUp') { e.preventDefault(); const next = Math.max(idx - 1, 0); if (tasks[next]) setSelectedTaskId(tasks[next].id); }
      if (e.key === 'Escape') setSelectedTaskId(null);
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [tasks, selectedTaskId, setSelectedTaskId]);

  return (
    <>
      <div className="flex-1 min-h-0 flex gap-0 overflow-hidden w-full border-t border-[var(--line-hairline)] pt-2">
        {/* Left list */}
        <div className="shrink-0 flex flex-col min-h-0" style={{ width: leftWidth }}>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
            <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
              <div className="flex-1 min-h-0 overflow-y-auto scroll-panel scroll-gutter space-y-1 pr-1 pb-6">
                {tasks.map((task) => (
                  <SortableItem key={task.id} task={task} isSelected={selectedTaskId === task.id}
                    onSelect={() => setSelectedTaskId(task.id)}
                    onContextMenu={(ctx) => setCtxMenu(ctx)}
                    updateTask={updateTask} />
                ))}
              </div>
            </SortableContext>
          </DndContext>
        </div>

        {/* Architectural hairline splitter */}
        <div onMouseDown={handleResizeStart}
          className="w-3 shrink-0 cursor-col-resize group flex items-stretch justify-center select-none">
          <div className="w-px bg-[var(--line-hairline)] group-hover:bg-[var(--line-strong)] transition-colors" />
        </div>

        {/* Right detail editorial canvas: TaskDetail owns fixed chrome + independent scroll viewport */}
        <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
          {selectedTask && selectedTaskId ? <TaskDetail key={selectedTaskId} compactTop /> : tasks.length > 0 && (
            <div className="flex items-center justify-center h-full text-[var(--ink-tertiary)] text-[13px]">选择左侧任务查看详情</div>
          )}
        </div>
      </div>

      {/* Context menu */}
      {ctxMenu && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setCtxMenu(null)} />
          <div ref={ctxMenuRef} style={{ left: ctxMenu.x, top: ctxMenu.y }}
            className="fixed z-[200] popover-surface border rounded-xl p-1 w-[164px]">
            <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1 truncate">{ctxMenu.task.title}</div>
            <button onClick={() => { updateTask.mutate({ id: ctxMenu.task.id, is_completed: !ctxMenu.task.is_completed }); setCtxMenu(null); }}
              className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors">
              {ctxMenu.task.is_completed ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 标记未完成</> : <><Check size={14} className="text-[var(--ink-primary)]" /> 标记完成</>}
            </button>
            {!selectionMode && (
              <button onClick={() => { enterSelectionMode(ctxMenu.task.id); setCtxMenu(null); }}
                className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors">
                <CheckSquare size={14} className="text-[var(--ink-tertiary)]" /> 多选
              </button>
            )}
            <div className="border-t border-[var(--line-hairline)] mt-1 pt-1">
              <button onClick={() => handleDeleteClick(ctxMenu.task)}
                className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors">
                <Trash2 size={14} /> 删除
              </button>
            </div>
          </div>
        </Portal>
      )}

      {/* Delete confirm dialog */}
      {deleteConfirmTask && (
        <Portal>
          <div className="fixed inset-0 z-[300] bg-[var(--scrim)] flex items-center justify-center" onClick={() => setDeleteConfirmTask(null)}>
            <div className="popover-surface border rounded-xl p-6 mx-4 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
              <p className="text-[14.5px] text-[var(--ink-primary)] mb-1.5 font-semibold">确认删除</p>
              <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed mb-5">此任务包含 {deleteConfirmTask.children?.length || 0} 个子任务，删除后将一并移除，不可恢复。</p>
              <div className="flex justify-end gap-2">
                <button onClick={() => setDeleteConfirmTask(null)}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">取消</button>
                <button onClick={() => { const t = deleteConfirmTask; setDeleteConfirmTask(null); doDelete(t!); }}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--action-danger)] text-[var(--action-danger-ink)] hover:opacity-90 transition-opacity font-medium">删除</button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}

function SortableItem({ task, isSelected, onSelect, onContextMenu, updateTask }: {
  task: Task;
  isSelected: boolean;
  onSelect: () => void;
  onContextMenu: (ctx: { x: number; y: number; rawX: number; rawY: number; task: Task }) => void;
  updateTask: ReturnType<typeof useUpdateTask>;
}) {
  const selectionMode = useUIStore((s) => s.selectionMode);
  const sortMode = useUIStore((s) => s.sortMode) ?? 'manual';
  const dragDisabled = selectionMode || sortMode !== 'manual';
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: task.id, disabled: dragDisabled });
  const style = { transform: CSS.Translate.toString(transform), transition };
  const selectedTaskIds = useUIStore((s) => s.selectedTaskIds);
  const enterSelectionMode = useUIStore((s) => s.enterSelectionMode);
  const toggleTaskSelection = useUIStore((s) => s.toggleTaskSelection);
  const isMultiSelected = selectedTaskIds.has(task.id);
  const isSuspended = task.is_suspended;
  const isAbandoned = task.is_abandoned;
  const overdue = !isSuspended && !isAbandoned && isOverdue(task.due_date);
  const active = isSelected || isMultiSelected;

  const handleClick = (e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      if (selectionMode) { toggleTaskSelection(task.id); } else { enterSelectionMode(task.id); }
      return;
    }
    if (selectionMode) { toggleTaskSelection(task.id); return; }
    onSelect();
  };

  return (
    <div ref={setNodeRef} {...(dragDisabled ? {} : attributes)} {...(dragDisabled ? {} : listeners)} style={style}
      onClick={handleClick}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu({ x: e.clientX, y: e.clientY, rawX: e.clientX, rawY: e.clientY, task });
      }}
      className={cn(
        'relative overflow-hidden px-2.5 py-2 rounded-lg border cursor-pointer transition-colors duration-150 select-none',
        isDragging && 'opacity-50 z-50',
        active
          ? 'bg-[var(--surface-selected)] border-[var(--line-strong)] text-[var(--ink-primary)] font-medium'
          : 'task-card-surface text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
        overdue && !task.is_completed && !active && 'task-card-overdue',
        (task.is_completed || isSuspended || isAbandoned) && 'opacity-65',
      )}>
      <div className="flex items-center gap-2.5">
        {selectionMode ? (
          <button onClick={(e) => { e.stopPropagation(); toggleTaskSelection(task.id); }}
            className={cn('w-[15px] h-[15px] rounded-[4px] border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors',
              isMultiSelected ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--action-primary-ink)]' : 'border-[var(--line-strong)]')}>
            {isMultiSelected && <svg width="8" height="8" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
          </button>
        ) : isSuspended ? (
          <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_suspended: false }); }}
            className="flex items-center justify-center flex-shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors">
            <PauseCircle size={15} strokeWidth={1.6} />
          </button>
        ) : isAbandoned ? (
          <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_abandoned: false }); }}
            className="flex items-center justify-center flex-shrink-0 text-[var(--signal-danger)] opacity-80 transition-opacity">
            <XCircle size={15} strokeWidth={1.6} />
          </button>
        ) : (
          <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_completed: !task.is_completed }); }}
            className={cn(
              'w-[15px] h-[15px] rounded-full border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors pressable',
              task.is_completed
                ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
                : overdue
                  ? 'border-[var(--signal-danger)] bg-[var(--overdue-check-bg)]'
                  : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
            )}>
            {task.is_completed && <svg width="8" height="8" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
          </button>
        )}
        <span className={cn(
          'text-[13px] truncate flex-1',
          task.is_completed && !isAbandoned && 'line-through text-[var(--ink-tertiary)] font-normal',
          isSuspended && 'text-[var(--ink-tertiary)] italic',
          isAbandoned && 'line-through text-[var(--ink-tertiary)]',
          !task.is_completed && !isSuspended && !isAbandoned && 'text-[var(--ink-primary)]',
        )}>
          {task.title}
        </span>
        {task.is_pinned && <Pin size={10.5} className="shrink-0 text-[var(--ink-tertiary)]" />}
        {task.source === 'agent' && <Sparkles size={10.5} className="shrink-0 text-[var(--accent-ink)]" />}
        {(() => {
          const prog = getSubtaskProgress(task.children, task.children_count);
          if (prog.rawTotal <= 0) return null;
          return (
            <span
              className={cn(
                'px-1 py-[0.5px] rounded text-[10px] tabular-nums shrink-0',
                prog.allDone
                  ? 'bg-[var(--signal-success-soft)] text-[var(--signal-success)]'
                  : 'bg-[var(--chip-surface)] text-[var(--ink-tertiary)]',
              )}
              title="子任务进度"
            >
              {prog.label}
            </span>
          );
        })()}
        {task.priority > 0 && <Flag size={10.5} strokeWidth={1.75} className={cn('shrink-0', priorityColors[task.priority])} />}
      </div>
    </div>
  );
}
