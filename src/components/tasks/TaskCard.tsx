import { useState, useRef, useMemo, useEffect, useLayoutEffect, useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { toast } from 'sonner';
import type { Task } from '../../types/task';
import type { Tag } from '../../types/tag';
import { formatDate, isOverdue } from '../../lib/date';
import { Calendar, Flag, Check, CheckSquare, RotateCcw, Trash2, Copy, Sun, SunDim, Plus, ChevronRight, ChevronDown, X, PauseCircle, Play, XCircle, Pin, PinOff, Timer, Sparkles, AlignLeft, CornerDownRight, Pencil } from 'lucide-react';
import { useUpdateTask, useDeleteTask, useCreateTask, useReorderTasks, useToggleMyDay } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useTaskNotes, useToggleTaskNote } from '../../hooks/useTaskNotes';
import { useUIStore } from '../../stores/uiStore';
import { usePomodoroStore } from '../../stores/pomodoroStore';
import { todayISO } from '../../lib/date';
import { priorityColors, priorityLabels } from '../../lib/priority';
import { stripHtml } from '../../lib/html';
import {
  buildSubtaskRestoreInput,
  getIncompleteActiveSubtasks,
  getSubtaskProgress,
  getSubtaskStatusRestorePatch,
  shouldPromptCompleteParent,
} from '../../lib/subtask';
import { Portal } from '../shared/Portal';
import { SubtaskReminderButton } from './SubtaskReminderButton';
import { SubtaskDateChip } from './SubtaskDateChip';
import { SubtaskDescription } from './SubtaskDescription';
import { SubtaskActionMenu, SubtaskStatusButton } from './SubtaskActionMenu';
import { HideMyDayBadgeContext } from './taskCardContext';
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

function SortableSubtaskRow({ child, onToggle, onDelete, onEditingChange }: {
  child: Task; onToggle: () => void; onDelete: () => void; onEditingChange?: (editing: boolean) => void;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const [descEditing, setDescEditing] = useState(false);
  const [subMenu, setSubMenu] = useState<{ x: number; y: number } | null>(null);
  const anyEditing = isEditing || descEditing;
  const hasDesc = Boolean(stripHtml(child.description));

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: child.id,
    disabled: anyEditing,
  });

  const handleEditingChange = useCallback((editing: boolean) => {
    setIsEditing(editing);
    if (editing) setDescEditing(false);
    onEditingChange?.(editing);
  }, [onEditingChange]);

  const handleDescEditingChange = useCallback((editing: boolean) => {
    setDescEditing(editing);
    if (editing) setIsEditing(false);
    onEditingChange?.(editing);
  }, [onEditingChange]);

  const style = { transform: CSS.Translate.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      {...(anyEditing ? {} : attributes)}
      {...(anyEditing ? {} : listeners)}
      style={style}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setSubMenu({ x: e.clientX, y: e.clientY });
      }}
      className={cn(
        isDragging && 'opacity-50 z-50',
        anyEditing ? 'cursor-default' : 'cursor-grab active:cursor-grabbing [&_button]:cursor-pointer',
      )}
    >
      <div className={cn(
        'group/sub flex items-start gap-2.5 px-2 py-2 rounded-md transition-colors duration-150',
        isDragging
          ? 'bg-[var(--surface-elevated)] ring-1 ring-[var(--line-strong)] shadow-[var(--card-shadow-expanded)]'
          : 'hover:bg-[var(--surface-hover)]',
        (child.is_completed || child.is_suspended || child.is_abandoned) && 'opacity-65',
      )}>
        <SubtaskStatusButton child={child} onToggle={onToggle} />
        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <SubtaskContent child={child} onEditingChange={handleEditingChange} />
          <SubtaskDescription taskId={child.id} description={child.description} editing={descEditing} onEditingChange={handleDescEditingChange} />
        </div>
        {!anyEditing && (
          <div className="flex items-center gap-1 shrink-0 pt-0.5">
            {!child.is_completed && !child.is_abandoned && (
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  usePomodoroStore.getState().startTimer(child.id, child.title);
                  toast.success('番茄钟已开始');
                }}
                title="开始番茄钟"
                aria-label={`对子任务 "${child.title}" 开始番茄钟`}
                className="shrink-0 p-1 rounded opacity-0 group-hover/sub:opacity-100 focus:opacity-100 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-opacity cursor-pointer"
              >
                <Timer size={12} />
              </button>
            )}
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                handleDescEditingChange(true);
              }}
              title="编辑描述"
              className={cn(
                'shrink-0 p-1 rounded opacity-0 group-hover/sub:opacity-100 focus:opacity-100 hover:bg-[var(--surface-hover)] transition-opacity cursor-pointer',
                hasDesc
                  ? 'text-[var(--accent-ink)]'
                  : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
              )}
            >
              <AlignLeft size={12} />
            </button>
            <SubtaskDateChip
              child={child}
              emptyTriggerClassName="opacity-0 group-hover/sub:opacity-100 focus:opacity-100 transition-opacity"
            />
            <SubtaskReminderButton child={child} />
          </div>
        )}
      </div>
      <SubtaskActionMenu
        child={child}
        menu={subMenu}
        onCloseMenu={() => setSubMenu(null)}
        onToggle={onToggle}
        onEditDescription={() => handleDescEditingChange(true)}
        onDelete={onDelete}
      />
    </div>
  );
}

function SubtaskContent({ child, onEditingChange }: { child: Task; onEditingChange?: (editing: boolean) => void }) {
  const updateTask = useUpdateTask();
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(child.title);
  const cancellingRef = useRef(false);

  useEffect(() => {
    if (editing) {
      cancellingRef.current = false;
      setTimeout(() => {
        const el = document.getElementById(`subtask-input-${child.id}`) as HTMLInputElement | null;
        el?.focus();
        el?.select();
      }, 0);
    }
  }, [editing, child.id]);

  const commitTitle = () => {
    if (cancellingRef.current) {
      cancellingRef.current = false;
      return;
    }
    const trimmed = val.trim();
    if (trimmed && trimmed !== child.title) {
      updateTask.mutate({ id: child.id, title: trimmed });
    }
    setEditing(false);
    onEditingChange?.(false);
  };

  return (
    <div className="flex-1 flex items-center gap-1.5 min-w-0">
      {editing ? (
        <input
          id={`subtask-input-${child.id}`}
          value={val}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => setVal(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              commitTitle();
            }
            if (e.key === 'Escape') {
              cancellingRef.current = true;
              setVal(child.title);
              setEditing(false);
              onEditingChange?.(false);
            }
          }}
          onBlur={commitTitle}
          className="flex-1 text-[13px] px-1.5 py-0.5 rounded bg-[var(--surface-elevated)] border border-[var(--line-strong)] outline-none text-[var(--ink-primary)]"
        />
      ) : (
        <>
          <span
            className={cn(
              'text-[12.5px] leading-[1.45] truncate cursor-text',
              child.is_abandoned && 'line-through text-[var(--ink-tertiary)]',
              child.is_suspended && !child.is_abandoned && 'italic text-[var(--ink-tertiary)]',
              child.is_completed && !child.is_abandoned && 'line-through text-[var(--ink-tertiary)]',
              !child.is_completed && !child.is_suspended && !child.is_abandoned && 'text-[var(--ink-subtask)]',
            )}
            onClick={(e) => {
              e.stopPropagation();
              setVal(child.title);
              setEditing(true);
              onEditingChange?.(true);
            }}
            title="点击编辑标题"
          >
            {child.title}
          </span>
          {child.is_suspended && !child.is_abandoned && (
            <span className="shrink-0 px-1.5 py-px rounded text-[10px] bg-[var(--chip-surface)] text-[var(--ink-secondary)]">
              已挂起
            </span>
          )}
          {child.is_abandoned && (
            <span className="shrink-0 px-1.5 py-px rounded text-[10px] bg-[var(--signal-danger-soft)] text-[var(--signal-danger)]">
              已放弃
            </span>
          )}
          {child.source === 'agent' && (
            <span
              title="由 AI 创建"
              className="inline-flex items-center gap-0.5 px-1 py-px rounded text-[9.5px] font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)] shrink-0"
            >
              <Sparkles size={9} strokeWidth={2} />
              AI
            </span>
          )}
        </>
      )}
    </div>
  );
}

export function TaskCard({
  task,
  depth = 0,
  onEditingChange,
  parentTitle,
}: {
  task: Task;
  depth?: number;
  onEditingChange?: (editing: boolean) => void;
  parentTitle?: string;
}) {
  useTranslation();
  const hideMyDayBadge = useContext(HideMyDayBadgeContext);
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const createTask = useCreateTask();
  const reorderTasks = useReorderTasks();
  const toggleMyDay = useToggleMyDay();
  const selectedTaskId = useUIStore((s) => s.selectedTaskId);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const selectionMode = useUIStore((s) => s.selectionMode);
  const selectedTaskIds = useUIStore((s) => s.selectedTaskIds);
  const enterSelectionMode = useUIStore((s) => s.enterSelectionMode);
  const toggleTaskSelection = useUIStore((s) => s.toggleTaskSelection);
  const isSelected = selectedTaskIds.has(task.id);
  const isActiveDetail = selectedTaskId === task.id;
  const isSuspended = task.is_suspended;
  const isAbandoned = task.is_abandoned;
  const overdue = !isSuspended && !isAbandoned && isOverdue(task.due_date);
  const { data: tags } = useTags();
  const { data: taskNotes } = useTaskNotes();
  const toggleTaskNote = useToggleTaskNote();
  const hasNote = useMemo(() => (taskNotes || []).some((n) => n.task_id === task.id), [taskNotes, task.id]);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; rawX: number; rawY: number } | null>(null);
  const [subtaskExpanded, setSubtaskExpanded] = useState(() => useUIStore.getState().globalSubtasksExpanded);

  useEffect(() => {
    return useUIStore.subscribe((state) => {
      setSubtaskExpanded(state.globalSubtasksExpanded);
    });
  }, []);
  const [addingSubtask, setAddingSubtask] = useState(false);
  const [newSubtaskTitle, setNewSubtaskTitle] = useState('');
  const [newSubtaskDesc, setNewSubtaskDesc] = useState('');
  const [showCompletedSubtasks, setShowCompletedSubtasks] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [editTitleValue, setEditTitleValue] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const subtaskInputRef = useRef<HTMLInputElement>(null);
  const subtaskDescRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (editingTitle) setTimeout(() => { editInputRef.current?.focus(); editInputRef.current?.select(); }, 0);
  }, [editingTitle]);

  useEffect(() => {
    if (addingSubtask) setTimeout(() => subtaskInputRef.current?.focus(), 0);
  }, [addingSubtask]);

  const openAddingSubtask = () => {
    setNewSubtaskTitle('');
    setNewSubtaskDesc('');
    setSubtaskExpanded(true);
    setAddingSubtask(true);
    onEditingChange?.(true);
  };

  const closeAddingSubtask = () => {
    setNewSubtaskTitle('');
    setNewSubtaskDesc('');
    setAddingSubtask(false);
    onEditingChange?.(false);
  };

  const submitInlineSubtask = () => {
    const t = newSubtaskTitle.trim();
    if (!t) return;
    const d = newSubtaskDesc.trim();
    createTask.mutate({
      title: t,
      ...(d ? { description: d } : {}),
      parent_task_id: task.id,
    });
    setNewSubtaskTitle('');
    setNewSubtaskDesc('');
    if (subtaskDescRef.current) subtaskDescRef.current.style.height = 'auto';
    setTimeout(() => subtaskInputRef.current?.focus(), 0);
  };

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
  }, [contextMenu]);

  const tagMap = useMemo(() => {
    if (!tags) return new Map();
    return new Map(tags.map((t) => [t.id, t]));
  }, [tags]);
  const taskTags = (task.tag_ids || []).map((id) => tagMap.get(id)).filter((t): t is Tag => !!t);

  const children = useMemo(() => task.children || [], [task.children]);
  const hasChildren = children.length > 0;
  const subtaskProgress = useMemo(() => getSubtaskProgress(children), [children]);
  const completedChildren = useMemo(() => children.filter((c) => c.is_completed && !c.is_abandoned), [children]);
  const shouldFoldCompleted = completedChildren.length >= 3 && children.length >= 5;
  const visibleChildren = shouldFoldCompleted && !showCompletedSubtasks
    ? children.filter((c) => !c.is_completed || c.is_abandoned)
    : children;

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const doDelete = () => {
    const deleted = task;
    const deletedChildren = task.children || [];
    if (selectedTaskId === task.id) setSelectedTaskId(null);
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
    if (children.length > 0) {
      setShowDeleteConfirm(true);
      return;
    }
    doDelete();
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY, rawX: e.clientX, rawY: e.clientY });
  };

  const toggleParentCompletion = (fromContextMenu: boolean) => {
    const next = !task.is_completed;
    updateTask.mutate({ id: task.id, is_completed: next });
    if (next) {
      const remaining = getIncompleteActiveSubtasks(children);
      if (remaining.length > 0) {
        toast.success(
          () => (
            <span>
              任务已完成 · 还有 {remaining.length} 个未完成子任务{' '}
              <button
                type="button"
                onClick={() => {
                  remaining.forEach((c) => updateTask.mutate({ id: c.id, is_completed: true }));
                  toast.dismiss();
                }}
                className="font-semibold underline underline-offset-2 px-1 text-xs cursor-pointer"
              >
                一并完成
              </button>
            </span>
          ),
          { duration: 6000 },
        );
      } else if (fromContextMenu) {
        toast.success('任务已完成');
      }
    } else if (fromContextMenu) {
      toast.success('已重新打开');
    }
    if (fromContextMenu) setContextMenu(null);
  };

  const handleToggleSubtask = (child: Task) => {
    const next = !child.is_completed;
    updateTask.mutate({ id: child.id, is_completed: next });
    if (shouldPromptCompleteParent(task, children, child.id, next)) {
      toast.success(
        () => (
          <span>
            全部子任务已完成{' '}
            <button
              type="button"
              onClick={() => {
                updateTask.mutate({ id: task.id, is_completed: true });
                toast.dismiss();
              }}
              className="font-semibold underline underline-offset-2 px-1 text-xs cursor-pointer"
            >
              完成主任务
            </button>
          </span>
        ),
        { duration: 6000 },
      );
    }
  };

  const handleToggleComplete = () => toggleParentCompletion(true);

  const handleStartEdit = (e: React.MouseEvent) => {
    if (selectionMode || e.ctrlKey || e.metaKey) return;
    e.stopPropagation();
    setEditTitleValue(task.title);
    setEditingTitle(true);
    onEditingChange?.(true);
  };

  const handleSaveEdit = () => {
    const trimmed = editTitleValue.trim();
    if (trimmed && trimmed !== task.title) updateTask.mutate({ id: task.id, title: trimmed });
    setEditingTitle(false);
    onEditingChange?.(false);
  };

  const handleEditKeyDown = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'Enter') { e.preventDefault(); handleSaveEdit(); }
    if (e.key === 'Escape') { setEditingTitle(false); onEditingChange?.(false); }
  };

  const subtaskSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const handleSubtaskDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = children.findIndex((c) => c.id === active.id);
    const newIndex = children.findIndex((c) => c.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(children, oldIndex, newIndex);
    reorderTasks.mutate(reordered.map((c, i) => ({ id: c.id, sort_order: i, parent_task_id: task.id })));
  };

  const menuItemCls = 'w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150';

  return (
    <>
      <div
        onContextMenu={handleContextMenu}
        className={cn(
          'relative overflow-hidden flex flex-col group select-none rounded-[10px] px-3.5 py-2.5 border transition-[background-color,border-color,box-shadow] duration-150',
          isSelected
            ? 'bg-[var(--surface-selected)] border-[var(--line-strong)] ring-1 ring-inset ring-[var(--line-strong)]'
            : isActiveDetail
              ? 'bg-[var(--surface-selected)] border-[var(--line-strong)]'
              : 'task-card-surface',
          overdue && !task.is_completed && !isSelected && !isActiveDetail && 'task-card-overdue',
          (task.is_completed || isSuspended || isAbandoned) && 'opacity-65',
        )}
      >
        <div className="flex items-start gap-3">
          {selectionMode ? (
            <button onClick={(e) => { e.stopPropagation(); toggleTaskSelection(task.id); }}
              className={cn('w-[18px] h-[18px] mt-[2px] rounded-[5px] border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors duration-150 pressable',
                isSelected
                  ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--action-primary-ink)]'
                  : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]')}
              aria-label={isSelected ? `取消选择 "${task.title}"` : `选择 "${task.title}"`}>
              {isSelected && (
                <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                  <path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </button>
          ) : isSuspended ? (
            <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_suspended: false }); }}
              className="mt-[2px] flex items-center justify-center flex-shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors"
              aria-label={`恢复 "${task.title}"`}>
              <PauseCircle size={18} strokeWidth={1.6} />
            </button>
          ) : isAbandoned ? (
            <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_abandoned: false }); }}
              className="mt-[2px] flex items-center justify-center flex-shrink-0 text-[var(--signal-danger)] opacity-80 hover:opacity-100 transition-opacity"
              aria-label={`重新激活 "${task.title}"`}>
              <XCircle size={18} strokeWidth={1.6} />
            </button>
          ) : (
            <button onClick={(e) => { e.stopPropagation(); toggleParentCompletion(false); }}
              className={cn(
                'w-[18px] h-[18px] mt-[2px] rounded-full border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors duration-150 pressable',
                task.is_completed
                  ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
                  : overdue
                    ? 'border-[var(--signal-danger)] bg-[var(--overdue-check-bg)] hover:opacity-85'
                    : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
              aria-label={task.is_completed ? `Mark "${task.title}" incomplete` : `Mark "${task.title}" complete`}>
              {task.is_completed && (
                <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                  <path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
                </svg>
              )}
            </button>
          )}

          <div className="flex-1 flex items-center gap-3 min-w-0 cursor-pointer select-none"
            onClick={(e) => {
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                if (selectionMode) {
                  toggleTaskSelection(task.id);
                } else {
                  enterSelectionMode(task.id);
                }
                return;
              }
              if (selectionMode) {
                toggleTaskSelection(task.id);
              } else {
                setSelectedTaskId(task.id);
              }
            }}
            role="button" tabIndex={0} draggable={!selectionMode && !editingTitle}
            onDragStart={(e) => { if (selectionMode || editingTitle) { e.preventDefault(); return; } e.dataTransfer.setData('text/plain', task.id); e.dataTransfer.effectAllowed = 'move'; }}
            onKeyDown={(e) => { if (e.key === 'Enter') setSelectedTaskId(task.id); }}>
            <div className="flex-1 min-w-0">
              {/* Row 1: Aligned title rail + subtle trailing markers */}
              <div className="flex items-center gap-2 min-w-0">
                {editingTitle ? (
                  <input ref={editInputRef} value={editTitleValue} onChange={(e) => setEditTitleValue(e.target.value)}
                    onPointerDown={(e) => e.stopPropagation()}
                    onKeyDown={handleEditKeyDown} onBlur={handleSaveEdit} onClick={(e) => e.stopPropagation()}
                    className="flex-1 min-w-[120px] text-[14px] font-medium px-1.5 py-0.5 rounded-md bg-[var(--surface-elevated)] border border-[var(--line-strong)] outline-none text-[var(--ink-primary)]" />
                ) : (
                  <span className="flex items-center gap-1.5 min-w-0" title={task.title}>
                    <span className={cn(
                      'text-[14px] leading-[1.45] font-medium truncate',
                      isAbandoned && 'line-through text-[var(--ink-tertiary)]',
                      isSuspended && 'text-[var(--ink-tertiary)] italic',
                      task.is_completed && !isAbandoned && 'line-through text-[var(--ink-tertiary)] font-normal',
                      !task.is_completed && !isSuspended && !isAbandoned && 'text-[var(--ink-primary)]',
                    )}>{task.title}</span>
                  </span>
                )}
                {task.is_pinned && (
                  <Pin size={11.5} strokeWidth={1.75} className="text-[var(--ink-tertiary)] flex-shrink-0" aria-label="已置顶" />
                )}
                {task.source === 'agent' && (
                  <span
                    title="由 Agent 创建"
                    className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[10px] font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)] shrink-0"
                  >
                    <Sparkles size={10} strokeWidth={2} />
                    AI
                  </span>
                )}
                {!editingTitle && !selectionMode && (
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleStartEdit(e);
                    }}
                    title="编辑标题"
                    aria-label={`编辑标题：${task.title}`}
                    className="shrink-0 w-5 h-5 -ml-1 flex items-center justify-center rounded pointer-events-none opacity-0 group-hover:pointer-events-auto group-hover:opacity-100 focus-visible:pointer-events-auto focus-visible:opacity-100 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-opacity cursor-pointer"
                  >
                    <Pencil size={12} />
                  </button>
                )}
              </div>

              {/* Row 2: Aligned secondary metadata strip (parent / status / subtasks / tags / description) */}
              {(task.parent_task_id || hasChildren || taskTags.length > 0 || task.description || isSuspended || isAbandoned) && (
                <div className="flex items-center gap-1.5 mt-1 min-w-0 text-[11.5px] text-[var(--ink-tertiary)]">
                  {task.parent_task_id && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedTaskId(task.parent_task_id!);
                      }}
                      title={parentTitle ? `打开主任务：${parentTitle}` : '打开所属主任务'}
                      className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-md bg-[var(--accent-soft)] text-[var(--accent-ink)] hover:opacity-85 transition-opacity shrink-0 max-w-[180px] cursor-pointer"
                    >
                      <CornerDownRight size={10.5} className="shrink-0" />
                      <span className="truncate">{parentTitle ? `子任务 · ${parentTitle}` : '子任务'}</span>
                    </button>
                  )}
                  {isSuspended && (
                    <span className="px-1.5 py-[1px] rounded-md bg-[var(--chip-surface)] text-[var(--ink-secondary)] shrink-0">已挂起</span>
                  )}
                  {isAbandoned && (
                    <span className="px-1.5 py-[1px] rounded-md bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] shrink-0">已放弃</span>
                  )}
                  {hasChildren && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setSubtaskExpanded(!subtaskExpanded); }}
                      className={cn(
                        'inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-md transition-colors shrink-0 tabular-nums',
                        subtaskProgress.allDone
                          ? 'bg-[var(--signal-success-soft)] text-[var(--signal-success)]'
                          : 'bg-[var(--chip-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                      )}
                      title={
                        subtaskProgress.overdueCount > 0
                          ? `含 ${subtaskProgress.overdueCount} 个逾期子任务`
                          : subtaskProgress.dueTodayCount > 0
                            ? `含 ${subtaskProgress.dueTodayCount} 个今日到期子任务`
                            : undefined
                      }
                      aria-label={subtaskExpanded ? '收起子任务' : '展开子任务'}
                    >
                      {subtaskExpanded ? <ChevronDown size={11.5} /> : <ChevronRight size={11.5} />}
                      <span>{subtaskProgress.label}</span>
                      {subtaskProgress.overdueCount > 0 && !task.is_completed && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--signal-danger)] ml-0.5 shrink-0" aria-label="含逾期子任务" />
                      )}
                    </button>
                  )}
                  {taskTags.map((t) => (
                    <span
                      key={t.id}
                      className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded-md bg-[var(--chip-surface)] text-[var(--ink-secondary)] shrink-0"
                    >
                      <span className="w-[5.5px] h-[5.5px] rounded-full opacity-90 shrink-0" style={{ backgroundColor: t.color }} />
                      {t.name}
                    </span>
                  ))}
                  {task.description && (
                    <span className="truncate opacity-80 min-w-0">{stripHtml(task.description)}</span>
                  )}
                </div>
              )}
            </div>

            {/* Right-aligned rail: [MyDay] [DueDate] [Flag flush-right] */}
            {((!hideMyDayBadge && task.my_day_date === todayISO()) || task.priority > 0 || task.due_date) && (
              <div className="flex items-center gap-2.5 flex-shrink-0">
                {!hideMyDayBadge && task.my_day_date === todayISO() && (
                  <span className="text-[var(--signal-warning)] opacity-85 shrink-0" title="我的一天">
                    <Sun size={13} strokeWidth={1.75} />
                  </span>
                )}
                {task.due_date && (
                  <span className={cn(
                    'text-[11.5px] tabular-nums inline-flex items-center gap-1 shrink-0',
                    overdue && !task.is_completed
                      ? 'px-2 py-0.5 rounded-md bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] font-medium'
                      : 'text-[var(--ink-tertiary)]',
                  )}>
                    <Calendar size={11} strokeWidth={1.8} className="opacity-80 shrink-0" />
                    {formatDate(task.due_date)}
                  </span>
                )}
                {task.priority > 0 && (
                  <span className={cn('w-4 flex items-center justify-center shrink-0 text-sm', priorityColors[task.priority])} title={priorityLabels[task.priority]}>
                    <Flag size={12.5} strokeWidth={1.75} />
                  </span>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Subtasks: Option A hairline checklist aligned beneath the title rail */}
        {(hasChildren || addingSubtask) && subtaskExpanded && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="ml-[30px] mt-2.5 pt-1 border-t border-[var(--line-hairline)] divide-y divide-[var(--line-subtask)]"
          >
            {visibleChildren.length > 0 && (
              <DndContext sensors={subtaskSensors} collisionDetection={closestCenter} onDragEnd={handleSubtaskDragEnd}>
                <SortableContext items={visibleChildren.map((c) => c.id)} strategy={verticalListSortingStrategy}>
                  {visibleChildren.map((child) => (
                    <SortableSubtaskRow
                      key={child.id}
                      child={child}
                      onEditingChange={onEditingChange}
                      onToggle={() => handleToggleSubtask(child)}
                      onDelete={() => {
                        const deleted = child;
                        deleteTask.mutate(child.id);
                        toast.success(
                          () => (
                            <span>
                              子任务已删除 &middot;{' '}
                              <button
                                onClick={() => {
                                  const restoreInput = buildSubtaskRestoreInput(deleted);
                                  if (deleted.is_completed || deleted.is_suspended || deleted.is_abandoned) {
                                    createTask.mutate(restoreInput, {
                                      onSuccess: (rebuilt) => {
                                        const patch = rebuilt?.id ? getSubtaskStatusRestorePatch(deleted, rebuilt.id) : null;
                                        if (patch) updateTask.mutate(patch);
                                      },
                                    });
                                  } else {
                                    createTask.mutate(restoreInput);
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
                      }}
                    />
                  ))}
                </SortableContext>
              </DndContext>
            )}
            {shouldFoldCompleted && (
              <div className="py-1">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowCompletedSubtasks((prev) => !prev);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer tabular-nums"
                >
                  {showCompletedSubtasks ? <ChevronDown size={11.5} /> : <ChevronRight size={11.5} />}
                  <span>{showCompletedSubtasks ? `收起已完成 (${completedChildren.length})` : `显示已完成 (${completedChildren.length})`}</span>
                </button>
              </div>
            )}
            {addingSubtask ? (
              <div className="pt-1.5" onPointerDown={(e) => e.stopPropagation()} onClick={(e) => e.stopPropagation()}>
                <div className="px-2.5 py-2 rounded-lg bg-[var(--surface-recessed)]/70 border border-[var(--line-strong)] space-y-1.5">
                  <div className="flex items-center gap-2">
                    <div className="w-[15px] h-[15px] rounded-full border-[1.5px] border-[var(--line-strong)] flex-shrink-0" />
                    <input
                      ref={subtaskInputRef}
                      autoFocus
                      value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if (e.key === 'Enter' && newSubtaskTitle.trim()) {
                          e.preventDefault();
                          submitInlineSubtask();
                        }
                        if (e.key === 'Escape') closeAddingSubtask();
                      }}
                      placeholder="子任务标题（Enter 连续添加，Tab 写说明）..."
                      className="flex-1 text-[12.5px] bg-transparent outline-none placeholder:text-[var(--ink-tertiary)] text-[var(--ink-primary)]"
                    />
                    <button
                      type="button"
                      onClick={submitInlineSubtask}
                      disabled={!newSubtaskTitle.trim()}
                      aria-label="确认添加子任务"
                      className="shrink-0 w-6 h-6 rounded-md flex items-center justify-center bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                    >
                      <Plus size={13} strokeWidth={2.2} />
                    </button>
                    <button
                      type="button"
                      onClick={closeAddingSubtask}
                      aria-label="取消添加子任务"
                      className="shrink-0 p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <div className="pl-[23px]">
                    <textarea
                      ref={subtaskDescRef}
                      value={newSubtaskDesc}
                      onChange={(e) => {
                        setNewSubtaskDesc(e.target.value);
                        e.target.style.height = 'auto';
                        e.target.style.height = `${e.target.scrollHeight}px`;
                      }}
                      onKeyDown={(e) => {
                        e.stopPropagation();
                        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && newSubtaskTitle.trim()) {
                          e.preventDefault();
                          submitInlineSubtask();
                        }
                        if (e.key === 'Escape') closeAddingSubtask();
                      }}
                      rows={1}
                      placeholder="添加执行说明（可选，Ctrl+Enter 提交）..."
                      className="w-full max-h-28 overflow-y-auto text-[11.5px] leading-[1.45] bg-transparent outline-none text-[var(--ink-secondary)] placeholder:text-[var(--ink-tertiary)]/80 resize-none"
                    />
                  </div>
                </div>
              </div>
            ) : !task.parent_task_id && (
              <div className="pt-1">
                <button
                  type="button"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    openAddingSubtask();
                  }}
                  className="w-full text-left inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-[12px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                >
                  <Plus size={12.5} className="opacity-75" />
                  <span>添加子任务</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Context menu */}
      {contextMenu && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setContextMenu(null)} />
          <div ref={menuRef} style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-[200] popover-surface border rounded-xl p-1 w-[184px]">
            <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1 truncate" title={task.title}>{task.title}</div>
            <button onClick={handleToggleComplete} className={menuItemCls}>
              {task.is_completed ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 标记未完成</> : <><Check size={14} className="text-[var(--ink-primary)]" /> 标记完成</>}
            </button>
            <button onClick={() => { usePomodoroStore.getState().startTimer(task.id, task.title); setContextMenu(null); toast.success('番茄钟已开始'); }} className={menuItemCls}>
              <Timer size={14} className="text-[var(--ink-tertiary)]" /> 开始番茄钟
            </button>
            <button onClick={() => { const isMyDay = task.my_day_date === todayISO(); toggleMyDay(task, !isMyDay); toast.success(isMyDay ? '已移出我的一天' : '已加入我的一天'); setContextMenu(null); }} className={menuItemCls}>
              {task.my_day_date === todayISO() ? <><SunDim size={14} className="text-[var(--ink-tertiary)]" /> 移出我的一天</> : <><Sun size={14} className="text-[var(--signal-warning)]" /> 加入我的一天</>}
            </button>
            {depth === 0 && !task.parent_task_id && (
              <button onClick={() => { openAddingSubtask(); setContextMenu(null); }} className={menuItemCls}>
                <Plus size={14} className="text-[var(--ink-tertiary)]" /> 添加子任务
              </button>
            )}
            <button onClick={() => { updateTask.mutate({ id: task.id, is_pinned: !task.is_pinned }); setContextMenu(null); }} className={menuItemCls}>
              <Pin size={14} className={task.is_pinned ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]'} /> {task.is_pinned ? '取消置顶' : '置顶'}
            </button>
            <button onClick={() => { toggleTaskNote(task.id, hasNote); setContextMenu(null); }} className={menuItemCls}>
              {hasNote ? <><PinOff size={14} className="text-[var(--ink-primary)]" /> 取消固定</> : <><Pin size={14} className="text-[var(--ink-tertiary)]" /> 固定到桌面</>}
            </button>
            <button onClick={() => {
              updateTask.mutate({ id: task.id, is_suspended: !isSuspended, is_abandoned: false });
              setContextMenu(null);
            }} className={menuItemCls}>
              {isSuspended ? <><Play size={14} className="text-[var(--ink-tertiary)]" /> 恢复</> : <><PauseCircle size={14} className="text-[var(--ink-tertiary)]" /> 挂起</>}
            </button>
            <button onClick={() => {
              updateTask.mutate({ id: task.id, is_abandoned: !isAbandoned, is_suspended: false });
              setContextMenu(null);
            }} className={menuItemCls}>
              {isAbandoned ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 重新激活</> : <><XCircle size={14} className="text-[var(--signal-danger)]" /> 放弃</>}
            </button>
            <button onClick={() => { navigator.clipboard.writeText(task.title); toast.success('已复制标题'); setContextMenu(null); }} className={menuItemCls}>
              <Copy size={14} className="text-[var(--ink-tertiary)]" /> 复制标题
            </button>
            {hasChildren && (
              <button onClick={() => {
                const text = task.title + '\n' + children.map((c) => `  - ${c.title}`).join('\n');
                navigator.clipboard.writeText(text);
                toast.success('已复制含子任务');
                setContextMenu(null);
              }} className={menuItemCls}>
                <Copy size={14} className="text-[var(--ink-tertiary)]" /> 复制含子任务
              </button>
            )}
            {!selectionMode && (
              <button onClick={() => { enterSelectionMode(task.id); setContextMenu(null); }} className={menuItemCls}>
                <CheckSquare size={14} className="text-[var(--ink-tertiary)]" /> 多选
              </button>
            )}
            <div className="border-t border-[var(--line-hairline)] mt-1 pt-1">
              <button onClick={handleDeleteClick}
                className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors duration-150">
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
              <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed mb-5">此任务包含 {children.length} 个子任务，删除后将一并移除，不可恢复。</p>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowDeleteConfirm(false)}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">取消</button>
                <button onClick={() => { setShowDeleteConfirm(false); doDelete(); }}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--action-danger)] text-[var(--action-danger-ink)] hover:opacity-90 transition-opacity font-medium">删除</button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
