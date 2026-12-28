import { useState, useEffect, useRef, useCallback, useMemo, Suspense, lazy } from 'react';
import { useTask, useUpdateTask, useDeleteTask, useCreateTask, useReorderTasks, useToggleMyDay, useTaskReminders } from '../../hooks/useTasks';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useTags } from '../../hooks/useTags';
import { useTaskNotes, useToggleTaskNote } from '../../hooks/useTaskNotes';
import { useUIStore } from '../../stores/uiStore';
import { todayISO, isOverdue, formatLocalTime, getReminderPresets, getReminderLabel } from '../../lib/date';
import { cn } from '../../lib/cn';
import { stripHtml } from '../../lib/html';
import {
  buildSubtaskRestoreInput,
  getIncompleteActiveSubtasks,
  getSubtaskProgress,
  getSubtaskStatusRestorePatch,
  shouldPromptCompleteParent,
} from '../../lib/subtask';
import { queryKeys, invalidateReminders } from '../../lib/queryKeys';
import { getRepositories } from '../../domain/repositories/current';
import type { Task, UpdateTaskInput } from '../../types/task';
import type { Tag as TagType } from '../../types/tag';
import {
  Trash2, Tag, Flag, Sun, SunDim, Pin, X, Check, AlignLeft, ListChecks,
  Plus, Timer, Sparkles, PenLine, StickyNote, Bell, Maximize2,
  ChevronDown, ChevronRight, ArrowLeft, ArrowUpRight, GripVertical,
} from 'lucide-react';
import { usePomodoroStore } from '../../stores/pomodoroStore';
import { RecurrencePicker } from '../shared/RecurrencePicker';
import { DatePicker } from '../shared/DatePicker';
import { NlpHighlightInput } from '../shared/NlpHighlightInput';
import { ReminderList } from '../shared/ReminderList';
import { Portal } from '../shared/Portal';
import { useTaskNlpInput } from '../../hooks/useTaskNlpInput';
import { SubtaskReminderButton } from './SubtaskReminderButton';
import { SubtaskDateChip } from './SubtaskDateChip';
import { SubtaskDescription } from './SubtaskDescription';
import { SubtaskActionMenu, SubtaskStatusButton } from './SubtaskActionMenu';
import { BreakdownPanel } from '../ai/BreakdownPanel';
import { PolishPanel } from '../ai/PolishPanel';
import { usePolishStore } from '../../stores/polishStore';
import { useBreakdownStore } from '../../stores/breakdownStore';
import { ProgressTab } from './progress/ProgressTab';
import { useProgressOverview } from '../../hooks/useProgress';
import { useScrollShadow } from '../../hooks/useScrollState';
import { toast } from 'sonner';
import { PRIORITY_CSS_VAR, priorityLabels } from '../../lib/priority';
import {
  DndContext, closestCenter, PointerSensor, useSensor, useSensors, type DragEndEvent,
} from '@dnd-kit/core';
import { arrayMove, SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

import type { RichTextEditorActions } from '../shared/RichTextEditor';

const RichTextEditor = lazy(() => import('../shared/RichTextEditor').then((m) => ({ default: m.RichTextEditor })));

const priorityOptions: { level: number; label: string; color: string }[] = [
  { level: 0, label: '无', color: PRIORITY_CSS_VAR[0] },
  { level: 1, label: '低', color: PRIORITY_CSS_VAR[1] },
  { level: 2, label: '中', color: PRIORITY_CSS_VAR[2] },
  { level: 3, label: '高', color: PRIORITY_CSS_VAR[3] },
  { level: 4, label: '紧急', color: PRIORITY_CSS_VAR[4] },
];

const tagsEqual = (a: string[], b: string[]) => a.length === b.length && a.every((t) => b.includes(t));

/** AI 生成前等待任务保存的上限:本地 SQLite 写入毫秒级,超时即视为保存链路挂起。 */
const FLUSH_SAVE_TIMEOUT_MS = 8000;

interface LocalState {
  title: string;
  description: string;
  priority: number;
  due_date: string;
  tag_ids: string[];
  recurrence: string;
  is_completed: boolean;
}

/** 14px 微型圆环进度胶囊：紧贴「子任务」标题右侧，全部完成时转为柔和绿 */
function MiniProgressRing({ done, total }: { done: number; total: number }) {
  const r = 5.5;
  const circumference = 2 * Math.PI * r;
  const ratio = total > 0 ? done / total : 0;
  const dashOffset = circumference * (1 - ratio);
  const allDone = total > 0 && done === total;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium tabular-nums transition-colors',
        allDone
          ? 'bg-[var(--signal-success-soft)] text-[var(--signal-success)]'
          : 'bg-[var(--surface-recessed)] text-[var(--ink-secondary)]',
      )}
    >
      <svg width="14" height="14" viewBox="0 0 14 14" className="shrink-0" aria-hidden="true">
        <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" strokeOpacity={0.22} strokeWidth={1.8} />
        <circle
          cx="7"
          cy="7"
          r={r}
          fill="none"
          stroke={allDone ? 'var(--signal-success)' : 'var(--action-primary)'}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeDasharray={circumference.toFixed(2)}
          strokeDashoffset={dashOffset.toFixed(2)}
          transform="rotate(-90 7 7)"
          style={{ transition: 'stroke-dashoffset 240ms ease' }}
        />
      </svg>
      <span>{done}/{total}</span>
    </span>
  );
}

function ParentTaskBreadcrumb({
  parentTaskId,
  taskId,
}: {
  parentTaskId: string;
  taskId: string;
}) {
  const { data: parentDetail } = useTask(parentTaskId);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const updateTask = useUpdateTask();
  const queryClient = useQueryClient();

  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--surface-recessed)]/70 border border-[var(--line-hairline)] text-[11.5px]">
      <button
        type="button"
        onClick={() => setSelectedTaskId(parentTaskId)}
        className="inline-flex items-center gap-1.5 min-w-0 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
        title="返回所属主任务"
      >
        <ArrowLeft size={12} className="shrink-0 text-[var(--accent-ink)]" />
        <span className="text-[var(--ink-tertiary)] shrink-0">所属主任务</span>
        <span className="font-medium truncate text-[var(--ink-primary)]">
          {parentDetail?.task.title || '查看主任务'}
        </span>
      </button>
      <button
        type="button"
        onClick={() => {
          updateTask.mutate(
            { id: taskId, parent_task_id: null },
            {
              onSuccess: () => {
                queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(parentTaskId) });
                queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(taskId) });
                toast.success('已转为独立任务');
              },
            },
          );
        }}
        className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[11px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        title="脱离父任务，成为顶层独立任务"
      >
        <ArrowUpRight size={11} />
        转为独立任务
      </button>
    </div>
  );
}

function EditableSubtaskTitle({
  child,
  editing,
  onEditingChange,
}: {
  child: Task;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
}) {
  const updateTask = useUpdateTask();
  const [val, setVal] = useState(child.title);
  const ref = useRef<HTMLInputElement>(null);
  const cancellingRef = useRef(false);

  useEffect(() => {
    if (editing) {
      cancellingRef.current = false;
      setTimeout(() => {
        ref.current?.focus();
        ref.current?.select();
      }, 0);
    }
  }, [editing]);

  const commitTitle = () => {
    if (cancellingRef.current) {
      cancellingRef.current = false;
      return;
    }
    const t = val.trim();
    if (t && t !== child.title) {
      updateTask.mutate({ id: child.id, title: t });
    }
    onEditingChange(false);
  };

  if (editing) {
    return (
      <input
        ref={ref}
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
            onEditingChange(false);
          }
        }}
        onBlur={commitTitle}
        className="w-full text-[12.5px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] outline-none ring-1 ring-[var(--accent-ring)] text-[var(--ink-primary)]"
      />
    );
  }
  return (
    <div className="flex items-center gap-1.5 min-w-0">
      <span
        className={cn(
          'text-[12.5px] truncate cursor-text leading-[1.45]',
          child.is_abandoned && 'line-through text-[var(--ink-muted)]',
          child.is_suspended && !child.is_abandoned && 'italic text-[var(--ink-tertiary)]',
          child.is_completed && !child.is_abandoned && 'line-through text-[var(--ink-muted)]',
          !child.is_completed && !child.is_suspended && !child.is_abandoned && 'text-[var(--ink-subtask)]',
        )}
        onClick={(e) => {
          e.stopPropagation();
          setVal(child.title);
          onEditingChange(true);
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
    </div>
  );
}

/** 详情面板子任务行：极简发丝分割无卡片盒，支持拖拽排序、右键菜单、hover 操作前置防日期抖动。 */
function DetailSubtaskRow({
  child,
  onToggle,
  onDelete,
  onPromoted,
}: {
  child: Task;
  onToggle: () => void;
  onDelete: () => void;
  onPromoted?: () => void;
}) {
  const [titleEditing, setTitleEditing] = useState(false);
  const [descEditing, setDescEditing] = useState(false);
  const [subMenu, setSubMenu] = useState<{ x: number; y: number } | null>(null);
  const anyEditing = titleEditing || descEditing;
  const hasDesc = Boolean(stripHtml(child.description));

  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: child.id,
    disabled: anyEditing,
  });

  const handleTitleEditingChange = useCallback((editing: boolean) => {
    setTitleEditing(editing);
    if (editing) setDescEditing(false);
  }, []);

  const handleDescEditingChange = useCallback((editing: boolean) => {
    setDescEditing(editing);
    if (editing) setTitleEditing(false);
  }, []);

  const style = { transform: CSS.Translate.toString(transform), transition };

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(anyEditing ? {} : attributes)}
      {...(anyEditing ? {} : listeners)}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setSubMenu({ x: e.clientX, y: e.clientY });
      }}
      className={cn(
        'border-b border-[var(--line-subtask)] last:border-b-0 py-0.5',
        isDragging && 'opacity-50 z-50',
        anyEditing ? 'cursor-default' : 'cursor-grab active:cursor-grabbing [&_button]:cursor-pointer',
      )}
    >
      <div
        className={cn(
          'flex items-start gap-2 py-2 px-2 -mx-2 rounded-lg transition-colors group',
          isDragging
            ? 'bg-[var(--surface-elevated)] ring-1 ring-[var(--line-strong)] shadow-[var(--card-shadow-expanded)]'
            : 'hover:bg-[var(--surface-hover)]',
          (child.is_completed || child.is_suspended || child.is_abandoned) && 'opacity-65',
        )}
      >
        <span
          aria-hidden="true"
          className="mt-[3px] -ml-1 text-[var(--ink-muted)] opacity-0 group-hover:opacity-60 transition-opacity shrink-0"
        >
          <GripVertical size={12} />
        </span>
        <SubtaskStatusButton child={child} onToggle={onToggle} />
        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
          <EditableSubtaskTitle
            child={child}
            editing={titleEditing}
            onEditingChange={handleTitleEditingChange}
          />
          <SubtaskDescription
            taskId={child.id}
            description={child.description}
            editing={descEditing}
            onEditingChange={handleDescEditingChange}
            maxLines={2}
          />
        </div>
        {!anyEditing && (
          <div className="flex items-center gap-1 shrink-0 pt-0.5">
            {/* Hover-only secondary ops placed before persistent date pill so date never jumps */}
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
                className="shrink-0 p-1 rounded opacity-0 group-hover:opacity-100 focus:opacity-100 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-opacity cursor-pointer"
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
                'shrink-0 p-1 rounded opacity-0 group-hover:opacity-100 focus:opacity-100 hover:bg-[var(--surface-hover)] transition-opacity cursor-pointer',
                hasDesc
                  ? 'text-[var(--accent-ink)]'
                  : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
              )}
            >
              <AlignLeft size={12} />
            </button>
            {!child.due_date && (
              <SubtaskDateChip
                child={child}
                emptyTriggerClassName="opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
              />
            )}
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              aria-label="删除子任务"
              className="shrink-0 p-1 rounded opacity-0 group-hover:opacity-100 focus:opacity-100 text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] transition-opacity cursor-pointer"
            >
              <X size={12} />
            </button>
            {child.due_date && (
              <>
                <SubtaskDateChip child={child} />
                <SubtaskReminderButton child={child} />
              </>
            )}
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
        onPromoted={onPromoted}
      />
    </div>
  );
}

/** 内联新建子任务：闲置时安静单行，点击展开后支持一步设置标题 + 执行说明 + 截止时间 + 提醒 */
function SubtasksAddForm({ taskId, parentTaskId }: { taskId: string; parentTaskId: string }) {
  const createTask = useCreateTask();
  const queryClient = useQueryClient();
  const [expanded, setExpanded] = useState(false);
  const [description, setDescription] = useState('');
  const {
    title,
    setTitle,
    nlp,
    effectiveTitle,
    effectiveDueDate,
    dueDateFromNlp,
    effectiveReminder,
    canPersistReminder,
    setManualDueDate,
    setManualReminder,
    suppressSpan,
    reset: resetNlp,
  } = useTaskNlpInput({ contextDueDate: '' });
  const [openRemMenu, setOpenRemMenu] = useState(false);
  const [remPos, setRemPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const remBtnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const descRef = useRef<HTMLTextAreaElement>(null);

  const subtaskNlpSpans = useMemo(
    () => nlp.spans.filter((s) => s.kind === 'datetime' || s.kind === 'date' || s.kind === 'time' || s.kind === 'reminder'),
    [nlp.spans],
  );

  const resetForm = (keepOpen: boolean) => {
    resetNlp();
    setDescription('');
    if (descRef.current) descRef.current.style.height = 'auto';
    setOpenRemMenu(false);
    setExpanded(keepOpen);
    if (keepOpen) {
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  };

  const handleAdd = () => {
    const t = effectiveTitle.trim();
    if (!t) return;
    const desc = description.trim();
    const pickedDue = effectiveDueDate;
    const pickedOffset = canPersistReminder ? effectiveReminder : '';
    createTask.mutate(
      {
        title: t,
        ...(desc ? { description: desc } : {}),
        parent_task_id: taskId,
        due_date: pickedDue || undefined,
        reminder: pickedOffset || undefined,
      },
      {
        onSuccess: async (created) => {
          if (pickedOffset && (pickedDue || pickedOffset.startsWith('custom:')) && created?.id) {
            try {
              await getRepositories().reminders.create({
                taskId: created.id,
                offset: pickedOffset,
                dueDate: pickedDue || undefined,
              });
              invalidateReminders(queryClient);
            } catch {
              toast.error('子任务已创建，但提醒添加失败');
            }
          }
          queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(parentTaskId || taskId) });
          resetForm(true);
        },
      },
    );
  };

  const toggleRemMenu = () => {
    const rect = remBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const popH = 220;
      const popW = 196;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - popW - 8));
      const spaceBelow = window.innerHeight - rect.bottom;
      setRemPos(spaceBelow >= popH + 8
        ? { top: rect.bottom + 6, left }
        : { bottom: window.innerHeight - rect.top + 6, left });
    }
    setOpenRemMenu((prev) => !prev);
  };

  if (!expanded) {
    return (
      <button
        type="button"
        onClick={() => {
          setExpanded(true);
          setTimeout(() => inputRef.current?.focus(), 0);
        }}
        className="w-full text-left flex items-center gap-2 px-2 py-2 -mx-2 mt-1 rounded-lg text-[12.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
      >
        <Plus size={13.5} className="shrink-0 opacity-80" />
        <span>添加子任务（可顺手写说明、设截止时间与提醒）...</span>
      </button>
    );
  }

  const presetEntries = Object.entries(getReminderPresets());

  return (
    <div className="rounded-xl p-2.5 mt-2 space-y-2 bg-[var(--surface-recessed)]/50 border border-[var(--line-strong)] transition-colors">
      <div className="flex items-center gap-2">
        <span className="w-[15px] h-[15px] rounded-full border-[1.5px] border-[var(--line-strong)] shrink-0" />
        <NlpHighlightInput
          ref={inputRef}
          value={title}
          spans={subtaskNlpSpans}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
            if (e.key === 'Escape') resetForm(false);
          }}
          placeholder="输入子任务标题（支持 明天3点 等自然语言），Enter 添加 / Tab 写说明..."
          className="text-[13px] py-0.5 text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
        />
      </div>

      <div className="pl-[23px]">
        <textarea
          ref={descRef}
          value={description}
          onChange={(e) => {
            setDescription(e.target.value);
            e.target.style.height = 'auto';
            e.target.style.height = `${e.target.scrollHeight}px`;
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              handleAdd();
            }
            if (e.key === 'Escape') resetForm(false);
          }}
          rows={1}
          placeholder="添加执行说明（可选，Ctrl+Enter 提交）..."
          className="w-full max-h-32 overflow-y-auto text-[12px] leading-[1.5] bg-transparent outline-none text-[var(--ink-secondary)] placeholder:text-[var(--ink-muted)] resize-none"
        />
      </div>

      {subtaskNlpSpans.length > 0 && (
        <div className="pl-[23px] flex flex-wrap items-center gap-1 text-[10.5px]">
          {subtaskNlpSpans.map((sp) => (
            <button
              key={`${sp.key}-${sp.start}`}
              type="button"
              onClick={() => suppressSpan(sp.key)}
              title="点击还原为纯文本"
              aria-label={`取消识别 ${sp.raw}`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)] font-medium tabular-nums hover:opacity-80 cursor-pointer"
            >
              <span className="opacity-75">「{sp.raw}」</span>
              <span>{sp.label}</span>
              <X size={9.5} className="opacity-60" />
            </button>
          ))}
        </div>
      )}

      <div className="pl-[23px] flex flex-wrap items-center gap-1.5">
        <DatePicker
          value={effectiveDueDate}
          onChange={(val) => {
            setManualDueDate(val);
            if (!val) setManualReminder('');
          }}
          showTime
          iconOnly="label"
          placeholder="截止时间"
          hoverClear
          triggerClassName={dueDateFromNlp ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]' : undefined}
        />

        <div className="relative">
          <button
            ref={remBtnRef}
            type="button"
            onClick={toggleRemMenu}
            className={cn(
              'group/chip inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md transition-colors cursor-pointer',
              effectiveReminder
                ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)] font-medium'
                : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
            )}
          >
            <Bell size={12} />
            <span>{effectiveReminder ? getReminderLabel(effectiveReminder) : '提醒'}</span>
            {effectiveReminder && (
              <span
                role="button"
                tabIndex={0}
                aria-label="清除子任务提醒"
                onClick={(e) => {
                  e.stopPropagation();
                  setManualReminder('');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.stopPropagation();
                    setManualReminder('');
                  }
                }}
                className="inline-flex items-center justify-center overflow-hidden w-0 opacity-0 group-hover/chip:w-3 group-hover/chip:opacity-70 hover:!opacity-100 transition-all duration-150"
              >
                <X size={11} />
              </span>
            )}
          </button>

          {openRemMenu && (
            <Portal>
              <div className="fixed inset-0 z-[260]" onClick={() => setOpenRemMenu(false)} aria-hidden="true" />
              <div
                className="fixed z-[270] popover-surface border rounded-xl shadow-[var(--popover-shadow)] p-2 w-[204px] space-y-1.5"
                style={remPos ?? {}}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="text-[10.5px] px-1 text-[var(--ink-tertiary)]">
                  {effectiveDueDate ? '选择提醒时间' : '选提醒将自动附带今日 09:00'}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {presetEntries.map(([key, { label }]) => {
                    const active = effectiveReminder === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => {
                          if (!effectiveDueDate) setManualDueDate(`${todayISO()} 09:00`);
                          setManualReminder(key);
                          setOpenRemMenu(false);
                        }}
                        className={cn(
                          'px-2 py-1.5 rounded-lg text-[11.5px] text-left transition-colors cursor-pointer truncate',
                          active
                            ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] font-medium'
                            : 'bg-[var(--surface-recessed)]/80 text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </Portal>
          )}
        </div>

        <div className="flex-1" />

        <button
          type="button"
          onClick={() => resetForm(false)}
          className="px-2 py-1 rounded-md text-[12px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        >
          取消
        </button>
        <button
          type="button"
          onClick={handleAdd}
          disabled={!effectiveTitle.trim()}
          className={cn(
            'px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors pressable',
            effectiveTitle.trim()
              ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] cursor-pointer'
              : 'bg-[var(--surface-recessed)] text-[var(--ink-muted)] cursor-not-allowed',
          )}
        >
          添加
        </button>
      </div>
    </div>
  );
}

export function TaskDetail({ hasExternalClose, compactTop }: { hasExternalClose?: boolean; compactTop?: boolean } = {}) {
  const selectedTaskId = useUIStore((s) => s.selectedTaskId);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const { data: detail, isLoading } = useTask(selectedTaskId);
  const queryClient = useQueryClient();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const createTask = useCreateTask();
  const reorderTasks = useReorderTasks();
  const toggleMyDay = useToggleMyDay();
  const { data: tags } = useTags();
  const { data: taskNotes } = useTaskNotes();
  const toggleTaskNote = useToggleTaskNote();
  useTranslation();

  const [local, setLocal] = useState<LocalState | null>(null);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const originalRef = useRef<LocalState | null>(null);
  const taskRef = useRef(detail?.task);
  const mutateRef = useRef(updateTask.mutate);
  const localRef = useRef<LocalState | null>(null);
  useEffect(() => { mutateRef.current = updateTask.mutate; });
  useEffect(() => { localRef.current = local; });

  const [openPriority, setOpenPriority] = useState(false);
  const [openTag, setOpenTag] = useState(false);
  const [priorityPos, setPriorityPos] = useState<{ top: number; left: number } | null>(null);
  const [tagPos, setTagPos] = useState<{ top: number; left: number } | null>(null);
  const [reminderPos, setReminderPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const priorityBtnRef = useRef<HTMLElement>(null);
  const tagBtnRef = useRef<HTMLElement>(null);
  const reminderBtnRef = useRef<HTMLButtonElement>(null);
  const editorActionsRef = useRef<RichTextEditorActions | null>(null);

  useEffect(() => { if (detail) taskRef.current = detail.task; });

  useEffect(() => {
    if (selectedTaskId) {
      queryClient.refetchQueries({ queryKey: queryKeys.tasks.detail(selectedTaskId) });
    }
  }, [selectedTaskId, queryClient]);

  const detailTaskId = detail?.task.id;
  const detailUpdatedAt = detail?.task.updated_at;
  useEffect(() => {
    const task = taskRef.current;
    if (task && detailTaskId && selectedTaskId && task.id === detailTaskId) {
      const server = {
        title: task.title,
        description: task.description,
        priority: task.priority,
        due_date: task.due_date || '',
        tag_ids: task.tag_ids || [],
        recurrence: task.recurrence || '',
        is_completed: task.is_completed,
      };
      // 使用函数式更新，在运行时保留本地已修改但尚未保存的字段，
      // 防止异步 doSave 返回后旧服务器数据覆盖用户新输入（快速连续选择时的回弹问题）
      setLocal((prev) => {
        if (!prev) return server;
        const orig = originalRef.current;
        if (!orig) return server;
        const merged: Record<string, unknown> = { ...server };
        for (const key of Object.keys(merged) as (keyof LocalState)[]) {
          if (key === 'tag_ids') {
            if (!tagsEqual(prev[key] as string[], orig[key] as string[])) {
              merged[key] = prev[key];
            }
          } else if (prev[key] !== orig[key]) {
            merged[key] = prev[key];
          }
        }
        return merged as unknown as LocalState;
      });
      originalRef.current = server;
    }
  }, [detailTaskId, detailUpdatedAt, selectedTaskId]);

  const buildSaveInput = useCallback((currentLocal: LocalState): UpdateTaskInput | null => {
    const task = taskRef.current;
    if (!task) return null;
    const input: UpdateTaskInput = { id: task.id };
    if (currentLocal.title !== task.title) input.title = currentLocal.title;
    if (currentLocal.description !== task.description) input.description = currentLocal.description;
    if (currentLocal.priority !== task.priority) input.priority = currentLocal.priority;
    if (currentLocal.due_date !== (task.due_date || '')) input.due_date = currentLocal.due_date || '';
    if (!tagsEqual(currentLocal.tag_ids, task.tag_ids || [])) input.tag_ids = currentLocal.tag_ids;
    if (currentLocal.recurrence !== (task.recurrence || '')) input.recurrence = currentLocal.recurrence || '';
    if (Object.keys(input).length === 1) return null;
    return input;
  }, []);

  const doSave = useCallback((currentLocal: LocalState) => {
    const input = buildSaveInput(currentLocal);
    if (!input) return;
    mutateRef.current(input, {
      onSuccess: () => { originalRef.current = currentLocal; },
      onError: () => { toast.error('保存失败'); },
    });
  }, [buildSaveInput]);

  // 可等待的立即保存:AI 拆解等外部能力在生成前必须确认当前编辑已落库。
  const flushSave = useCallback(async (): Promise<void> => {
    if (saveTimerRef.current) {
      clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const currentLocal = localRef.current;
    if (!currentLocal) return;
    const input = buildSaveInput(currentLocal);
    if (!input) return;
    const settled = new Promise<void>((resolve, reject) => {
      mutateRef.current(input, {
        onSuccess: () => { originalRef.current = currentLocal; resolve(); },
        onError: (err) => reject(err),
      });
    });
    const timeout = new Promise<never>((_, reject) => {
      setTimeout(
        () => reject({ code: 'save_timeout', message: '任务保存超时,请稍后重试' }),
        FLUSH_SAVE_TIMEOUT_MS,
      );
    });
    await Promise.race([settled, timeout]);
  }, [buildSaveInput]);

  useEffect(() => {
    if (!local || !originalRef.current) return;
    const orig = originalRef.current;
    const hasChanges =
      local.title !== orig.title ||
      local.description !== orig.description ||
      local.priority !== orig.priority ||
      local.due_date !== orig.due_date ||
      !tagsEqual(local.tag_ids, orig.tag_ids) ||
      local.recurrence !== orig.recurrence;
    if (!hasChanges) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => { saveTimerRef.current = null; doSave(local); }, 800);
    return () => {
      if (saveTimerRef.current) {
        clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
        doSave(local);
      }
    };
  }, [local, doSave]);

  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showPolish, setShowPolish] = useState(false);
  const [remindersPopover, setRemindersPopover] = useState<{ taskId: string | null; open: boolean }>({ taskId: null, open: false });
  const openReminders = remindersPopover.taskId === selectedTaskId ? remindersPopover.open : false;
  const setOpenReminders = (open: boolean) => setRemindersPopover({ taskId: selectedTaskId, open });

  // 双页签:普通选中任务默认内容页;仅显式切换时进入进展记录,切换任务回到默认
  const [tabState, setTabState] = useState<{ taskId: string | null; tab: 'content' | 'progress' }>({ taskId: null, tab: 'content' });
  const activeTab = tabState.taskId === selectedTaskId ? tabState.tab : 'content';
  const setActiveTab = (tab: 'content' | 'progress') => setTabState({ taskId: selectedTaskId, tab });

  const polishSession = usePolishStore((s) => s.sessions[selectedTaskId ?? '']);
  const breakdownSession = useBreakdownStore((s) => s.sessions[selectedTaskId ?? '']);
  const [dismissedPolishId, setDismissedPolishId] = useState<string | null>(null);
  const [dismissedBreakdownId, setDismissedBreakdownId] = useState<string | null>(null);
  const polishGenerating = polishSession?.status === 'generating';
  const breakdownGenerating = breakdownSession?.status === 'generating';
  const showPolishPanel =
    showPolish || (polishGenerating && dismissedPolishId !== polishSession?.requestId);
  const showBreakdownPanel =
    showBreakdown || (breakdownGenerating && dismissedBreakdownId !== breakdownSession?.requestId);
  const closePolish = () => {
    setShowPolish(false);
    if (polishSession?.requestId) setDismissedPolishId(polishSession.requestId);
  };
  const closeBreakdown = () => {
    setShowBreakdown(false);
    if (breakdownSession?.requestId) setDismissedBreakdownId(breakdownSession.requestId);
  };

  const update = (patch: Partial<LocalState>) => {
    setLocal((prev) => (prev ? { ...prev, ...patch } : null));
  };

  // Hooks 必须在所有条件 return 之前调用
  const tagMap = useMemo(() => {
    if (!tags) return new Map();
    return new Map(tags.map((t) => [t.id, t]));
  }, [tags]);
  const pomodoroActive = usePomodoroStore((s) => s.isRunning && s.taskId === selectedTaskId);
  const { data: taskReminders } = useTaskReminders(detail?.task.id ?? null);
  const { data: progressOverview } = useProgressOverview(detail?.task.id ?? undefined);
  const { scrollRef, scrolled, onScroll, resetScroll } = useScrollShadow();
  const [completedSubtasksState, setCompletedSubtasksState] = useState<{ taskId: string | null; open: boolean }>({
    taskId: null,
    open: false,
  });
  const showCompletedSubtasks = completedSubtasksState.taskId === selectedTaskId ? completedSubtasksState.open : false;
  const setShowCompletedSubtasks = (open: boolean) => setCompletedSubtasksState({ taskId: selectedTaskId, open });
  const subtaskSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );
  const reminderCount = (taskReminders ?? []).length;

  if (!selectedTaskId) return null;
  if (isLoading) return <p className="text-[13px] text-[var(--ink-tertiary)] py-12 text-center">加载中...</p>;
  if (!detail || !local) return <p className="text-[13px] text-[var(--ink-tertiary)] py-12 text-center">未找到任务</p>;

  const { task, children } = detail;

  const handleDelete = () => {
    if (children.length > 0) {
      setShowDeleteConfirm(true);
      return;
    }
    doDelete();
  };

  const doDelete = () => {
    const deletedTask = task;
    const deletedChildren = children;
    setSelectedTaskId(null);
    deleteTask.mutate(task.id, {
      onSuccess: () => {
        toast.success(
          () => (
            <span>
              任务已删除 &middot;{' '}
              <button
                onClick={async () => {
                  const parent = await createTask.mutateAsync({
                    title: deletedTask.title,
                    description: deletedTask.description,
                    priority: deletedTask.priority,
                    due_date: deletedTask.due_date || undefined,
                    tag_ids: deletedTask.tag_ids,
                    parent_task_id: deletedTask.parent_task_id || undefined,
                    recurrence: deletedTask.recurrence || undefined,
                  });
                  for (const child of deletedChildren) {
                    const rebuilt = await createTask.mutateAsync(buildSubtaskRestoreInput(child, parent.id));
                    const patch = rebuilt?.id ? getSubtaskStatusRestorePatch(child, rebuilt.id) : null;
                    if (patch) updateTask.mutate(patch);
                  }
                  toast.dismiss();
                }}
                className="font-semibold text-[var(--ink-primary)] underline underline-offset-2 px-1 py-0.5 text-xs"
              >
                撤销
              </button>
            </span>
          ),
          { duration: 8000 },
        );
      },
    });
  };

  const toggleComplete = () => {
    const next = !local.is_completed;
    updateTask.mutate({ id: task.id, is_completed: next });
    setLocal((prev) => (prev ? { ...prev, is_completed: next } : null));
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
                className="font-semibold text-[var(--ink-primary)] underline underline-offset-2 px-1 py-0.5 text-xs cursor-pointer"
              >
                一并完成
              </button>
            </span>
          ),
          { duration: 6000 },
        );
      }
    }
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
                setLocal((prev) => (prev ? { ...prev, is_completed: true } : null));
                toast.dismiss();
              }}
              className="font-semibold text-[var(--ink-primary)] underline underline-offset-2 px-1 py-0.5 text-xs cursor-pointer"
            >
              完成主任务
            </button>
          </span>
        ),
        { duration: 6000 },
      );
    }
  };

  const handleSubtaskDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIndex = children.findIndex((c) => c.id === active.id);
    const newIndex = children.findIndex((c) => c.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;
    const reordered = arrayMove(children, oldIndex, newIndex);
    reorderTasks.mutate(
      reordered.map((c, i) => ({ id: c.id, sort_order: i, parent_task_id: task.id })),
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(task.id) });
        },
      },
    );
  };

  const toggleReminderPopover = () => {
    const rect = reminderBtnRef.current?.getBoundingClientRect();
    if (rect) {
      const popW = 276;
      const popH = 380;
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - popW - 8));
      const spaceBelow = window.innerHeight - rect.bottom;
      if (spaceBelow >= popH + 8) {
        setReminderPos({ top: rect.bottom + 6, left });
      } else if (rect.top >= popH + 8) {
        setReminderPos({ bottom: window.innerHeight - rect.top + 6, left });
      } else {
        setReminderPos({ top: Math.max(8, window.innerHeight - popH - 8), left });
      }
    }
    setOpenPriority(false);
    setOpenTag(false);
    setOpenReminders(!openReminders);
  };

  const localTags = (local.tag_ids || []).map((id) => tagMap.get(id)).filter((t): t is TagType => !!t);
  const hasNote = (taskNotes || []).some((n) => n.task_id === task.id);
  const subtaskProgress = getSubtaskProgress(children);
  const completedChildren = children.filter((c) => c.is_completed && !c.is_abandoned);
  const shouldFoldCompleted = completedChildren.length >= 3 && children.length >= 5;
  const visibleChildren = shouldFoldCompleted && !showCompletedSubtasks
    ? children.filter((c) => !c.is_completed || c.is_abandoned)
    : children;
  const isMyDay = task.my_day_date === todayISO();
  const overdueFlag = isOverdue(local.due_date || task.due_date) && !local.is_completed && !task.is_suspended && !task.is_abandoned;

  return (
    <>
      <div className="h-full min-h-0 flex flex-col overflow-hidden">
        {/* ── 固定顶壳：高频操作栏 + 标题 + 双页签（不随正文滚走） ── */}
        <div
          data-scrolled={scrolled ? 'true' : undefined}
          className={cn(
            'shrink-0 px-7 scroll-header-divider space-y-3.5',
            compactTop ? 'pt-2' : 'pt-5',
          )}
        >
          {/* 全一级直达顶栏：左侧高频动作，右侧置顶/便签/删除 + 分隔线 + 关闭 */}
          <div className="flex items-center gap-1 flex-wrap">
            <button
              type="button"
              onClick={() => toggleMyDay(task, !isMyDay)}
              className={cn(
                'inline-flex items-center gap-1.5 text-[12px] font-medium px-2 py-1 rounded-md transition-colors pressable cursor-pointer',
                isMyDay
                  ? 'text-[var(--signal-warning)] bg-[var(--signal-warning-soft)]'
                  : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
            >
              {isMyDay ? <SunDim size={13} /> : <Sun size={13} />}
              我的一天
            </button>
            <button
              type="button"
              onClick={() => {
                if (pomodoroActive) usePomodoroStore.getState().stopTimer();
                else usePomodoroStore.getState().startTimer(task.id, task.title);
              }}
              className={cn(
                'inline-flex items-center gap-1.5 text-[12px] font-medium px-2 py-1 rounded-md transition-colors pressable cursor-pointer',
                pomodoroActive
                  ? 'text-[var(--accent-ink)] bg-[var(--accent-soft)]'
                  : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
            >
              <Timer size={13} />
              {pomodoroActive ? '停止专注' : '开始专注'}
            </button>

            {task.is_suspended && (
              <button
                type="button"
                onClick={() => updateTask.mutate({ id: task.id, is_suspended: false })}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md text-[var(--ink-secondary)] bg-[var(--surface-recessed)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
                title="点击恢复任务"
              >
                已挂起
              </button>
            )}
            {task.is_abandoned && (
              <button
                type="button"
                onClick={() => updateTask.mutate({ id: task.id, is_abandoned: false })}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md text-[var(--signal-danger)] bg-[var(--signal-danger-soft)] hover:opacity-80 transition-opacity cursor-pointer"
                title="点击恢复任务"
              >
                已放弃
              </button>
            )}

            <div className="flex-1" />

            {/* 右侧全一级图标按钮：置顶 / 固定到桌面 / 删除 | 关闭 */}
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => updateTask.mutate({ id: task.id, is_pinned: !task.is_pinned })}
                title={task.is_pinned ? '取消置顶' : '置顶'}
                aria-label={task.is_pinned ? '取消置顶' : '置顶'}
                className={cn(
                  'w-7 h-7 rounded-md flex items-center justify-center transition-colors pressable cursor-pointer',
                  task.is_pinned
                    ? 'text-[var(--accent-ink)] bg-[var(--accent-soft)]'
                    : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <Pin size={13.5} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={() => toggleTaskNote(task.id, hasNote)}
                title={hasNote ? '取消桌面固定' : '固定到桌面'}
                aria-label={hasNote ? '取消桌面固定' : '固定到桌面'}
                className={cn(
                  'w-7 h-7 rounded-md flex items-center justify-center transition-colors pressable cursor-pointer',
                  hasNote
                    ? 'text-[var(--accent-ink)] bg-[var(--accent-soft)]'
                    : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <StickyNote size={13.5} strokeWidth={1.8} />
              </button>
              <button
                type="button"
                onClick={handleDelete}
                title="删除任务"
                aria-label="删除任务"
                className="w-7 h-7 rounded-md flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors pressable cursor-pointer"
              >
                <Trash2 size={13.5} strokeWidth={1.8} />
              </button>
              {hasExternalClose && (
                <>
                  <span className="w-px h-3.5 mx-1 bg-[var(--line-hairline)]" aria-hidden="true" />
                  <span className="w-7 h-7 shrink-0" aria-hidden="true" />
                </>
              )}
            </div>
          </div>

          {task.parent_task_id && (
            <ParentTaskBreadcrumb parentTaskId={task.parent_task_id} taskId={task.id} />
          )}

          {/* 标题行（融合超期圆环 + 内联轻量 AI 徽标） */}
          <div className="flex items-start gap-3">
            <button
              type="button"
              onClick={toggleComplete}
              aria-label={local.is_completed ? '标记未完成' : '标记完成'}
              className={cn(
                'w-[21px] h-[21px] rounded-full border-[1.75px] flex items-center justify-center flex-shrink-0 mt-[3px] transition-colors pressable cursor-pointer',
                local.is_completed
                  ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
                  : overdueFlag
                    ? 'border-[var(--signal-danger)] bg-[var(--overdue-check-bg)] hover:opacity-85'
                    : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
              )}
            >
              {local.is_completed && (
                <svg width="11" height="11" viewBox="0 0 12 12" fill="none">
                  <path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
            <div className="flex-1 min-w-0 flex items-center gap-2">
              <input
                value={local.title}
                onChange={(e) => update({ title: e.target.value })}
                className={cn(
                  'flex-1 min-w-0 text-[19px] font-semibold tracking-[-0.02em] leading-snug bg-transparent border-b border-transparent focus:border-[var(--line-strong)] outline-none pb-0.5 transition-colors text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]',
                  local.is_completed && 'line-through text-[var(--ink-muted)]',
                )}
                placeholder="任务标题"
              />
              {task.source === 'agent' && (
                <span
                  title="由 Agent 创建"
                  className="inline-flex items-center gap-0.5 px-1.5 py-[1.5px] rounded text-[10px] font-medium shrink-0 bg-[var(--accent-soft)] text-[var(--accent-ink)]"
                >
                  <Sparkles size={10} />
                  AI
                </span>
              )}
            </div>
          </div>

          {/* ── 双页签（固定于顶壳底边，极简底线切换） ── */}
          <div role="tablist" aria-label="任务详情" className="flex items-center gap-5 border-b border-[var(--line-hairline)]">
            <button
              role="tab"
              aria-selected={activeTab === 'content'}
              onClick={() => { setActiveTab('content'); resetScroll(); }}
              className={cn(
                'inline-flex items-center gap-1.5 text-[13px] font-medium pb-2.5 -mb-px border-b-[1.5px] transition-colors cursor-pointer',
                activeTab === 'content'
                  ? 'text-[var(--ink-primary)] border-[var(--ink-primary)]'
                  : 'text-[var(--ink-tertiary)] border-transparent hover:text-[var(--ink-primary)]',
              )}
            >
              <AlignLeft size={13} />
              任务内容
            </button>
            <button
              role="tab"
              aria-selected={activeTab === 'progress'}
              onClick={() => { setActiveTab('progress'); resetScroll(); }}
              className={cn(
                'inline-flex items-center gap-1.5 text-[13px] font-medium pb-2.5 -mb-px border-b-[1.5px] transition-colors cursor-pointer',
                activeTab === 'progress'
                  ? 'text-[var(--ink-primary)] border-[var(--ink-primary)]'
                  : 'text-[var(--ink-tertiary)] border-transparent hover:text-[var(--ink-primary)]',
              )}
            >
              <ListChecks size={13} />
              进展记录
              {(progressOverview?.self_count ?? 0) > 0 && (
                <span className="text-[11px] px-1.5 py-px rounded-md bg-[var(--surface-recessed)] text-[var(--ink-secondary)] font-medium tabular-nums">
                  {progressOverview!.self_count}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* ── 独立滚动正文视口（滚动条贴面板右缘，属性条随正文自然滚出，矮窗下阅读区更宽敞） ── */}
        <div
          ref={scrollRef}
          onScroll={onScroll}
          className="flex-1 min-h-0 overflow-y-auto scroll-page pl-7 pr-[14px] pt-4 pb-8 space-y-5"
        >
          {/* 统一点击即改属性条（日期含超期融合 / 优先级 / 标签 / 重复 / 提醒弹层） */}
          <div className="flex flex-wrap items-center gap-1.5 pb-3.5 border-b border-[var(--line-hairline)]">
            {/* Due Date */}
            <DatePicker
              value={local.due_date}
              onChange={(val) => update({ due_date: val })}
              showTime
              iconOnly="label"
              overdue={overdueFlag}
              hoverClear
            />

            {/* Priority */}
            {local.priority > 0 ? (
              <span
                ref={priorityBtnRef as React.RefObject<HTMLSpanElement>}
                onClick={() => {
                  const rect = priorityBtnRef.current?.getBoundingClientRect();
                  setPriorityPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                  setOpenPriority(true);
                  setOpenTag(false);
                  setOpenReminders(false);
                }}
                className="group/chip inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md font-medium cursor-pointer bg-[var(--surface-recessed)] hover:bg-[var(--surface-active)] transition-colors"
                style={{ color: PRIORITY_CSS_VAR[local.priority] }}
              >
                <Flag size={11} />
                <span>{priorityLabels[local.priority]}</span>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label="清除优先级"
                  onClick={(e) => {
                    e.stopPropagation();
                    update({ priority: 0 });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation();
                      update({ priority: 0 });
                    }
                  }}
                  className="inline-flex items-center justify-center overflow-hidden w-0 opacity-0 group-hover/chip:w-3 group-hover/chip:opacity-65 hover:!opacity-100 transition-all duration-150 cursor-pointer"
                >
                  <X size={11} />
                </span>
              </span>
            ) : (
              <button
                type="button"
                ref={priorityBtnRef as React.RefObject<HTMLButtonElement>}
                onClick={() => {
                  const rect = priorityBtnRef.current?.getBoundingClientRect();
                  setPriorityPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                  setOpenPriority(!openPriority);
                  setOpenTag(false);
                  setOpenReminders(false);
                }}
                className="inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              >
                <Flag size={12} />
                优先级
              </button>
            )}
            {openPriority && (
              <Portal>
                <div className="fixed inset-0 z-[260]" onClick={() => setOpenPriority(false)} />
                <div
                  className="fixed z-[270] popover-surface border border-[var(--line-subtle)] rounded-xl shadow-[var(--popover-shadow)] py-1 min-w-[136px]"
                  style={priorityPos ?? { top: 0, left: 0 }}
                >
                  {priorityOptions.map((opt) => (
                    <button
                      key={opt.level}
                      type="button"
                      onClick={() => {
                        update({ priority: opt.level });
                        setOpenPriority(false);
                      }}
                      className={cn(
                        'w-full text-left px-3 py-1.5 text-[13px] hover:bg-[var(--surface-hover)] flex items-center gap-2 transition-colors cursor-pointer',
                        local.priority === opt.level ? 'text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-secondary)]',
                      )}
                    >
                      <Flag size={12} style={{ color: opt.color }} />
                      <span>{opt.label}</span>
                      {local.priority === opt.level && <Check size={12} className="ml-auto text-[var(--ink-primary)]" />}
                    </button>
                  ))}
                </div>
              </Portal>
            )}

            {/* Tags */}
            {localTags.map((t) => (
              <span
                key={t.id}
                onClick={() => {
                  const rect = tagBtnRef.current?.getBoundingClientRect();
                  setTagPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                  setOpenTag(true);
                  setOpenPriority(false);
                  setOpenReminders(false);
                }}
                className="group/chip inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md bg-[var(--surface-recessed)] hover:bg-[var(--surface-active)] text-[var(--ink-secondary)] cursor-pointer transition-colors"
              >
                <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                <span>{t.name}</span>
                <span
                  role="button"
                  tabIndex={0}
                  aria-label={`移除标签 ${t.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    update({ tag_ids: local.tag_ids.filter((id) => id !== t.id) });
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.stopPropagation();
                      update({ tag_ids: local.tag_ids.filter((id) => id !== t.id) });
                    }
                  }}
                  className="inline-flex items-center justify-center overflow-hidden w-0 opacity-0 group-hover/chip:w-3 group-hover/chip:opacity-65 hover:!opacity-100 transition-all duration-150 cursor-pointer"
                >
                  <X size={11} />
                </span>
              </span>
            ))}
            <button
              type="button"
              ref={tagBtnRef as React.RefObject<HTMLButtonElement>}
              onClick={() => {
                const rect = tagBtnRef.current?.getBoundingClientRect();
                setTagPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                setOpenTag(!openTag);
                setOpenPriority(false);
                setOpenReminders(false);
              }}
              className="inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <Tag size={12} />
              {localTags.length > 0 ? '添加' : '标签'}
            </button>
            {openTag && (
              <Portal>
                <div className="fixed inset-0 z-[260]" onClick={() => setOpenTag(false)} />
                <div
                  className="fixed z-[270] popover-surface border border-[var(--line-subtle)] rounded-xl shadow-[var(--popover-shadow)] py-1 min-w-[164px] max-h-[260px] overflow-y-auto scroll-popover"
                  style={tagPos ?? { top: 0, left: 0 }}
                >
                  {tags?.map((t) => {
                    const active = local.tag_ids.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          update({
                            tag_ids: active
                              ? local.tag_ids.filter((id) => id !== t.id)
                              : [...local.tag_ids, t.id],
                          });
                        }}
                        className={cn(
                          'w-full text-left px-3 py-1.5 text-[13px] hover:bg-[var(--surface-hover)] flex items-center gap-2 transition-colors cursor-pointer',
                          active ? 'text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-secondary)]',
                        )}
                      >
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                        <span className="truncate">{t.name}</span>
                        {active && <Check size={12} className="ml-auto shrink-0 text-[var(--ink-primary)]" />}
                      </button>
                    );
                  })}
                </div>
              </Portal>
            )}

            {/* Recurrence */}
            <RecurrencePicker value={local.recurrence} onChange={(val) => update({ recurrence: val })} iconOnly="label" />

            {/* Reminder Popover Trigger (replaces permanently-expanded inline block!) */}
            {local.due_date && (
              <>
                <button
                  ref={reminderBtnRef}
                  type="button"
                  onClick={toggleReminderPopover}
                  aria-expanded={openReminders}
                  className={cn(
                    'inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md font-medium transition-colors cursor-pointer',
                    openReminders
                      ? 'text-[var(--ink-primary)] bg-[var(--surface-active)]'
                      : reminderCount > 0
                        ? 'text-[var(--ink-primary)] bg-[var(--surface-recessed)] hover:bg-[var(--surface-active)]'
                        : 'text-[var(--ink-tertiary)] font-normal hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                  )}
                >
                  <Bell size={12} className={reminderCount > 0 ? 'text-[var(--accent-ink)]' : ''} />
                  <span className="tabular-nums">{reminderCount > 0 ? `提醒 ${reminderCount}` : '提醒'}</span>
                </button>
                {openReminders && (
                  <Portal>
                    <div className="fixed inset-0 z-[260]" onClick={() => setOpenReminders(false)} aria-hidden="true" />
                    <div
                      className="fixed z-[270] popover-surface border rounded-xl shadow-[var(--popover-shadow)] overflow-hidden"
                      style={reminderPos ?? {}}
                    >
                      <ReminderList taskId={task.id} dueDate={local.due_date} />
                    </div>
                  </Portal>
                )}
              </>
            )}
          </div>

        {/* ── 内容页签(保持挂载以保留编辑/草稿/滚动;hidden 属性隐藏) ── */}
        <div className="space-y-6" hidden={activeTab !== 'content'}>
          {/* ── Description ── */}
          <section>
            <div className="flex items-center gap-1.5 mb-2">
              <label className="section-label">描述</label>
              <span className="flex-1" />
              {!task.is_completed && (
                <button
                  type="button"
                  onClick={() => setShowPolish((s) => !s)}
                  disabled={breakdownGenerating}
                  className={cn(
                    'inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer',
                    showPolish
                      ? 'text-[var(--ink-primary)] bg-[var(--surface-active)]'
                      : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                  )}
                  title={breakdownGenerating ? '该任务正在生成拆解,请先等它完成' : '用默认模型润色或生成描述'}
                >
                  <PenLine size={11} />
                  AI 润色
                  {polishGenerating && <span className="text-[var(--signal-warning)]">·生成中</span>}
                  {polishSession?.status === 'done' && <span className="text-[var(--accent-ink)]">·有结果</span>}
                </button>
              )}
              <button
                type="button"
                onClick={() => editorActionsRef.current?.openFullscreen()}
                className="inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                title="全屏编辑描述"
              >
                <Maximize2 size={11} />
                全屏
              </button>
            </div>
            {showPolishPanel && !task.is_completed && (
              <div className="mb-3">
                <PolishPanel
                  taskId={task.id}
                  currentDescriptionText={local.description}
                  onBeforeGenerate={flushSave}
                  otherBusy={breakdownGenerating}
                  onAdopt={(html) => {
                    setLocal((prev) => (prev ? { ...prev, description: html } : null));
                    mutateRef.current(
                      { id: task.id, description: html },
                      {
                        onSuccess: () => {
                          if (localRef.current) originalRef.current = { ...originalRef.current!, description: html };
                        },
                        onError: () => toast.error('描述保存失败,请重试'),
                      },
                    );
                  }}
                  onClose={closePolish}
                />
              </div>
            )}
            <Suspense
              fallback={
                <div className="h-20 flex items-center justify-center text-[var(--ink-tertiary)] text-[13px]">
                  加载编辑器…
                </div>
              }
            >
              <RichTextEditor
                key={selectedTaskId}
                value={local.description}
                onChange={(html) => setLocal((prev) => (prev ? { ...prev, description: html } : null))}
                onBlur={() => {
                  if (saveTimerRef.current) {
                    clearTimeout(saveTimerRef.current);
                    saveTimerRef.current = null;
                  }
                  if (localRef.current) {
                    doSave(localRef.current);
                  }
                }}
                placeholder="添加描述..."
                actionsRef={editorActionsRef}
              />
            </Suspense>
          </section>

          {/* ── Subtasks（仅顶层任务可添加/管理子任务，守住两级深度约束） ── */}
          {!task.parent_task_id && (
            <section>
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <label className="section-label">子任务</label>
                  {children.length > 0 && (
                    <MiniProgressRing done={subtaskProgress.done} total={subtaskProgress.total} />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowBreakdown((s) => !s)}
                  disabled={polishGenerating}
                  className={cn(
                    'inline-flex items-center gap-1 text-[11px] font-medium px-2 py-0.5 rounded-md transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer',
                    showBreakdown
                      ? 'text-[var(--ink-primary)] bg-[var(--surface-active)]'
                      : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                  )}
                  title={polishGenerating ? '该任务正在润色,请先等它完成' : '使用默认模型生成子任务建议'}
                >
                  <Sparkles size={11} />
                  AI 拆解
                  {breakdownGenerating && <span className="text-[var(--signal-warning)]">·生成中</span>}
                  {breakdownSession?.status === 'done' && <span className="text-[var(--accent-ink)]">·有结果</span>}
                </button>
              </div>
              {showBreakdownPanel && (
                <div className="mb-3">
                  <BreakdownPanel
                    taskId={task.id}
                    existingChildTitles={children.map((c) => c.title)}
                    onBeforeGenerate={flushSave}
                    otherBusy={polishGenerating}
                    onClose={closeBreakdown}
                  />
                </div>
              )}
              {visibleChildren.length > 0 && (
                <DndContext sensors={subtaskSensors} collisionDetection={closestCenter} onDragEnd={handleSubtaskDragEnd}>
                  <SortableContext items={visibleChildren.map((c) => c.id)} strategy={verticalListSortingStrategy}>
                    <div className="flex flex-col mb-1">
                      {visibleChildren.map((child) => (
                        <DetailSubtaskRow
                          key={child.id}
                          child={child}
                          onToggle={() => handleToggleSubtask(child)}
                          onPromoted={() => {
                            queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(task.id) });
                          }}
                          onDelete={() => {
                            const deleted = child;
                            deleteTask.mutate(child.id, {
                              onSuccess: () => {
                                queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(task.id) });
                                toast.success(
                                  () => (
                                    <span>
                                      子任务已删除 &middot;{' '}
                                      <button
                                        onClick={() => {
                                          createTask
                                            .mutateAsync(buildSubtaskRestoreInput(deleted))
                                            .then((rebuilt) => {
                                              const patch = rebuilt?.id ? getSubtaskStatusRestorePatch(deleted, rebuilt.id) : null;
                                              if (patch) updateTask.mutate(patch);
                                              queryClient.invalidateQueries({ queryKey: queryKeys.tasks.detail(task.id) });
                                            });
                                          toast.dismiss();
                                        }}
                                        className="font-semibold text-[var(--ink-primary)] underline underline-offset-2 px-1 py-0.5 text-xs"
                                      >
                                        撤销
                                      </button>
                                    </span>
                                  ),
                                  { duration: 8000 },
                                );
                              },
                            });
                          }}
                        />
                      ))}
                    </div>
                  </SortableContext>
                </DndContext>
              )}
              {shouldFoldCompleted && (
                <button
                  type="button"
                  onClick={() => setShowCompletedSubtasks(!showCompletedSubtasks)}
                  className="inline-flex items-center gap-1 px-2 py-1 -mx-2 mb-1 rounded-md text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer tabular-nums"
                >
                  {showCompletedSubtasks ? <ChevronDown size={11.5} /> : <ChevronRight size={11.5} />}
                  <span>
                    {showCompletedSubtasks
                      ? `收起已完成 (${completedChildren.length})`
                      : `显示已完成 (${completedChildren.length})`}
                  </span>
                </button>
              )}
              <SubtasksAddForm taskId={task.id} parentTaskId={task.parent_task_id || ''} />
            </section>
          )}
        </div>

        {/* ── 进展页签(保持挂载以保留草稿/时间线状态;hidden 属性隐藏) ── */}
        <div hidden={activeTab !== 'progress'}>
          <ProgressTab taskId={task.id} />
        </div>

        {/* ── Time Info ── */}
        <div className="pt-4 border-t border-[var(--line-hairline)] flex items-center">
          <div className="flex items-center gap-2 text-[11px] text-[var(--ink-muted)] flex-wrap tabular-nums">
            <span>创建于</span>
            <span className="text-[var(--ink-tertiary)]">{formatLocalTime(task.created_at)}</span>
            {task.source === 'agent' && (
              <>
                <span className="mx-0.5 text-[var(--line-subtle)]">·</span>
                <span>由 Agent 创建</span>
              </>
            )}
            {task.is_completed && (
              <>
                <span className="mx-1 text-[var(--line-subtle)]">·</span>
                <span>完成于</span>
                {detail.completed_at ? (
                  <span className="text-[var(--ink-tertiary)]">{formatLocalTime(detail.completed_at)}</span>
                ) : (
                  <span className="text-[var(--ink-muted)] italic">完成时间未记录</span>
                )}
              </>
            )}
          </div>
        </div>
        </div>
      </div>

      {/* Delete confirm dialog */}
      {showDeleteConfirm && (
        <Portal>
          <div
            className="fixed inset-0 z-[300] bg-[var(--scrim)] flex items-center justify-center"
            onClick={() => setShowDeleteConfirm(false)}
          >
            <div
              className="popover-surface border border-[var(--line-subtle)] rounded-2xl shadow-[var(--popover-shadow)] p-6 mx-4 max-w-sm w-full"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="text-[15px] text-[var(--ink-primary)] mb-1.5 font-semibold tracking-[-0.01em]">确认删除</p>
              <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed mb-5">
                此任务包含 {children.length} 个子任务，删除后将一并移除，不可恢复。
              </p>
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors"
                >
                  取消
                </button>
                <button
                  onClick={() => {
                    setShowDeleteConfirm(false);
                    doDelete();
                  }}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--action-danger)] text-[var(--action-danger-ink)] hover:opacity-90 transition-opacity font-medium pressable"
                >
                  删除
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
