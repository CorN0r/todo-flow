import { useState, useRef, useMemo, useEffect, useLayoutEffect, useCallback, useContext } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/cn';
import { toast } from 'sonner';
import type { Task } from '../../types/task';
import type { Tag } from '../../types/tag';
import { formatDate, isOverdue } from '../../lib/date';
import { Calendar, Flag, Check, RotateCcw, Trash2, Copy, Sun, SunDim, Plus, ChevronRight, ChevronDown, X, PauseCircle, Play, XCircle, Pin, PinOff, Timer, Bell, Sparkles, AlignLeft } from 'lucide-react';
import { useUpdateTask, useDeleteTask, useCreateTask, useReorderTasks, useToggleMyDay } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useTaskNotes, useToggleTaskNote } from '../../hooks/useTaskNotes';
import { useUIStore } from '../../stores/uiStore';
import { usePomodoroStore } from '../../stores/pomodoroStore';
import { todayISO } from '../../lib/date';
import { priorityColors, priorityLabels } from '../../lib/priority';
import { stripHtml } from '../../lib/html';
import { Portal } from '../shared/Portal';
import { DatePicker } from '../shared/DatePicker';
import { ReminderList } from '../shared/ReminderList';
import { SubtaskReminderButton } from './SubtaskReminderButton';
import { SubtaskDateChip } from './SubtaskDateChip';
import { SubtaskDescription } from './SubtaskDescription';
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
  const anyEditing = isEditing || descEditing;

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

  const style = { transform: CSS.Transform.toString(transform), transition };
  const subOverdue = !child.is_completed && !child.is_suspended && !child.is_abandoned && isOverdue(child.due_date);

  return (
    <div ref={setNodeRef} {...(anyEditing ? {} : attributes)} {...(anyEditing ? {} : listeners)} style={style}
      className={cn(isDragging && 'opacity-50 z-50', 'cursor-grab active:cursor-grabbing [&_button]:cursor-pointer')}>
      <div className={cn(
        'group/sub flex items-start gap-2.5 px-2 py-2 rounded-md transition-colors duration-150',
        isDragging
          ? 'bg-[var(--surface-elevated)] ring-1 ring-[var(--line-strong)] shadow-[var(--card-shadow-expanded)]'
          : 'hover:bg-[var(--surface-hover)]',
        child.is_completed && 'opacity-65',
      )}>
        <button onClick={onToggle} className={cn(
          'w-[15px] h-[15px] mt-[2px] rounded-full border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors duration-150 pressable',
          child.is_completed
            ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
            : subOverdue
              ? 'border-[var(--signal-danger)] bg-[var(--signal-danger-soft)]'
              : 'border-[var(--line-strong)]/80 hover:border-[var(--ink-primary)]',
        )}>
          {child.is_completed && (
            <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
              <path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          )}
        </button>
        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <SubtaskContent child={child} onDelete={onDelete} onEditingChange={handleEditingChange} onEditDescription={() => handleDescEditingChange(true)} />
          <SubtaskDescription taskId={child.id} description={child.description} editing={descEditing} onEditingChange={handleDescEditingChange} />
        </div>
        {!anyEditing && (
          <div className="flex items-center gap-1 shrink-0 self-center">
            <button onClick={() => handleDescEditingChange(true)} title="编辑描述"
              className="shrink-0 p-1 rounded opacity-0 group-hover/sub:opacity-100 focus:opacity-100 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-opacity">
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
    </div>
  );
}

function SubtaskContent({ child, onDelete, onEditingChange, onEditDescription }: { child: Task; onDelete: () => void; onEditingChange?: (editing: boolean) => void; onEditDescription: () => void }) {
  const updateTask = useUpdateTask();
  const [subMenu, setSubMenu] = useState<{ x: number; y: number; rawX: number; rawY: number } | null>(null);
  const subMenuRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [val, setVal] = useState(child.title);
  const [datePopOpen, setDatePopOpen] = useState(false);
  const [reminderPopOpen, setReminderPopOpen] = useState(false);

  useEffect(() => {
    if (editing) setTimeout(() => {
      const el = document.getElementById(`subtask-input-${child.id}`) as HTMLInputElement;
      el?.focus(); el?.select();
    }, 0);
  }, [editing, child.id]);

  useEffect(() => {
    if (!subMenu) return;
    const close = (e: MouseEvent) => { if (subMenuRef.current && !subMenuRef.current.contains(e.target as Node)) setSubMenu(null); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [subMenu]);

  useLayoutEffect(() => {
    if (!subMenu || !subMenuRef.current) return;
    const menu = subMenuRef.current;
    const rect = menu.getBoundingClientRect();
    const padding = 8;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    let { x, y } = subMenu;

    if (x + rect.width + padding > viewportW) x = viewportW - rect.width - padding;
    if (x - padding < 0) x = padding;
    if (y + rect.height + padding > viewportH) y = viewportH - rect.height - padding;
    if (y - padding < 0) y = padding;

    if (x !== subMenu.x || y !== subMenu.y) {
      setSubMenu(prev => prev ? { ...prev, x, y } : null);
    }
  }, [subMenu]);

  const menuItemCls = 'w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150';

  return (
    <>
      <div className="flex-1 flex items-center gap-1.5 min-w-0"
        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setSubMenu({ x: e.clientX, y: e.clientY, rawX: e.clientX, rawY: e.clientY }); }}>
        {editing ? (
          <input id={`subtask-input-${child.id}`} value={val} onChange={(e) => setVal(e.target.value)}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { const t = val.trim(); if (t) updateTask.mutate({ id: child.id, title: t }); setEditing(false); onEditingChange?.(false); } if (e.key === 'Escape') { setEditing(false); onEditingChange?.(false); } }}
            onBlur={() => { setEditing(false); onEditingChange?.(false); }}
            className="flex-1 text-[13px] px-1.5 py-0.5 rounded bg-[var(--surface-elevated)] border border-[var(--line-strong)] outline-none text-[var(--ink-primary)]" />
        ) : (
          <span className={cn('text-[12.5px] leading-[1.45] truncate cursor-text', child.is_completed ? 'line-through text-[var(--ink-tertiary)]' : 'text-[var(--ink-subtask)]')}
            onClick={() => { setVal(child.title); setEditing(true); onEditingChange?.(true); }}
            title="点击编辑标题">{child.title}</span>
        )}
      </div>
      {subMenu && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setSubMenu(null)} />
          <div ref={subMenuRef} style={{ left: subMenu.x, top: subMenu.y }}
            className="fixed z-[200] popover-surface border rounded-xl p-1 min-w-[168px]">
            <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1 truncate">{child.title}</div>
            <button onClick={() => { updateTask.mutate({ id: child.id, is_completed: !child.is_completed }); setSubMenu(null); }} className={menuItemCls}>
              {child.is_completed ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 标记未完成</> : <><Check size={14} className="text-[var(--ink-primary)]" /> 标记完成</>}
            </button>
            <button onClick={() => { updateTask.mutate({ id: child.id, is_suspended: !child.is_suspended, is_abandoned: false }); setSubMenu(null); }} className={menuItemCls}>
              {child.is_suspended ? <><Play size={14} className="text-[var(--ink-tertiary)]" /> 恢复</> : <><PauseCircle size={14} className="text-[var(--ink-tertiary)]" /> 挂起</>}
            </button>
            <button onClick={() => { updateTask.mutate({ id: child.id, is_abandoned: !child.is_abandoned, is_suspended: false }); setSubMenu(null); }} className={menuItemCls}>
              {child.is_abandoned ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 重新激活</> : <><XCircle size={14} className="text-[var(--signal-danger)]" /> 放弃</>}
            </button>
            <button onClick={() => { navigator.clipboard.writeText(child.title); toast.success('已复制标题'); setSubMenu(null); }} className={menuItemCls}>
              <Copy size={14} className="text-[var(--ink-tertiary)]" /> 复制标题
            </button>
            <button onClick={() => { setSubMenu(null); onEditDescription(); }} className={menuItemCls}>
              <AlignLeft size={14} className="text-[var(--ink-tertiary)]" /> 编辑描述
            </button>
            <button onClick={() => { setSubMenu(null); setDatePopOpen(true); }} className={menuItemCls}>
              <Calendar size={14} className="text-[var(--ink-tertiary)]" /> 设置截止日期
            </button>
            <button onClick={() => {
              setSubMenu(null);
              if (child.due_date) setReminderPopOpen(true);
              else toast.info('请先设置截止日期');
            }} className={menuItemCls}>
              <Bell size={14} className="text-[var(--ink-tertiary)]" /> 管理提醒
            </button>
            <div className="border-t border-[var(--line-hairline)] mt-1 pt-1">
              <button onClick={() => { onDelete(); setSubMenu(null); }}
                className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors duration-150">
                <Trash2 size={14} /> 删除
              </button>
            </div>
          </div>
        </Portal>
      )}
      {datePopOpen && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setDatePopOpen(false)} aria-hidden="true" />
          <div className="fixed z-[270] popover-surface border rounded-xl p-2"
            style={{ top: '20%', left: '50%', transform: 'translateX(-50%)' }}>
            <DatePicker startOpen showTime value={child.due_date || ''}
              onChange={(v) => { updateTask.mutate({ id: child.id, due_date: v }); setDatePopOpen(false); }} />
          </div>
        </Portal>
      )}
      {reminderPopOpen && child.due_date && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setReminderPopOpen(false)} aria-hidden="true" />
          <div className="fixed z-[270] popover-surface border rounded-xl shadow-[var(--popover-shadow)] overflow-hidden"
            style={{ top: '20%', left: '50%', transform: 'translateX(-50%)' }}>
            <ReminderList taskId={child.id} dueDate={child.due_date} />
          </div>
        </Portal>
      )}
    </>
  );
}

export function TaskCard({ task, depth = 0, onEditingChange }: { task: Task; depth?: number; onEditingChange?: (editing: boolean) => void }) {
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
  const [editingTitle, setEditingTitle] = useState(false);
  const [editTitleValue, setEditTitleValue] = useState('');
  const editInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const subtaskInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (editingTitle) setTimeout(() => { editInputRef.current?.focus(); editInputRef.current?.select(); }, 0);
  }, [editingTitle]);

  useEffect(() => {
    if (addingSubtask) setTimeout(() => subtaskInputRef.current?.focus(), 0);
  }, [addingSubtask]);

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

  const children = task.children || [];
  const hasChildren = children.length > 0;

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  const doDelete = () => {
    const deleted = task;
    const deletedChildren = task.children || [];
    if (selectedTaskId === task.id) setSelectedTaskId(null);
    deleteTask.mutate(task.id);
    toast.success(
      () => (
        <span>任务已删除 &middot; <button onClick={async () => { const parent = await createTask.mutateAsync({ title: deleted.title, description: deleted.description, priority: deleted.priority, due_date: deleted.due_date || undefined, tag_ids: deleted.tag_ids, parent_task_id: deleted.parent_task_id || undefined }); for (const child of deletedChildren) { await createTask.mutateAsync({ title: child.title, description: child.description, parent_task_id: parent.id }); } toast.dismiss(); }} className="font-semibold underline underline-offset-2 px-1 text-xs">撤销</button></span>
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

  const handleToggleComplete = () => {
    const next = !task.is_completed;
    updateTask.mutate({ id: task.id, is_completed: next });
    toast.success(next ? '任务已完成' : '已重新打开');
    setContextMenu(null);
  };

  const handleStartEdit = (e: React.MouseEvent) => {
    if (selectionMode) return;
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
            <button onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_completed: !task.is_completed }); }}
              className={cn(
                'w-[18px] h-[18px] mt-[2px] rounded-full border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors duration-150 pressable',
                task.is_completed
                  ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
                  : overdue
                    ? 'border-[var(--signal-danger)] bg-[var(--signal-danger-soft)] hover:opacity-85'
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
            onClick={() => { if (selectionMode) { toggleTaskSelection(task.id); } else { setSelectedTaskId(task.id); } }}
            role="button" tabIndex={0} draggable={!selectionMode && !editingTitle}
            onDragStart={(e) => { if (selectionMode || editingTitle) { e.preventDefault(); return; } e.dataTransfer.setData('text/plain', task.id); e.dataTransfer.effectAllowed = 'move'; }}
            onKeyDown={(e) => { if (e.key === 'Enter') setSelectedTaskId(task.id); }}>
            <div className="flex-1 min-w-0">
              {/* Row 1: Aligned title rail + subtle trailing markers */}
              <div className="flex items-center gap-2 min-w-0">
                {editingTitle ? (
                  <input ref={editInputRef} value={editTitleValue} onChange={(e) => setEditTitleValue(e.target.value)}
                    onKeyDown={handleEditKeyDown} onBlur={handleSaveEdit} onClick={(e) => e.stopPropagation()}
                    className="flex-1 min-w-[120px] text-[14px] font-medium px-1.5 py-0.5 rounded-md bg-[var(--surface-elevated)] border border-[var(--line-strong)] outline-none text-[var(--ink-primary)]" />
                ) : (
                  <span className="flex items-center gap-1.5 min-w-0" onClick={handleStartEdit} title="点击编辑标题">
                    <span className={cn(
                      'text-[14px] leading-[1.45] font-medium truncate cursor-text',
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
              </div>

              {/* Row 2: Aligned secondary metadata strip (status / subtasks / tags / description) */}
              {(hasChildren || taskTags.length > 0 || task.description || isSuspended || isAbandoned) && (
                <div className="flex items-center gap-1.5 mt-1 min-w-0 text-[11.5px] text-[var(--ink-tertiary)]">
                  {isSuspended && (
                    <span className="px-1.5 py-[1px] rounded-md bg-[var(--chip-surface)] text-[var(--ink-secondary)] shrink-0">已挂起</span>
                  )}
                  {isAbandoned && (
                    <span className="px-1.5 py-[1px] rounded-md bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] shrink-0">已放弃</span>
                  )}
                  {hasChildren && (
                    <button
                      onClick={(e) => { e.stopPropagation(); setSubtaskExpanded(!subtaskExpanded); }}
                      className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-md bg-[var(--chip-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors shrink-0 tabular-nums"
                      aria-label={subtaskExpanded ? '收起子任务' : '展开子任务'}
                    >
                      {subtaskExpanded ? <ChevronDown size={11.5} /> : <ChevronRight size={11.5} />}
                      <span>{children.filter((c) => c.is_completed).length}/{children.length}</span>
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
                      ? 'px-2 py-0.5 rounded-md bg-[var(--signal-danger-soft)] text-red-700/90 dark:text-red-400/95 font-medium'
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
          <div className="ml-[30px] mt-2.5 pt-1 border-t border-[var(--line-hairline)] divide-y divide-[var(--line-subtask)]">
            {children.length > 0 && (
              <DndContext sensors={subtaskSensors} collisionDetection={closestCenter} onDragEnd={handleSubtaskDragEnd}>
                <SortableContext items={children.map((c) => c.id)} strategy={verticalListSortingStrategy}>
                  {children.map((child) => (
                    <SortableSubtaskRow key={child.id} child={child}
                      onToggle={() => updateTask.mutate({ id: child.id, is_completed: !child.is_completed })}
                      onDelete={() => { const deleted = child; deleteTask.mutate(child.id); toast.success(() => (<span>子任务已删除 &middot; <button onClick={() => { createTask.mutate({ title: deleted.title, description: deleted.description, parent_task_id: deleted.parent_task_id || undefined }); toast.dismiss(); }} className="font-semibold underline underline-offset-2 px-1 text-xs">撤销</button></span>), { duration: 8000 }); }} />
                  ))}
                </SortableContext>
              </DndContext>
            )}
            {addingSubtask && (
              <div className="pt-1.5">
                <div className="px-2 py-1.5 rounded-md bg-[var(--surface-recessed)]/70">
                  <div className="flex items-center gap-2">
                    <div className="w-[15px] h-[15px] rounded-full border-[1.5px] border-[var(--line-strong)] flex-shrink-0" />
                    <input ref={subtaskInputRef} autoFocus value={newSubtaskTitle}
                      onChange={(e) => setNewSubtaskTitle(e.target.value)}
                      onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter' && newSubtaskTitle.trim()) { createTask.mutate({ title: newSubtaskTitle.trim(), parent_task_id: task.id }); setNewSubtaskTitle(''); setAddingSubtask(false); } if (e.key === 'Escape') { setNewSubtaskTitle(''); setAddingSubtask(false); } }}
                      placeholder="子任务标题..." className="flex-1 text-[12.5px] bg-transparent outline-none placeholder:text-[var(--ink-tertiary)] text-[var(--ink-primary)]" />
                    <button onClick={() => { if (!newSubtaskTitle.trim()) return; createTask.mutate({ title: newSubtaskTitle.trim(), parent_task_id: task.id }); setNewSubtaskTitle(''); setAddingSubtask(false); }}
                      disabled={!newSubtaskTitle.trim()}
                      className="shrink-0 w-6 h-6 rounded-md flex items-center justify-center bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors">
                      <Plus size={13} strokeWidth={2.2} />
                    </button>
                    <button onClick={() => { setNewSubtaskTitle(''); setAddingSubtask(false); }}
                      className="shrink-0 p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors">
                      <X size={13} />
                    </button>
                  </div>
                </div>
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
            {depth === 0 && (
              <button onClick={() => { setNewSubtaskTitle(''); setSubtaskExpanded(true); setAddingSubtask(true); setContextMenu(null); }} className={menuItemCls}>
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
                  className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--signal-danger)] text-white hover:opacity-90 transition-opacity font-medium">删除</button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
