import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { useQueryClient } from '@tanstack/react-query';
import {
  ArrowUpRight,
  Check,
  CheckCheck,
  ChevronDown,
  FileText,
  Filter,
  FolderKanban,
  GripVertical,
  PauseCircle,
  Pencil,
  Play,
  Plus,
  Redo2,
  Sun,
  Trash2,
  Undo2,
  X,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useTasks } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useUIStore } from '../../stores/uiStore';
import { getRepositories } from '../../domain/repositories/current';
import {
  invalidateDashboardStats,
  invalidateTags,
  invalidateTask,
  invalidateTasks,
} from '../../lib/queryKeys';
import { cn } from '../../lib/cn';
import { todayISO, formatDate, isOverdue } from '../../lib/date';
import { PRIORITY_CSS_VAR } from '../../lib/priority';
import { buildTagMap } from '../../lib/tagTree';
import { errMessage } from '../../lib/errMessage';
import {
  buildBatchReparentReorderItems,
  buildTagDescendantMap,
  canBatchMoveToParent,
  canBatchWrapInNewParent,
  computeOrganizeTagIds,
  getRemainingActiveSubtasksForBatch,
  hasAnySubtasks,
  isActiveOrganizeTask,
  matchesOrganizeFilter,
  type OrganizeScope,
  type OrganizeTagDropMode,
} from '../../lib/organize';
import {
  OrganizeTagContextMenu,
  OrganizeTaskContextMenu,
  type OrganizeTagMenuState,
  type OrganizeTaskMenuState,
} from './OrganizeContextMenus';
import type { ReorderItem, Task, UpdateTaskInput } from '../../types/task';
import type { TagWithCount } from '../../types/tag';

// ─── Droppable ID 协议 ───
const TAG_PREFIX = 'drop:tag:';
const ACTION_PREFIX = 'drop:action:';
const PARENT_PREFIX = 'drop:parent:';
const CHILD_PREFIX = 'drop:child:';
const DROP_LOOSE = 'drop:loose';

const LOOSE_COLLAPSED_LIMIT = 6;

function dropPriority(id: string): number {
  if (id.startsWith(TAG_PREFIX) || id.startsWith(ACTION_PREFIX)) return 0;
  if (id.startsWith(CHILD_PREFIX)) return 1;
  if (id === DROP_LOOSE) return 2;
  if (id.startsWith(PARENT_PREFIX)) return 3;
  return 4;
}

const organizeCollisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  if (hits.length <= 1) return hits;
  return [...hits].sort((a, b) => dropPriority(String(a.id)) - dropPriority(String(b.id)));
};

// ─── 撤销 / 重做动作条目（单条与批量操作统一为一步原子撤销） ───
type UndoEntry =
  | {
      kind: 'reorder';
      label: string;
      undoItems: ReorderItem[];
      redoItems: ReorderItem[];
    }
  | {
      kind: 'batch_update';
      label: string;
      before: UpdateTaskInput[];
      after: UpdateTaskInput[];
    }
  | {
      kind: 'wrap_new_parent';
      label: string;
      createdParentId: string;
      parentTitle: string;
      parentTagIds: string[];
      parentPriority: number;
      movedTaskIds: string[];
      remainingOldItems: ReorderItem[];
      undoMoveItems: ReorderItem[];
    };

export interface OrganizeWorkspaceProps {
  /** 进入整理模式时的来源页面名称 */
  contextLabel?: string;
  /** 从标签页进入时默认聚焦的标签 ID */
  initialTagFilter?: string | null;
  onExit: () => void;
}

interface ChildInsertIndicator {
  parentId: string;
  childId: string;
  position: 'before' | 'after';
}

function PriorityDot({ priority }: { priority: number }) {
  if (!priority) return null;
  const labels = ['', '低', '中', '高', '紧急'];
  return (
    <span
      title={`优先级：${labels[priority] ?? ''}`}
      className="w-[6px] h-[6px] rounded-full shrink-0"
      style={{ backgroundColor: PRIORITY_CSS_VAR[priority] }}
    />
  );
}

function TaskTagChips({
  tagIds,
  tagMap,
  onRemove,
  showUntaggedText = false,
}: {
  tagIds: string[];
  tagMap: Map<string, TagWithCount>;
  onRemove: (tagId: string) => void;
  showUntaggedText?: boolean;
}) {
  if (tagIds.length === 0) {
    return showUntaggedText ? (
      <span className="text-[11px] text-[var(--ink-muted)]">无标签</span>
    ) : null;
  }
  return (
    <>
      {tagIds.map((tid) => {
        const tag = tagMap.get(tid);
        if (!tag) return null;
        return (
          <span
            key={tid}
            className="inline-flex items-center gap-1 px-1.5 py-[1px] rounded text-[11px] bg-[var(--chip-surface)] text-[var(--ink-secondary)] max-w-[120px]"
          >
            <span
              className="w-[6px] h-[6px] rounded-full shrink-0"
              style={{ backgroundColor: tag.color }}
            />
            <span className="truncate">{tag.name}</span>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                onRemove(tid);
              }}
              aria-label={`移除标签 ${tag.name}`}
              title={`移除 #${tag.name}`}
              className="text-[var(--ink-muted)] hover:text-[var(--signal-danger)] transition-colors cursor-pointer leading-none ml-0.5"
            >
              <X size={10} strokeWidth={2.2} />
            </button>
          </span>
        );
      })}
    </>
  );
}

function InlineTitleInput({
  initialValue,
  ariaLabel,
  className,
  onCommit,
  onCancel,
}: {
  initialValue: string;
  ariaLabel: string;
  className: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);
  const settledRef = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const finishCommit = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCommit(draft);
  };

  const finishCancel = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCancel();
  };

  return (
    <input
      ref={inputRef}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onBlur={finishCommit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          finishCommit();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finishCancel();
        }
      }}
      aria-label={ariaLabel}
      className={className}
    />
  );
}

// ─── 左侧标签拖放桶 ───
function TagDropBucket({
  tag,
  depth,
  count,
  active,
  tagDropMode,
  shiftHeld,
  isEditing,
  onClick,
  onContextMenu,
  onCommitRename,
  onCancelRename,
}: {
  tag: TagWithCount;
  depth: number;
  count: number;
  active: boolean;
  tagDropMode: OrganizeTagDropMode;
  shiftHeld: boolean;
  isEditing: boolean;
  onClick: () => void;
  onContextMenu: (e: React.MouseEvent) => void;
  onCommitRename: (nextName: string) => void;
  onCancelRename: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: `${TAG_PREFIX}${tag.id}`,
    disabled: isEditing,
  });
  const effectiveMode = shiftHeld ? (tagDropMode === 'replace' ? 'add' : 'replace') : tagDropMode;

  if (isEditing) {
    return (
      <div
        className={cn(
          'w-full flex items-center gap-2 py-1 rounded-lg',
          depth > 0 ? 'pl-6 pr-2' : 'px-2.5',
        )}
      >
        <span
          className="w-[7px] h-[7px] rounded-full shrink-0"
          style={{ backgroundColor: tag.color }}
        />
        <InlineTitleInput
          initialValue={tag.name}
          ariaLabel="重命名标签"
          onCommit={onCommitRename}
          onCancel={onCancelRename}
          className="flex-1 min-w-0 text-[12.5px] px-1.5 py-0.5 rounded-md border border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] outline-none"
        />
      </div>
    );
  }

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e);
      }}
      data-testid={`organize-tag-bucket-${tag.id}`}
      className={cn(
        'w-full flex items-center gap-2 py-1.5 rounded-lg text-[12.5px] transition-all cursor-pointer border text-left',
        depth > 0 ? 'pl-6 pr-2.5' : 'px-2.5',
        isOver
          ? 'border-dashed border-[var(--action-primary)] bg-[var(--accent-soft)] text-[var(--ink-primary)] font-medium'
          : active
            ? 'sidebar-selected border-transparent font-medium'
            : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
      )}
    >
      <span
        className="w-[7px] h-[7px] rounded-full shrink-0"
        style={{ backgroundColor: tag.color }}
      />
      <span className="flex-1 truncate">{tag.name}</span>
      {isOver ? (
        <span className="text-[10.5px] text-[var(--accent-ink)] shrink-0">
          {effectiveMode === 'replace' ? '替换' : '追加'}
        </span>
      ) : (
        <span className="text-[11px] tabular-nums opacity-70 shrink-0">{count}</span>
      )}
    </button>
  );
}

// ─── 左侧新建标签行内输入（支持直接新建、新建子标签、或拖入任务一步归类） ───
function InlineTagCreateRow({
  depth,
  dotColor,
  placeholder,
  pendingCount = 0,
  onCommit,
  onCancel,
}: {
  depth: number;
  dotColor?: string;
  placeholder: string;
  pendingCount?: number;
  onCommit: (name: string) => Promise<void> | void;
  onCancel: () => void;
}) {
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const cancelledRef = useRef(false);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const submit = async () => {
    const trimmed = name.trim();
    if (!trimmed || submitting) {
      if (!trimmed) onCancel();
      return;
    }
    setSubmitting(true);
    try {
      await onCommit(trimmed);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      data-testid="organize-inline-tag-create"
      className={cn(
        'rounded-lg border border-[var(--line-strong)] bg-[var(--surface-elevated)] py-1.5 space-y-1',
        depth > 0 ? 'ml-4 px-2' : 'px-2',
      )}
    >
      <div className="flex items-center gap-1.5">
        <span
          className="w-[7px] h-[7px] rounded-full shrink-0"
          style={{ backgroundColor: dotColor ?? 'var(--action-primary)' }}
        />
        <input
          ref={inputRef}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => {
            if (cancelledRef.current) return;
            if (!name.trim()) onCancel();
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              void submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              cancelledRef.current = true;
              onCancel();
            }
          }}
          placeholder={placeholder}
          aria-label={depth > 0 ? '新建子标签名称' : '新建标签名称'}
          disabled={submitting}
          className="flex-1 min-w-0 text-[12.5px] bg-transparent text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
        />
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void submit()}
          disabled={!name.trim() || submitting}
          aria-label="确认创建标签"
          className="p-0.5 rounded text-[var(--accent-ink)] hover:bg-[var(--accent-soft)] disabled:opacity-35 transition-colors cursor-pointer shrink-0"
        >
          <Check size={13} strokeWidth={2.2} />
        </button>
        <button
          type="button"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            cancelledRef.current = true;
            onCancel();
          }}
          aria-label="取消创建标签"
          className="p-0.5 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer shrink-0"
        >
          <X size={12.5} />
        </button>
      </div>
      {pendingCount > 0 && (
        <div className="text-[10.5px] text-[var(--accent-ink)] pl-3.5">
          回车创建并归类 {pendingCount} 项任务
        </div>
      )}
    </div>
  );
}

// ─── 左侧“+ 新建标签”统一入口（点击直接新建，拖拽任务经过时高亮为一步建标并归类落点） ───
function NewTagDropSlot({
  isDraggingAny,
  onClick,
}: {
  isDraggingAny: boolean;
  onClick: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${ACTION_PREFIX}new-tag` });

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onClick}
      data-testid="organize-new-tag-bucket"
      title="点击新建标签，或将任务拖入此处一步新建并归类"
      className={cn(
        'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12.5px] transition-all cursor-pointer border text-left',
        isOver
          ? 'border-dashed border-[var(--action-primary)] bg-[var(--accent-soft)] text-[var(--ink-primary)] font-medium ring-1 ring-[var(--accent-ring)]'
          : isDraggingAny
            ? 'border-dashed border-[var(--line-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]'
            : 'border-transparent text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
      )}
    >
      <Plus size={13} className={isOver ? 'text-[var(--accent-ink)] shrink-0' : 'shrink-0'} />
      <span className="flex-1 truncate">{isOver ? '松手新建并归类' : '新建标签'}</span>
    </button>
  );
}

// ─── 卡片左侧抓手 / 悬停一键完成勾选圈（平时极简抓手，悬停轻柔过渡为圆圈） ───
function QuickCompleteHandle({
  title,
  onComplete,
}: {
  title: string;
  onComplete: () => void;
}) {
  return (
    <div className="relative w-3.5 h-3.5 shrink-0 flex items-center justify-center">
      <GripVertical
        size={12}
        className="text-[var(--ink-muted)] transition-opacity duration-150 group-hover:opacity-0 group-focus-within:opacity-0"
      />
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onComplete();
        }}
        title="一键完成"
        aria-label={`标记完成 ${title}`}
        className="opacity-0 scale-90 group-hover:opacity-100 group-hover:scale-100 focus:opacity-100 focus:scale-100 absolute inset-0 m-auto w-[14px] h-[14px] rounded-full border-[1.5px] border-[var(--line-strong)] hover:border-[var(--signal-success)] hover:bg-[var(--signal-success-soft)] hover:text-[var(--signal-success)] transition-all cursor-pointer flex items-center justify-center"
      />
    </div>
  );
}

// ─── 左侧快捷动作桶（四项统一单行等高） ───
function ActionDropBucket({
  id,
  icon,
  label,
  count,
  disabled,
}: {
  id: string;
  icon: React.ReactNode;
  label: string;
  count?: number;
  disabled?: boolean;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `${ACTION_PREFIX}${id}`, disabled });
  return (
    <div
      ref={setNodeRef}
      data-testid={`organize-action-bucket-${id}`}
      className={cn(
        'h-[34px] flex items-center gap-2 px-2.5 rounded-lg border text-[12.5px] transition-all select-none',
        id === 'promote' || id === 'new-parent' ? 'border-dashed' : 'border-solid',
        disabled
          ? 'opacity-40 border-[var(--line-hairline)] bg-[var(--surface-elevated)]/40 text-[var(--ink-muted)]'
          : isOver
            ? 'border-[var(--action-primary)] bg-[var(--accent-soft)] text-[var(--ink-primary)] ring-1 ring-[var(--accent-ring)]'
            : 'border-[var(--line-hairline)] bg-[var(--surface-elevated)] text-[var(--ink-primary)]',
      )}
    >
      <span className="shrink-0">{icon}</span>
      <span className="font-medium flex-1 truncate">{label}</span>
      {count !== undefined && (
        <span className="text-[11px] tabular-nums text-[var(--ink-tertiary)] shrink-0">{count}</span>
      )}
    </div>
  );
}

// ─── 零散独立任务等宽微卡片（挂起去删除线，统一两行对齐；单击选中，悬停左侧一键完成） ───
function DraggableLooseCard({
  task,
  tagMap,
  today,
  selected,
  inActiveDragBatch,
  isEditingTitle,
  onSelectClick,
  onQuickComplete,
  onStartEditTitle,
  onCommitEditTitle,
  onCancelEditTitle,
  onRemoveTag,
  onOpenDetail,
  onContextMenu,
}: {
  task: Task;
  tagMap: Map<string, TagWithCount>;
  today: string;
  selected: boolean;
  inActiveDragBatch: boolean;
  isEditingTitle: boolean;
  onSelectClick: (taskId: string, additive: boolean) => void;
  onQuickComplete: (taskId: string) => void;
  onStartEditTitle: () => void;
  onCommitEditTitle: (nextTitle: string) => void;
  onCancelEditTitle: () => void;
  onRemoveTag: (task: Task, tagId: string) => void;
  onOpenDetail: (taskId: string) => void;
  onContextMenu: (e: React.MouseEvent, task: Task) => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: task.id,
    disabled: isEditingTitle,
  });
  const isMyDay = task.my_day_date === today;
  const overdue = !task.is_suspended && isOverdue(task.due_date);
  const dragging = isDragging || inActiveDragBatch;

  return (
    <div
      ref={setNodeRef}
      {...attributes}
      {...listeners}
      onClick={(e) => {
        if (isEditingTitle) return;
        e.stopPropagation();
        onSelectClick(task.id, e.ctrlKey || e.metaKey);
      }}
      onContextMenu={(e) => {
        if (isEditingTitle) return;
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e, task);
      }}
      data-testid={`organize-task-${task.id}`}
      data-organize-selectable="true"
      data-task-id={task.id}
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'group rounded-lg border px-2.5 py-2 transition-colors flex flex-col gap-1.5 min-w-0 select-none',
        !isEditingTitle && 'cursor-grab active:cursor-grabbing',
        dragging
          ? 'opacity-30 border-[var(--line-strong)] bg-[var(--task-card-bg)]'
          : selected
            ? 'border-[var(--action-primary)] ring-1 ring-[var(--action-primary)] bg-[var(--accent-soft)]/35 shadow-[var(--card-shadow)]'
            : 'border-[var(--line-hairline)] bg-[var(--task-card-bg)] hover:border-[var(--line-strong)] shadow-[var(--card-shadow)]',
        task.is_suspended && !dragging && 'opacity-65',
      )}
    >
      <div className="flex items-center gap-1.5 min-w-0">
        {isEditingTitle ? (
          <GripVertical size={12} className="text-[var(--ink-muted)] shrink-0" />
        ) : (
          <QuickCompleteHandle title={task.title} onComplete={() => onQuickComplete(task.id)} />
        )}
        {task.is_suspended ? (
          <PauseCircle size={12.5} className="text-[var(--ink-tertiary)] shrink-0" aria-label="已挂起" />
        ) : (
          <PriorityDot priority={task.priority} />
        )}
        {isEditingTitle ? (
          <InlineTitleInput
            initialValue={task.title}
            ariaLabel="编辑任务标题"
            onCommit={onCommitEditTitle}
            onCancel={onCancelEditTitle}
            className="flex-1 min-w-0 text-[12.5px] font-medium px-1.5 py-0.5 rounded bg-[var(--surface-elevated)] border border-[var(--line-strong)] text-[var(--ink-primary)] outline-none"
          />
        ) : (
          <span
            onDoubleClick={(e) => {
              e.stopPropagation();
              onStartEditTitle();
            }}
            title="双击重命名，右键更多操作"
            className="text-[12.5px] font-medium text-[var(--ink-primary)] truncate flex-1"
          >
            {task.title}
          </span>
        )}
        {!isEditingTitle && isMyDay && (
          <Sun size={11.5} className="text-[var(--signal-warning)] shrink-0" aria-label="我的一天" />
        )}
        {!isEditingTitle && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(task.id);
            }}
            title="查看详情"
            aria-label={`查看任务详情 ${task.title}`}
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-all cursor-pointer shrink-0"
          >
            <FileText size={11.5} />
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 pl-4 min-h-[18px] flex-wrap">
        {task.due_date && (
          <span
            className={cn(
              'text-[11px] tabular-nums shrink-0',
              overdue ? 'text-[var(--signal-danger)]' : 'text-[var(--ink-tertiary)]',
            )}
          >
            {formatDate(task.due_date)}
          </span>
        )}
        {task.is_suspended && (
          <span className="text-[11px] text-[var(--ink-tertiary)] shrink-0">已挂起</span>
        )}
        <TaskTagChips
          tagIds={task.tag_ids}
          tagMap={tagMap}
          onRemove={(tid) => onRemoveTag(task, tid)}
          showUntaggedText={!task.due_date && !task.is_suspended}
        />
      </div>
    </div>
  );
}

// ─── 父任务卡片内的子任务行（轻量紧凑 + 精确插队落点；单击选中，悬停左侧一键完成） ───
function OrganizeChildRow({
  child,
  parentId,
  tagMap,
  today,
  selected,
  inActiveDragBatch,
  dropDisabled,
  insertPosition,
  isEditingTitle,
  onSelectClick,
  onQuickComplete,
  onStartEditTitle,
  onCommitEditTitle,
  onCancelEditTitle,
  onRemoveTag,
  onOpenDetail,
  onContextMenu,
}: {
  child: Task;
  parentId: string;
  tagMap: Map<string, TagWithCount>;
  today: string;
  selected: boolean;
  inActiveDragBatch: boolean;
  dropDisabled: boolean;
  insertPosition: 'before' | 'after' | null;
  isEditingTitle: boolean;
  onSelectClick: (taskId: string, additive: boolean) => void;
  onQuickComplete: (taskId: string) => void;
  onStartEditTitle: () => void;
  onCommitEditTitle: (nextTitle: string) => void;
  onCancelEditTitle: () => void;
  onRemoveTag: (task: Task, tagId: string) => void;
  onOpenDetail: (taskId: string) => void;
  onContextMenu: (e: React.MouseEvent, task: Task) => void;
}) {
  const { attributes, listeners, setNodeRef: setDragRef, isDragging } = useDraggable({
    id: child.id,
    disabled: isEditingTitle,
  });
  const { setNodeRef: setDropRef } = useDroppable({
    id: `${CHILD_PREFIX}${parentId}:${child.id}`,
    disabled: dropDisabled,
  });

  const setRefs = useCallback(
    (node: HTMLDivElement | null) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );

  const isMyDay = child.my_day_date === today;
  const overdue = !child.is_suspended && isOverdue(child.due_date);
  const dragging = isDragging || inActiveDragBatch;

  return (
    <div
      ref={setRefs}
      {...attributes}
      {...listeners}
      onClick={(e) => {
        if (isEditingTitle) return;
        e.stopPropagation();
        onSelectClick(child.id, e.ctrlKey || e.metaKey);
      }}
      onContextMenu={(e) => {
        if (isEditingTitle) return;
        e.preventDefault();
        e.stopPropagation();
        onContextMenu(e, child);
      }}
      data-testid={`organize-task-${child.id}`}
      data-organize-selectable="true"
      data-task-id={child.id}
      data-selected={selected ? 'true' : undefined}
      className={cn(
        'relative group flex flex-col gap-1 px-2 py-1.5 rounded-lg border transition-colors select-none',
        !isEditingTitle && 'cursor-grab active:cursor-grabbing',
        dragging
          ? 'opacity-30 border-[var(--line-strong)] bg-[var(--surface-recessed)]'
          : selected
            ? 'border-[var(--action-primary)] ring-1 ring-[var(--action-primary)] bg-[var(--accent-soft)]/35'
            : 'border-transparent bg-[var(--surface-recessed)]/55 hover:bg-[var(--surface-hover)] hover:border-[var(--line-hairline)]',
        child.is_suspended && !dragging && 'opacity-65',
      )}
    >
      {insertPosition === 'before' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-[2px] left-2 right-2 h-[2px] rounded-full bg-[var(--action-primary)]"
        />
      )}
      {insertPosition === 'after' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-[2px] left-2 right-2 h-[2px] rounded-full bg-[var(--action-primary)]"
        />
      )}

      <div className="flex items-center gap-1.5 min-w-0">
        {isEditingTitle ? (
          <GripVertical size={11.5} className="text-[var(--ink-muted)] shrink-0" />
        ) : (
          <QuickCompleteHandle title={child.title} onComplete={() => onQuickComplete(child.id)} />
        )}
        {child.is_suspended ? (
          <PauseCircle size={12} className="text-[var(--ink-tertiary)] shrink-0" aria-label="已挂起" />
        ) : (
          <PriorityDot priority={child.priority} />
        )}
        {isEditingTitle ? (
          <InlineTitleInput
            initialValue={child.title}
            ariaLabel="编辑子任务标题"
            onCommit={onCommitEditTitle}
            onCancel={onCancelEditTitle}
            className="flex-1 min-w-0 text-[12.5px] px-1.5 py-0.5 rounded bg-[var(--surface-elevated)] border border-[var(--line-strong)] text-[var(--ink-primary)] outline-none"
          />
        ) : (
          <span
            onDoubleClick={(e) => {
              e.stopPropagation();
              onStartEditTitle();
            }}
            title="双击重命名，右键更多操作"
            className="text-[12.5px] text-[var(--ink-subtask)] flex-1 truncate"
          >
            {child.title}
          </span>
        )}
        {!isEditingTitle && isMyDay && (
          <Sun size={11} className="text-[var(--signal-warning)] shrink-0" aria-label="我的一天" />
        )}
        {!isEditingTitle && child.due_date && (
          <span
            className={cn(
              'text-[11px] tabular-nums shrink-0',
              overdue ? 'text-[var(--signal-danger)]' : 'text-[var(--ink-tertiary)]',
            )}
          >
            {formatDate(child.due_date)}
          </span>
        )}
        {!isEditingTitle && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenDetail(child.id);
            }}
            title="查看子任务详情"
            aria-label={`查看子任务详情 ${child.title}`}
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-0.5 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-all cursor-pointer shrink-0"
          >
            <FileText size={11.5} />
          </button>
        )}
      </div>

      {(child.tag_ids.length > 0 || child.is_suspended) && (
        <div className="flex flex-wrap items-center gap-1 pl-4">
          {child.is_suspended && (
            <span className="text-[10.5px] text-[var(--ink-tertiary)]">已挂起</span>
          )}
          <TaskTagChips
            tagIds={child.tag_ids}
            tagMap={tagMap}
            onRemove={(tid) => onRemoveTag(child, tid)}
          />
        </div>
      )}
    </div>
  );
}

// ─── 父任务容器卡片（无冗余底部脚栏，静态极简、悬停/落点克制反馈） ───
function OrganizeParentCard({
  parent,
  childrenList,
  totalChildCount,
  tagMap,
  today,
  selectedIds,
  activeDragIdsSet,
  collapsed,
  isDropInvalid,
  isChildOverThisParent,
  insertIndicator,
  editingTaskId,
  onSelectClick,
  onQuickComplete,
  onToggleCollapse,
  onStartEditTitle,
  onCommitEditTitle,
  onCancelEditTitle,
  onRemoveTag,
  onOpenDetail,
  onContextMenu,
}: {
  parent: Task;
  childrenList: Task[];
  totalChildCount: number;
  tagMap: Map<string, TagWithCount>;
  today: string;
  selectedIds: Set<string>;
  activeDragIdsSet: Set<string>;
  collapsed: boolean;
  isDropInvalid: boolean;
  isChildOverThisParent: boolean;
  insertIndicator: ChildInsertIndicator | null;
  editingTaskId: string | null;
  onSelectClick: (taskId: string, additive: boolean) => void;
  onQuickComplete: (taskId: string) => void;
  onToggleCollapse: () => void;
  onStartEditTitle: (taskId: string) => void;
  onCommitEditTitle: (taskId: string, nextTitle: string) => void;
  onCancelEditTitle: () => void;
  onRemoveTag: (task: Task, tagId: string) => void;
  onOpenDetail: (taskId: string) => void;
  onContextMenu: (e: React.MouseEvent, task: Task) => void;
}) {
  const isEditingParent = editingTaskId === parent.id;
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: `${PARENT_PREFIX}${parent.id}`,
    disabled: isDropInvalid,
  });
  const {
    attributes,
    listeners,
    setNodeRef: setHeaderDragRef,
    isDragging,
  } = useDraggable({
    id: parent.id,
    disabled: isEditingParent,
  });

  const highlighted = !isDropInvalid && (isOver || isChildOverThisParent);
  const parentSelected = selectedIds.has(parent.id);
  const parentDragging = isDragging || activeDragIdsSet.has(parent.id);
  const isMyDay = parent.my_day_date === today;
  const overdue = !parent.is_suspended && isOverdue(parent.due_date);
  const hasMetaRow = isMyDay || Boolean(parent.due_date) || parent.is_suspended || parent.tag_ids.length > 0;

  return (
    <div
      ref={setDropRef}
      data-testid={`organize-parent-card-${parent.id}`}
      className={cn(
        'rounded-xl border bg-[var(--task-card-bg)] flex flex-col transition-all shadow-[var(--card-shadow)]',
        isDropInvalid
          ? 'opacity-40 border-[var(--line-hairline)]'
          : highlighted
            ? 'border-dashed border-[var(--action-primary)] ring-1 ring-[var(--accent-ring)] bg-[var(--accent-soft)]/25'
            : parentSelected
              ? 'border-[var(--action-primary)] ring-1 ring-[var(--action-primary)]'
              : 'border-[var(--line-hairline)]',
        parentDragging && 'opacity-35',
      )}
    >
      {/* 父任务头部（单击选中，可整体拖往左侧标签桶 / 快捷归类） */}
      <div
        ref={setHeaderDragRef}
        {...attributes}
        {...listeners}
        onClick={(e) => {
          if (isEditingParent) return;
          e.stopPropagation();
          onSelectClick(parent.id, e.ctrlKey || e.metaKey);
        }}
        onContextMenu={(e) => {
          if (isEditingParent) return;
          e.preventDefault();
          e.stopPropagation();
          onContextMenu(e, parent);
        }}
        data-testid={`organize-task-${parent.id}`}
        data-organize-selectable="true"
        data-task-id={parent.id}
        data-selected={parentSelected ? 'true' : undefined}
        className={cn(
          'group px-3 py-2.5 flex flex-col gap-1.5 transition-colors',
          collapsed ? 'rounded-xl' : 'rounded-t-xl border-b border-[var(--line-subtask)]',
          !isEditingParent && 'cursor-grab active:cursor-grabbing hover:bg-[var(--surface-hover)]',
          parentSelected && 'bg-[var(--accent-soft)]/30',
          parent.is_suspended && 'opacity-65',
        )}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onToggleCollapse();
            }}
            title={collapsed ? '展开子任务' : '收起子任务'}
            aria-label={collapsed ? `展开 ${parent.title}` : `收起 ${parent.title}`}
            className="p-0.5 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] cursor-pointer shrink-0"
          >
            <ChevronDown
              size={13.5}
              className={cn('transition-transform duration-150', collapsed && '-rotate-90')}
            />
          </button>

          <div className="flex-1 min-w-0 flex items-center gap-1.5">
            {parent.is_suspended ? (
              <PauseCircle size={12.5} className="text-[var(--ink-tertiary)] shrink-0" aria-label="已挂起" />
            ) : (
              <PriorityDot priority={parent.priority} />
            )}
            {isEditingParent ? (
              <InlineTitleInput
                initialValue={parent.title}
                ariaLabel="编辑父任务标题"
                onCommit={(nextTitle) => onCommitEditTitle(parent.id, nextTitle)}
                onCancel={onCancelEditTitle}
                className="flex-1 min-w-0 text-[13px] font-semibold px-1.5 py-0.5 rounded bg-[var(--surface-elevated)] border border-[var(--line-strong)] text-[var(--ink-primary)] outline-none"
              />
            ) : (
              <span
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  onStartEditTitle(parent.id);
                }}
                title="双击重命名父任务，右键更多操作"
                className="text-[13px] font-semibold text-[var(--ink-primary)] leading-snug truncate"
              >
                {parent.title}
              </span>
            )}
          </div>

          {!isEditingParent && (
            <div className="flex items-center gap-0.5 shrink-0">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onStartEditTitle(parent.id);
                }}
                title="重命名父任务"
                aria-label={`重命名 ${parent.title}`}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-all cursor-pointer"
              >
                <Pencil size={11.5} />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetail(parent.id);
                }}
                title="查看详情"
                aria-label={`查看任务详情 ${parent.title}`}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-all cursor-pointer"
              >
                <FileText size={11.5} />
              </button>
              <span className="ml-0.5 text-[11px] text-[var(--ink-tertiary)] tabular-nums px-1">
                {totalChildCount}
              </span>
            </div>
          )}
        </div>

        {hasMetaRow && (
          <div className="flex flex-wrap items-center gap-1.5 pl-6">
            {isMyDay && (
              <Sun size={11} className="text-[var(--signal-warning)] shrink-0" aria-label="我的一天" />
            )}
            {parent.due_date && (
              <span
                className={cn(
                  'text-[11px] tabular-nums',
                  overdue ? 'text-[var(--signal-danger)]' : 'text-[var(--ink-tertiary)]',
                )}
              >
                {formatDate(parent.due_date)}
              </span>
            )}
            {parent.is_suspended && (
              <span className="text-[10.5px] text-[var(--ink-tertiary)]">已挂起</span>
            )}
            <TaskTagChips
              tagIds={parent.tag_ids}
              tagMap={tagMap}
              onRemove={(tid) => onRemoveTag(parent, tid)}
            />
          </div>
        )}
      </div>

      {/* 子任务区 */}
      {!collapsed && (
        <div className="p-2 space-y-1">
          {childrenList.map((child) => (
            <OrganizeChildRow
              key={child.id}
              child={child}
              parentId={parent.id}
              tagMap={tagMap}
              today={today}
              selected={selectedIds.has(child.id)}
              inActiveDragBatch={activeDragIdsSet.has(child.id)}
              dropDisabled={isDropInvalid}
              insertPosition={
                insertIndicator &&
                insertIndicator.parentId === parent.id &&
                insertIndicator.childId === child.id
                  ? insertIndicator.position
                  : null
              }
              isEditingTitle={editingTaskId === child.id}
              onSelectClick={onSelectClick}
              onQuickComplete={onQuickComplete}
              onStartEditTitle={() => onStartEditTitle(child.id)}
              onCommitEditTitle={(nextTitle) => onCommitEditTitle(child.id, nextTitle)}
              onCancelEditTitle={onCancelEditTitle}
              onRemoveTag={onRemoveTag}
              onOpenDetail={onOpenDetail}
              onContextMenu={onContextMenu}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ─── 零散独立任务接收区（等宽网格 + 默认最多 6 项折叠） ───
function LooseTasksSection({
  tasks,
  totalCount,
  hiddenCount,
  expanded,
  showExpandToggle,
  tagMap,
  today,
  selectedIds,
  activeDragIdsSet,
  dropDisabled,
  editingTaskId,
  onSelectClick,
  onQuickComplete,
  onToggleExpand,
  onStartEditTitle,
  onCommitEditTitle,
  onCancelEditTitle,
  onRemoveTag,
  onOpenDetail,
  onContextMenu,
}: {
  tasks: Task[];
  totalCount: number;
  hiddenCount: number;
  expanded: boolean;
  showExpandToggle: boolean;
  tagMap: Map<string, TagWithCount>;
  today: string;
  selectedIds: Set<string>;
  activeDragIdsSet: Set<string>;
  dropDisabled: boolean;
  editingTaskId: string | null;
  onSelectClick: (taskId: string, additive: boolean) => void;
  onQuickComplete: (taskId: string) => void;
  onToggleExpand: () => void;
  onStartEditTitle: (taskId: string) => void;
  onCommitEditTitle: (taskId: string, nextTitle: string) => void;
  onCancelEditTitle: () => void;
  onRemoveTag: (task: Task, tagId: string) => void;
  onOpenDetail: (taskId: string) => void;
  onContextMenu: (e: React.MouseEvent, task: Task) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: DROP_LOOSE, disabled: dropDisabled });

  return (
    <section
      ref={setNodeRef}
      data-testid="organize-loose-zone"
      className={cn(
        'rounded-xl border p-3 transition-all',
        isOver && !dropDisabled
          ? 'border-dashed border-[var(--action-primary)] bg-[var(--accent-soft)]/30 ring-1 ring-[var(--accent-ring)]'
          : 'border-[var(--line-hairline)] bg-[var(--surface-elevated)]/65',
      )}
    >
      <div className="flex items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <h2 className="text-[12.5px] font-semibold text-[var(--ink-primary)]">零散独立任务</h2>
          <span className="text-[11px] px-1.5 py-[1px] rounded-full bg-[var(--surface-recessed)] text-[var(--ink-tertiary)] tabular-nums">
            {totalCount}
          </span>
          {isOver && !dropDisabled && (
            <span className="text-[11.5px] text-[var(--accent-ink)] font-medium">
              松手转为独立任务
            </span>
          )}
        </div>

        {showExpandToggle && (
          <button
            type="button"
            onClick={onToggleExpand}
            className="text-[12px] text-[var(--accent-ink)] hover:underline cursor-pointer"
          >
            {expanded ? '收起零散任务' : `展开其余 ${hiddenCount} 项`}
          </button>
        )}
      </div>

      {tasks.length === 0 ? (
        <div className="text-[12px] text-[var(--ink-muted)] py-1">
          当前筛选下没有零散独立任务
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
          {tasks.map((task) => (
            <DraggableLooseCard
              key={task.id}
              task={task}
              tagMap={tagMap}
              today={today}
              selected={selectedIds.has(task.id)}
              inActiveDragBatch={activeDragIdsSet.has(task.id)}
              isEditingTitle={editingTaskId === task.id}
              onSelectClick={onSelectClick}
              onQuickComplete={onQuickComplete}
              onStartEditTitle={() => onStartEditTitle(task.id)}
              onCommitEditTitle={(nextTitle) => onCommitEditTitle(task.id, nextTitle)}
              onCancelEditTitle={onCancelEditTitle}
              onRemoveTag={onRemoveTag}
              onOpenDetail={onOpenDetail}
              onContextMenu={onContextMenu}
            />
          ))}
        </div>
      )}
    </section>
  );
}

// ─── 主组件：可视化整理工作台 ───
export function OrganizeWorkspace({
  contextLabel,
  initialTagFilter = null,
  onExit,
}: OrganizeWorkspaceProps) {
  const queryClient = useQueryClient();
  const { data: rawTasks = [] } = useTasks({ include_children: true });
  const { data: tags = [] } = useTags();
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);

  const [scope, setScope] = useState<OrganizeScope>('all');
  const [tagFilter, setTagFilter] = useState<string | null>(initialTagFilter);
  const [query, setQuery] = useState('');
  const [tagDropMode, setTagDropMode] = useState<OrganizeTagDropMode>('replace');
  const [shiftHeld, setShiftHeld] = useState(false);
  const [collapsedParents, setCollapsedParents] = useState<Set<string>>(() => new Set());
  const [looseExpanded, setLooseExpanded] = useState(false);
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [editingTagId, setEditingTagId] = useState<string | null>(null);
  const [tagCreateState, setTagCreateState] = useState<{
    parentId: string | null;
    pendingTaskIds: string[];
    dropMode: OrganizeTagDropMode;
  } | null>(null);
  const [taskMenu, setTaskMenu] = useState<OrganizeTaskMenuState | null>(null);
  const [tagMenu, setTagMenu] = useState<OrganizeTagMenuState | null>(null);
  const [parentColCount, setParentColCount] = useState(2);
  const parentGridContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = parentGridContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const updateCols = (width: number) => {
      if (width >= 1040) setParentColCount(3);
      else if (width >= 640) setParentColCount(2);
      else setParentColCount(1);
    };
    updateCols(el.clientWidth);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        updateCols(entry.contentRect.width);
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [scope]);

  const [activeDragId, setActiveDragId] = useState<string | null>(null);
  const [activeDragIds, setActiveDragIds] = useState<string[]>([]);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [overId, setOverId] = useState<string | null>(null);
  const [insertIndicator, setInsertIndicator] = useState<ChildInsertIndicator | null>(null);
  const insertIndicatorRef = useRef<ChildInsertIndicator | null>(null);

  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [redoStack, setRedoStack] = useState<UndoEntry[]>([]);
  const [busyUndo, setBusyUndo] = useState(false);

  const today = todayISO();
  const tagMap = useMemo(() => buildTagMap(tags), [tags]);
  const tagDescendantMap = useMemo(() => buildTagDescendantMap(tags), [tags]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  // 监听 Shift 键以支持临时切换替换/追加模式
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(true);
    };
    const onUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') setShiftHeld(false);
    };
    const onBlur = () => setShiftHeld(false);
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  const refreshAll = useCallback(() => {
    invalidateTasks(queryClient);
    invalidateTask(queryClient);
    invalidateTags(queryClient);
    invalidateDashboardStats(queryClient);
  }, [queryClient]);

  const activeTasks = useMemo(() => rawTasks.filter(isActiveOrganizeTask), [rawTasks]);
  const taskById = useMemo(() => new Map(rawTasks.map((t) => [t.id, t])), [rawTasks]);

  const activeChildrenByParent = useMemo(() => {
    const map = new Map<string, Task[]>();
    for (const t of activeTasks) {
      if (!t.parent_task_id) continue;
      const list = map.get(t.parent_task_id) ?? [];
      list.push(t);
      map.set(t.parent_task_id, list);
    }
    map.forEach((list) => list.sort((a, b) => a.sort_order - b.sort_order));
    return map;
  }, [activeTasks]);

  const allParentGroups = useMemo(
    () =>
      activeTasks
        .filter((t) => t.parent_task_id === null && (activeChildrenByParent.get(t.id)?.length ?? 0) > 0)
        .sort((a, b) => Number(a.is_suspended) - Number(b.is_suspended) || a.sort_order - b.sort_order),
    [activeTasks, activeChildrenByParent],
  );

  // 零散任务：活跃置前，已挂起自然沉底
  const allLooseTasks = useMemo(
    () =>
      activeTasks
        .filter((t) => t.parent_task_id === null && (activeChildrenByParent.get(t.id)?.length ?? 0) === 0)
        .sort((a, b) => Number(a.is_suspended) - Number(b.is_suspended) || a.sort_order - b.sort_order),
    [activeTasks, activeChildrenByParent],
  );

  const filterState = useMemo(
    () => ({ scope, tagFilter, query }),
    [scope, tagFilter, query],
  );

  const visibleLooseTasks = useMemo(
    () => allLooseTasks.filter((t) => matchesOrganizeFilter(t, filterState, tagDescendantMap)),
    [allLooseTasks, filterState, tagDescendantMap],
  );

  const displayedLooseTasks = useMemo(() => {
    if (scope === 'loose' || looseExpanded) return visibleLooseTasks;
    return visibleLooseTasks.slice(0, LOOSE_COLLAPSED_LIMIT);
  }, [scope, looseExpanded, visibleLooseTasks]);

  const visibleParentGroups = useMemo(() => {
    if (scope === 'loose') return [];
    return allParentGroups.filter((parent) => {
      const children = activeChildrenByParent.get(parent.id) ?? [];
      return (
        matchesOrganizeFilter(parent, filterState, tagDescendantMap) ||
        children.some((c) => matchesOrganizeFilter(c, filterState, tagDescendantMap))
      );
    });
  }, [scope, allParentGroups, activeChildrenByParent, filterState, tagDescendantMap]);

  const stats = useMemo(() => {
    const tagCounts = new Map<string, number>();
    let untagged = 0;
    let myDay = 0;
    let highPriority = 0;

    for (const t of activeTasks) {
      if (t.tag_ids.length === 0) untagged += 1;
      for (const tid of t.tag_ids) {
        tagCounts.set(tid, (tagCounts.get(tid) ?? 0) + 1);
      }
      if (t.my_day_date === today) myDay += 1;
      if (t.priority >= 3) highPriority += 1;
    }

    return { tagCounts, untagged, myDay, highPriority };
  }, [activeTasks, today]);

  // 仅保留仍在当前活跃任务中的选中项，避免删除或完成后残留脏选中
  const activeTaskIdSet = useMemo(() => new Set(activeTasks.map((t) => t.id)), [activeTasks]);
  const effectiveSelectedIds = useMemo(() => {
    if (selectedIds.size === 0) return selectedIds;
    const filtered = new Set<string>();
    selectedIds.forEach((id) => {
      if (activeTaskIdSet.has(id)) filtered.add(id);
    });
    return filtered;
  }, [selectedIds, activeTaskIdSet]);

  const allSelectedSuspended = useMemo(() => {
    if (effectiveSelectedIds.size === 0) return false;
    let count = 0;
    for (const id of effectiveSelectedIds) {
      const t = taskById.get(id);
      if (!t) continue;
      count += 1;
      if (!t.is_suspended) return false;
    }
    return count > 0;
  }, [effectiveSelectedIds, taskById]);

  const [marqueeRect, setMarqueeRect] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const justDraggedRef = useRef(false);
  const justMarqueedRef = useRef(false);
  const marqueeCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    return () => {
      marqueeCleanupRef.current?.();
    };
  }, []);

  const handleTaskSelectClick = useCallback((taskId: string, additive: boolean) => {
    if (justDraggedRef.current) return;
    setSelectedIds((prev) => {
      if (additive) {
        const next = new Set(prev);
        if (next.has(taskId)) next.delete(taskId);
        else next.add(taskId);
        return next;
      }
      if (prev.size === 1 && prev.has(taskId)) {
        return new Set();
      }
      return new Set([taskId]);
    });
  }, []);

  const clearSelection = useCallback(() => {
    setSelectedIds((prev) => (prev.size === 0 ? prev : new Set()));
  }, []);

  // 空白处橡皮筋拉框多选（Figma / Finder 风格，绝不干扰卡片拖拽与按钮点击）
  const handleCanvasPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (target.closest('[data-organize-selectable="true"], button, input, textarea, a')) {
        return;
      }
      const canvasEl = canvasRef.current;
      if (!canvasEl) return;
      // 避免点在滚动条轨道上触发拉框
      const canvasBounds = canvasEl.getBoundingClientRect();
      if (canvasEl.scrollHeight > canvasEl.clientHeight && e.clientX >= canvasBounds.right - 14) {
        return;
      }

      const startX = e.clientX;
      const startY = e.clientY;
      const additive = e.ctrlKey || e.metaKey;
      const baseSelected = additive ? new Set(effectiveSelectedIds) : new Set<string>();
      let moved = false;

      const onMove = (ev: PointerEvent) => {
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (!moved && Math.hypot(dx, dy) < 5) return;
        moved = true;

        const left = Math.min(startX, ev.clientX);
        const top = Math.min(startY, ev.clientY);
        const width = Math.abs(ev.clientX - startX);
        const height = Math.abs(ev.clientY - startY);
        setMarqueeRect({ left, top, width, height });

        const right = left + width;
        const bottom = top + height;
        const next = new Set(baseSelected);
        canvasEl.querySelectorAll<HTMLElement>('[data-organize-selectable="true"]').forEach((node) => {
          const tid = node.dataset.taskId;
          if (!tid) return;
          const r = node.getBoundingClientRect();
          const intersects = !(r.right < left || r.left > right || r.bottom < top || r.top > bottom);
          if (intersects) next.add(tid);
        });
        setSelectedIds(next);
      };

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        marqueeCleanupRef.current = null;
        setMarqueeRect(null);
      };

      const onUp = () => {
        cleanup();
        if (moved) {
          justMarqueedRef.current = true;
          setTimeout(() => {
            justMarqueedRef.current = false;
          }, 0);
        }
      };

      marqueeCleanupRef.current?.();
      marqueeCleanupRef.current = cleanup;
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [effectiveSelectedIds],
  );

  // 按 Esc 时若有 Ctrl 多选则优先清选（捕获阶段先于全局快捷键执行，避免误退整理模式）
  useEffect(() => {
    if (effectiveSelectedIds.size === 0 || taskMenu || tagMenu) return;
    const onEscapeCapture = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (useUIStore.getState().selectedTaskId) return;
      const target = e.target as HTMLElement | null;
      if (target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable) return;
      e.preventDefault();
      e.stopPropagation();
      setSelectedIds(new Set());
    };
    window.addEventListener('keydown', onEscapeCapture, true);
    return () => window.removeEventListener('keydown', onEscapeCapture, true);
  }, [effectiveSelectedIds.size, taskMenu, tagMenu]);

  const activeDragTask = activeDragId ? taskById.get(activeDragId) ?? null : null;
  const activeDragIdsSet = useMemo(() => new Set(activeDragIds), [activeDragIds]);
  const activeDragHasSubtasks = useMemo(
    () => activeDragIds.some((id) => hasAnySubtasks(rawTasks, id)),
    [activeDragIds, rawTasks],
  );
  const activeDragCanPromote = useMemo(
    () => activeDragIds.length > 0 && canBatchMoveToParent(rawTasks, activeDragIds, null),
    [activeDragIds, rawTasks],
  );

  const pushUndo = useCallback((entry: UndoEntry) => {
    setUndoStack((prev) => [...prev.slice(-39), entry]);
    setRedoStack([]);
  }, []);

  // ─── 撤销与重做执行器 ───
  const handleUndo = useCallback(async () => {
    if (busyUndo || undoStack.length === 0) return;
    const entry = undoStack[undoStack.length - 1];
    setBusyUndo(true);
    try {
      const repo = getRepositories().tasks;
      if (entry.kind === 'reorder') {
        await repo.reorder(entry.undoItems);
      } else if (entry.kind === 'batch_update') {
        for (const patch of entry.before) {
          await repo.update(patch);
        }
      } else if (entry.kind === 'wrap_new_parent') {
        await repo.reorder(entry.undoMoveItems);
        await repo.delete(entry.createdParentId);
      }
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev, entry]);
      refreshAll();
      toast.success(`已撤销：${entry.label}`);
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusyUndo(false);
    }
  }, [busyUndo, undoStack, refreshAll]);

  const handleRedo = useCallback(async () => {
    if (busyUndo || redoStack.length === 0) return;
    const entry = redoStack[redoStack.length - 1];
    setBusyUndo(true);
    try {
      const repo = getRepositories().tasks;
      let updatedEntry = entry;
      if (entry.kind === 'reorder') {
        await repo.reorder(entry.redoItems);
      } else if (entry.kind === 'batch_update') {
        for (const patch of entry.after) {
          await repo.update(patch);
        }
      } else if (entry.kind === 'wrap_new_parent') {
        const created = await repo.create({
          title: entry.parentTitle,
          tag_ids: entry.parentTagIds.length > 0 ? entry.parentTagIds : undefined,
          priority: entry.parentPriority,
        });
        await repo.reorder([
          ...entry.movedTaskIds.map((id, idx) => ({
            id,
            sort_order: idx,
            parent_task_id: created.id,
          })),
          ...entry.remainingOldItems,
        ]);
        updatedEntry = { ...entry, createdParentId: created.id };
      }
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev, updatedEntry]);
      refreshAll();
      toast.success(`已重做：${entry.label}`);
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setBusyUndo(false);
    }
  }, [busyUndo, redoStack, refreshAll]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable;
      if (isInput) return;
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        void handleUndo();
      } else if (key === 'y' || (key === 'z' && e.shiftKey)) {
        e.preventDefault();
        void handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  // ─── 业务写入操作（单条与批量统一记录为一步原子撤销） ───
  const commitMoveToParent = useCallback(
    async (
      taskIds: string[],
      targetParentId: string | null,
      insertRefId?: string | null,
      insertAfter = false,
    ) => {
      const validTasks = taskIds
        .map((id) => taskById.get(id))
        .filter((t): t is Task => Boolean(t));
      if (validTasks.length === 0) return;

      if (targetParentId !== null && !canBatchMoveToParent(rawTasks, taskIds, targetParentId)) {
        toast.info('已包含子任务的任务不能再嵌套（最多 2 层）');
        return;
      }

      const plan = buildBatchReparentReorderItems(
        rawTasks,
        taskIds,
        targetParentId,
        insertRefId,
        insertAfter,
      );
      if (!plan) return;

      const targetParent = targetParentId ? taskById.get(targetParentId) : null;
      const isBatch = validTasks.length > 1;
      const subject = isBatch ? `${validTasks.length} 项任务` : `「${validTasks[0].title}」`;
      const label =
        targetParentId === null
          ? `${subject}转为独立任务`
          : plan.oldParentId === targetParentId
            ? `调整${subject}排序`
            : `将${subject}移入「${targetParent?.title ?? '父任务'}」`;

      try {
        await getRepositories().tasks.reorder(plan.redoItems);
        pushUndo({
          kind: 'reorder',
          label,
          undoItems: plan.undoItems,
          redoItems: plan.redoItems,
        });
        if (targetParentId) {
          setCollapsedParents((prev) => {
            if (!prev.has(targetParentId)) return prev;
            const next = new Set(prev);
            next.delete(targetParentId);
            return next;
          });
        }
        clearSelection();
        refreshAll();
        toast.success(label);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [rawTasks, taskById, pushUndo, clearSelection, refreshAll],
  );

  const commitWrapInNewParent = useCallback(
    async (taskIds: string[]) => {
      const movingTasks = Array.from(new Set(taskIds))
        .map((id) => taskById.get(id))
        .filter((t): t is Task => Boolean(t))
        .sort((a, b) => a.sort_order - b.sort_order);
      if (movingTasks.length === 0) return;
      if (!canBatchWrapInNewParent(rawTasks, movingTasks.map((t) => t.id))) {
        toast.info('已包含子任务的任务不能再嵌套到新父任务下');
        return;
      }

      const movingSet = new Set(movingTasks.map((t) => t.id));
      const affectedOldParents = new Set<string | null>(movingTasks.map((t) => t.parent_task_id));
      const undoMap = new Map<string, ReorderItem>();
      const remainingOldItems: ReorderItem[] = [];

      for (const oldPid of affectedOldParents) {
        const oldSiblings = rawTasks
          .filter((t) => t.parent_task_id === oldPid)
          .sort((a, b) => a.sort_order - b.sort_order);
        for (const t of oldSiblings) {
          undoMap.set(t.id, {
            id: t.id,
            sort_order: t.sort_order,
            parent_task_id: t.parent_task_id,
          });
        }
        oldSiblings
          .filter((t) => !movingSet.has(t.id))
          .forEach((t, idx) => {
            remainingOldItems.push({
              id: t.id,
              sort_order: idx,
              parent_task_id: oldPid,
            });
          });
      }

      const lead = movingTasks[0];
      const parentTitle =
        movingTasks.length > 1
          ? `新分组 · ${lead.title.slice(0, 10)} 等 ${movingTasks.length} 项`
          : `新分组 · ${lead.title.slice(0, 12)}`;
      try {
        const repo = getRepositories().tasks;
        const created = await repo.create({
          title: parentTitle,
          tag_ids: lead.tag_ids.length > 0 ? lead.tag_ids : undefined,
          priority: lead.priority,
        });
        const movedIds = movingTasks.map((t) => t.id);
        await repo.reorder([
          ...movedIds.map((id, idx) => ({
            id,
            sort_order: idx,
            parent_task_id: created.id,
          })),
          ...remainingOldItems,
        ]);
        const label =
          movingTasks.length > 1
            ? `新建父分组并收纳 ${movingTasks.length} 项任务`
            : `新建父分组并收纳「${lead.title}」`;
        pushUndo({
          kind: 'wrap_new_parent',
          label,
          createdParentId: created.id,
          parentTitle,
          parentTagIds: [...lead.tag_ids],
          parentPriority: lead.priority,
          movedTaskIds: movedIds,
          remainingOldItems,
          undoMoveItems: Array.from(undoMap.values()),
        });
        clearSelection();
        refreshAll();
        setEditingTaskId(created.id);
        toast.success(`${label}（可直接输入新标题）`);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [rawTasks, taskById, pushUndo, clearSelection, refreshAll],
  );

  const commitApplyTag = useCallback(
    async (taskIds: string[], targetTagId: string, mode: OrganizeTagDropMode) => {
      const tag = tagMap.get(targetTagId);
      if (!tag) return;

      const beforeList: UpdateTaskInput[] = [];
      const afterList: UpdateTaskInput[] = [];
      const changedTitles: string[] = [];

      for (const id of Array.from(new Set(taskIds))) {
        const task = taskById.get(id);
        if (!task) continue;
        const nextTagIds = computeOrganizeTagIds(task.tag_ids, targetTagId, mode);
        if (!nextTagIds) continue;
        beforeList.push({ id, tag_ids: [...task.tag_ids] });
        afterList.push({ id, tag_ids: nextTagIds });
        changedTitles.push(task.title);
      }

      if (afterList.length === 0) return;

      const subject = afterList.length > 1 ? `${afterList.length} 项任务` : `「${changedTitles[0]}」`;
      const label =
        mode === 'replace'
          ? `将${subject}标签替换为 #${tag.name}`
          : `为${subject}追加标签 #${tag.name}`;

      try {
        const repo = getRepositories().tasks;
        for (const patch of afterList) {
          await repo.update(patch);
        }
        pushUndo({
          kind: 'batch_update',
          label,
          before: beforeList,
          after: afterList,
        });
        clearSelection();
        refreshAll();
        toast.success(label);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [taskById, tagMap, pushUndo, clearSelection, refreshAll],
  );

  const commitRemoveTag = useCallback(
    async (task: Task, tagId: string) => {
      const tag = tagMap.get(tagId);
      const nextTagIds = task.tag_ids.filter((id) => id !== tagId);
      const label = `从「${task.title}」移除 #${tag?.name ?? ''}`;
      try {
        await getRepositories().tasks.update({ id: task.id, tag_ids: nextTagIds });
        pushUndo({
          kind: 'batch_update',
          label,
          before: [{ id: task.id, tag_ids: [...task.tag_ids] }],
          after: [{ id: task.id, tag_ids: nextTagIds }],
        });
        refreshAll();
        toast.success(label);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [tagMap, pushUndo, refreshAll],
  );

  const commitQuickAction = useCallback(
    async (taskIds: string[], action: string) => {
      const tasksToAct = Array.from(new Set(taskIds))
        .map((id) => taskById.get(id))
        .filter((t): t is Task => Boolean(t));
      if (tasksToAct.length === 0) return;

      if (action === 'promote') {
        const subTasks = tasksToAct.filter((t) => t.parent_task_id !== null);
        if (subTasks.length === 0) {
          toast.info(tasksToAct.length > 1 ? '所选任务均已是独立任务' : `「${tasksToAct[0].title}」已经是独立任务`);
          return;
        }
        await commitMoveToParent(subTasks.map((t) => t.id), null);
        return;
      }

      const beforeList: UpdateTaskInput[] = [];
      const afterList: UpdateTaskInput[] = [];

      if (action === 'myday') {
        for (const task of tasksToAct) {
          if (task.my_day_date === today) continue;
          const needDue = !task.due_date;
          afterList.push({
            id: task.id,
            my_day_date: today,
            ...(needDue ? { due_date: today } : {}),
          });
          beforeList.push({
            id: task.id,
            my_day_date: task.my_day_date ?? '',
            ...(needDue ? { due_date: '' } : {}),
          });
        }
        if (afterList.length === 0) {
          toast.info(tasksToAct.length > 1 ? '所选任务均已在我的一天中' : `「${tasksToAct[0].title}」已在我的一天中`);
          return;
        }
      } else if (action === 'priority-high') {
        for (const task of tasksToAct) {
          if (task.priority === 3) continue;
          afterList.push({ id: task.id, priority: 3 });
          beforeList.push({ id: task.id, priority: task.priority });
        }
        if (afterList.length === 0) {
          toast.info(tasksToAct.length > 1 ? '所选任务均已是高优先级' : `「${tasksToAct[0].title}」已是高优先级`);
          return;
        }
      } else if (action === 'suspend') {
        // 批量挂起时：若存在未挂起的则统一挂起，全已挂起则统一恢复
        const targetSuspended = tasksToAct.some((t) => !t.is_suspended);
        for (const task of tasksToAct) {
          if (task.is_suspended === targetSuspended) continue;
          afterList.push({ id: task.id, is_suspended: targetSuspended, is_abandoned: false });
          beforeList.push({
            id: task.id,
            is_suspended: task.is_suspended,
            is_abandoned: task.is_abandoned,
          });
        }
        if (afterList.length === 0) return;
      } else {
        return;
      }

      const isBatch = afterList.length > 1;
      const subject = isBatch ? `${afterList.length} 项任务` : `「${taskById.get(afterList[0].id)?.title ?? ''}」`;
      const label =
        action === 'myday'
          ? `将${subject}加入我的一天`
          : action === 'priority-high'
            ? `将${subject}设为高优先级`
            : afterList[0].is_suspended
              ? `已挂起${subject}`
              : `已恢复${subject}`;

      try {
        const repo = getRepositories().tasks;
        for (const patch of afterList) {
          await repo.update(patch);
        }
        pushUndo({ kind: 'batch_update', label, before: beforeList, after: afterList });
        clearSelection();
        refreshAll();
        toast.success(label);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [taskById, today, commitMoveToParent, pushUndo, clearSelection, refreshAll],
  );

  const commitToggleMyDay = useCallback(
    async (taskIds: string[], add: boolean) => {
      if (add) {
        await commitQuickAction(taskIds, 'myday');
        return;
      }
      const tasksToRemove = Array.from(new Set(taskIds))
        .map((id) => taskById.get(id))
        .filter((t): t is Task => Boolean(t && t.my_day_date === today));
      if (tasksToRemove.length === 0) return;

      const beforeList: UpdateTaskInput[] = tasksToRemove.map((t) => ({
        id: t.id,
        my_day_date: t.my_day_date ?? '',
      }));
      const afterList: UpdateTaskInput[] = tasksToRemove.map((t) => ({
        id: t.id,
        my_day_date: '',
      }));
      const label =
        tasksToRemove.length > 1
          ? `已将 ${tasksToRemove.length} 项任务移出我的一天`
          : `已将「${tasksToRemove[0].title}」移出我的一天`;

      try {
        const repo = getRepositories().tasks;
        for (const patch of afterList) {
          await repo.update(patch);
        }
        pushUndo({ kind: 'batch_update', label, before: beforeList, after: afterList });
        clearSelection();
        refreshAll();
        toast.success(label);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [commitQuickAction, taskById, today, pushUndo, clearSelection, refreshAll],
  );

  const commitClearTags = useCallback(
    async (taskIds: string[]) => {
      const tasksWithTags = Array.from(new Set(taskIds))
        .map((id) => taskById.get(id))
        .filter((t): t is Task => Boolean(t && t.tag_ids.length > 0));
      if (tasksWithTags.length === 0) return;

      const beforeList: UpdateTaskInput[] = tasksWithTags.map((t) => ({
        id: t.id,
        tag_ids: [...t.tag_ids],
      }));
      const afterList: UpdateTaskInput[] = tasksWithTags.map((t) => ({
        id: t.id,
        tag_ids: [],
      }));
      const label =
        tasksWithTags.length > 1
          ? `已清除 ${tasksWithTags.length} 项任务的标签`
          : `已清除「${tasksWithTags[0].title}」的标签`;

      try {
        const repo = getRepositories().tasks;
        for (const patch of afterList) {
          await repo.update(patch);
        }
        pushUndo({ kind: 'batch_update', label, before: beforeList, after: afterList });
        clearSelection();
        refreshAll();
        toast.success(label);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [taskById, pushUndo, clearSelection, refreshAll],
  );

  const commitBatchComplete = useCallback(
    async (taskIds: string[]) => {
      const tasksToComplete = Array.from(new Set(taskIds))
        .map((id) => taskById.get(id))
        .filter((t): t is Task => Boolean(t && !t.is_completed));
      if (tasksToComplete.length === 0) return;

      const beforeList: UpdateTaskInput[] = tasksToComplete.map((t) => ({
        id: t.id,
        is_completed: false,
      }));
      const afterList: UpdateTaskInput[] = tasksToComplete.map((t) => ({
        id: t.id,
        is_completed: true,
      }));
      const label =
        tasksToComplete.length > 1
          ? `已完成 ${tasksToComplete.length} 项任务`
          : `已完成「${tasksToComplete[0].title}」`;
      const remainingChildren = getRemainingActiveSubtasksForBatch(
        activeTasks,
        tasksToComplete.map((t) => t.id),
      );

      try {
        const repo = getRepositories().tasks;
        for (const patch of afterList) {
          await repo.update(patch);
        }
        pushUndo({ kind: 'batch_update', label, before: beforeList, after: afterList });
        clearSelection();
        refreshAll();
        if (remainingChildren.length > 0) {
          const childIds = remainingChildren.map((c) => c.id);
          toast.success(
            () => (
              <span>
                {label} · 还有 {remainingChildren.length} 个未完成子任务{' '}
                <button
                  type="button"
                  onClick={() => {
                    toast.dismiss();
                    void (async () => {
                      try {
                        const childBefore: UpdateTaskInput[] = remainingChildren.map((c) => ({
                          id: c.id,
                          is_completed: false,
                        }));
                        const childAfter: UpdateTaskInput[] = childIds.map((cid) => ({
                          id: cid,
                          is_completed: true,
                        }));
                        for (const p of childAfter) {
                          await getRepositories().tasks.update(p);
                        }
                        const subLabel = `一并完成 ${remainingChildren.length} 个子任务`;
                        pushUndo({
                          kind: 'batch_update',
                          label: subLabel,
                          before: childBefore,
                          after: childAfter,
                        });
                        refreshAll();
                        toast.success(subLabel);
                      } catch (err) {
                        toast.error(errMessage(err));
                      }
                    })();
                  }}
                  className="font-semibold underline underline-offset-2 px-1 text-xs cursor-pointer"
                >
                  一并完成
                </button>
              </span>
            ),
            { duration: 6000 },
          );
        } else {
          toast.success(label);
        }
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [taskById, activeTasks, pushUndo, clearSelection, refreshAll],
  );

  const commitBatchAbandon = useCallback(
    async (taskIds: string[]) => {
      const tasksToAbandon = Array.from(new Set(taskIds))
        .map((id) => taskById.get(id))
        .filter((t): t is Task => Boolean(t && !t.is_abandoned));
      if (tasksToAbandon.length === 0) return;

      const beforeList: UpdateTaskInput[] = tasksToAbandon.map((t) => ({
        id: t.id,
        is_abandoned: false,
        is_suspended: t.is_suspended,
      }));
      const afterList: UpdateTaskInput[] = tasksToAbandon.map((t) => ({
        id: t.id,
        is_abandoned: true,
        is_suspended: false,
      }));
      const label =
        tasksToAbandon.length > 1
          ? `已放弃 ${tasksToAbandon.length} 项任务`
          : `已放弃「${tasksToAbandon[0].title}」`;
      const remainingChildren = getRemainingActiveSubtasksForBatch(
        activeTasks,
        tasksToAbandon.map((t) => t.id),
      );

      try {
        const repo = getRepositories().tasks;
        for (const patch of afterList) {
          await repo.update(patch);
        }
        pushUndo({ kind: 'batch_update', label, before: beforeList, after: afterList });
        clearSelection();
        refreshAll();
        if (remainingChildren.length > 0) {
          toast.success(
            () => (
              <span>
                {label} · 还有 {remainingChildren.length} 个未处置子任务{' '}
                <button
                  type="button"
                  onClick={() => {
                    toast.dismiss();
                    void (async () => {
                      try {
                        const childBefore: UpdateTaskInput[] = remainingChildren.map((c) => ({
                          id: c.id,
                          is_abandoned: false,
                          is_suspended: c.is_suspended,
                        }));
                        const childAfter: UpdateTaskInput[] = remainingChildren.map((c) => ({
                          id: c.id,
                          is_abandoned: true,
                          is_suspended: false,
                        }));
                        for (const p of childAfter) {
                          await getRepositories().tasks.update(p);
                        }
                        const subLabel = `一并放弃 ${remainingChildren.length} 个子任务`;
                        pushUndo({
                          kind: 'batch_update',
                          label: subLabel,
                          before: childBefore,
                          after: childAfter,
                        });
                        refreshAll();
                        toast.success(subLabel);
                      } catch (err) {
                        toast.error(errMessage(err));
                      }
                    })();
                  }}
                  className="font-semibold underline underline-offset-2 px-1 text-xs cursor-pointer"
                >
                  一并放弃
                </button>
              </span>
            ),
            { duration: 6000 },
          );
        } else {
          toast.success(label);
        }
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [taskById, activeTasks, pushUndo, clearSelection, refreshAll],
  );

  const commitBatchDelete = useCallback(
    async (taskIds: string[]) => {
      const tasksToDelete = Array.from(new Set(taskIds))
        .map((id) => taskById.get(id))
        .filter((t): t is Task => Boolean(t));
      if (tasksToDelete.length === 0) return;

      const selectedIdSet = new Set(tasksToDelete.map((t) => t.id));
      const rootsToDelete = tasksToDelete.filter(
        (t) => !t.parent_task_id || !selectedIdSet.has(t.parent_task_id),
      );
      const hasSubtasksInBatch = rootsToDelete.some((t) => hasAnySubtasks(rawTasks, t.id));
      const subject =
        tasksToDelete.length === 1 ? `「${tasksToDelete[0].title}」` : `${tasksToDelete.length} 项任务`;
      const confirmMsg = hasSubtasksInBatch
        ? `确定删除${subject}（包含子任务，删除后不可恢复）？`
        : `确定删除${subject}？`;
      if (!confirm(confirmMsg)) return;

      try {
        const repo = getRepositories().tasks;
        for (const task of rootsToDelete) {
          await repo.delete(task.id);
        }
        const currentSelectedDetail = useUIStore.getState().selectedTaskId;
        const detailTask = currentSelectedDetail ? taskById.get(currentSelectedDetail) : null;
        if (
          currentSelectedDetail &&
          (selectedIdSet.has(currentSelectedDetail) ||
            (detailTask?.parent_task_id && selectedIdSet.has(detailTask.parent_task_id)))
        ) {
          setSelectedTaskId(null);
        }
        clearSelection();
        refreshAll();
        toast.success(
          tasksToDelete.length === 1
            ? `已删除「${tasksToDelete[0].title}」`
            : `已删除 ${tasksToDelete.length} 项任务`,
        );
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [rawTasks, taskById, setSelectedTaskId, clearSelection, refreshAll],
  );

  // 选中态单键心流：E 完成 / S 暂缓或恢复 / X 放弃 / Delete 或 Backspace 删除
  useEffect(() => {
    if (
      effectiveSelectedIds.size === 0 ||
      taskMenu ||
      tagMenu ||
      editingTaskId ||
      editingTagId ||
      tagCreateState
    ) {
      return;
    }
    const onSelectionKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (useUIStore.getState().selectedTaskId) return;
      const target = e.target as HTMLElement | null;
      if (
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable
      ) {
        return;
      }

      const ids = Array.from(effectiveSelectedIds);
      const lower = e.key.toLowerCase();
      if (lower === 'e') {
        e.preventDefault();
        void commitBatchComplete(ids);
      } else if (lower === 's') {
        e.preventDefault();
        void commitQuickAction(ids, 'suspend');
      } else if (lower === 'x') {
        e.preventDefault();
        void commitBatchAbandon(ids);
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        void commitBatchDelete(ids);
      }
    };
    window.addEventListener('keydown', onSelectionKeyDown);
    return () => window.removeEventListener('keydown', onSelectionKeyDown);
  }, [
    effectiveSelectedIds,
    taskMenu,
    tagMenu,
    editingTaskId,
    editingTagId,
    tagCreateState,
    commitBatchComplete,
    commitQuickAction,
    commitBatchAbandon,
    commitBatchDelete,
  ]);

  const commitRenameTask = useCallback(
    async (taskId: string, rawNextTitle: string) => {
      setEditingTaskId(null);
      const task = taskById.get(taskId);
      const trimmed = rawNextTitle.trim();
      if (!task || !trimmed || trimmed === task.title) return;

      const label = `重命名为「${trimmed}」`;
      try {
        await getRepositories().tasks.update({ id: taskId, title: trimmed });
        pushUndo({
          kind: 'batch_update',
          label,
          before: [{ id: taskId, title: task.title }],
          after: [{ id: taskId, title: trimmed }],
        });
        refreshAll();
        toast.success(label);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [taskById, pushUndo, refreshAll],
  );

  const commitCreateTag = useCallback(
    async (rawName: string) => {
      const stateSnapshot = tagCreateState;
      setTagCreateState(null);
      const trimmed = rawName.trim();
      if (!trimmed || !stateSnapshot) return;

      try {
        const created = await getRepositories().tags.create({
          name: trimmed,
          ...(stateSnapshot.parentId ? { parent_tag_id: stateSnapshot.parentId } : {}),
        });

        if (stateSnapshot.pendingTaskIds.length > 0) {
          const beforeList: UpdateTaskInput[] = [];
          const afterList: UpdateTaskInput[] = [];
          const changedTitles: string[] = [];

          for (const id of Array.from(new Set(stateSnapshot.pendingTaskIds))) {
            const task = taskById.get(id);
            if (!task) continue;
            const nextTagIds = computeOrganizeTagIds(task.tag_ids, created.id, stateSnapshot.dropMode);
            if (!nextTagIds) continue;
            beforeList.push({ id, tag_ids: [...task.tag_ids] });
            afterList.push({ id, tag_ids: nextTagIds });
            changedTitles.push(task.title);
          }

          if (afterList.length > 0) {
            const repo = getRepositories().tasks;
            for (const patch of afterList) {
              await repo.update(patch);
            }
            const label =
              afterList.length > 1
                ? `新建 #${created.name} 并归类 ${afterList.length} 项任务`
                : `新建 #${created.name} 并归类「${changedTitles[0]}」`;
            pushUndo({
              kind: 'batch_update',
              label,
              before: beforeList,
              after: afterList,
            });
            clearSelection();
            refreshAll();
            toast.success(label);
            return;
          }
        }

        refreshAll();
        toast.success(`已创建标签 #${created.name}`);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [tagCreateState, taskById, pushUndo, clearSelection, refreshAll],
  );

  const commitRenameTag = useCallback(
    async (tag: TagWithCount, rawName: string) => {
      setEditingTagId(null);
      const trimmed = rawName.trim();
      if (!trimmed || trimmed === tag.name) return;

      try {
        await getRepositories().tags.update(tag.id, { name: trimmed });
        refreshAll();
        toast.success(`已重命名标签为 #${trimmed}`);
      } catch (err) {
        toast.error(errMessage(err));
      }
    },
    [refreshAll],
  );

  const openTaskContextMenu = useCallback(
    (e: React.MouseEvent, task: Task) => {
      setTagMenu(null);
      const targetIds =
        effectiveSelectedIds.has(task.id) && effectiveSelectedIds.size > 1
          ? Array.from(effectiveSelectedIds)
          : [task.id];
      setTaskMenu({ x: e.clientX, y: e.clientY, task, targetIds });
    },
    [effectiveSelectedIds],
  );

  const openTagContextMenu = useCallback(
    (e: React.MouseEvent, tag: TagWithCount, depth: number) => {
      setTaskMenu(null);
      setTagMenu({ x: e.clientX, y: e.clientY, tag, depth });
    },
    [],
  );

  const taskMenuTargets = useMemo(() => {
    if (!taskMenu) return [];
    return taskMenu.targetIds
      .map((id) => taskById.get(id))
      .filter((t): t is Task => Boolean(t));
  }, [taskMenu, taskById]);

  // ─── dnd-kit 事件处理器（支持单条与 Ctrl 多选整批拖拽） ───
  const handleDragStart = (event: DragStartEvent) => {
    setTaskMenu(null);
    setTagMenu(null);
    const id = String(event.active.id);
    const batch = effectiveSelectedIds.has(id) ? Array.from(effectiveSelectedIds) : [id];
    if (!effectiveSelectedIds.has(id) && effectiveSelectedIds.size > 0) {
      setSelectedIds(new Set());
    }
    setActiveDragId(id);
    setActiveDragIds(batch);
    setOverId(null);
    setInsertIndicator(null);
    insertIndicatorRef.current = null;
  };

  const updateChildInsertIndicator = (
    over: DragMoveEvent['over'],
    activeRect: DragMoveEvent['active']['rect'],
  ) => {
    if (!over) {
      if (insertIndicatorRef.current) {
        insertIndicatorRef.current = null;
        setInsertIndicator(null);
      }
      return;
    }
    const oid = String(over.id);
    if (!oid.startsWith(CHILD_PREFIX)) {
      if (insertIndicatorRef.current) {
        insertIndicatorRef.current = null;
        setInsertIndicator(null);
      }
      return;
    }
    const rest = oid.slice(CHILD_PREFIX.length);
    const sep = rest.indexOf(':');
    if (sep === -1) return;
    const parentId = rest.slice(0, sep);
    const childId = rest.slice(sep + 1);

    const translated = activeRect.current.translated;
    const pointerCenterY = translated
      ? translated.top + translated.height / 2
      : over.rect.top + over.rect.height / 2;
    const position: 'before' | 'after' =
      pointerCenterY > over.rect.top + over.rect.height / 2 ? 'after' : 'before';

    const prev = insertIndicatorRef.current;
    if (!prev || prev.parentId !== parentId || prev.childId !== childId || prev.position !== position) {
      const next: ChildInsertIndicator = { parentId, childId, position };
      insertIndicatorRef.current = next;
      setInsertIndicator(next);
    }
  };

  const handleDragOver = (event: DragOverEvent) => {
    setOverId(event.over ? String(event.over.id) : null);
    updateChildInsertIndicator(event.over, event.active.rect);
  };

  const handleDragMove = (event: DragMoveEvent) => {
    updateChildInsertIndicator(event.over, event.active.rect);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const draggedId = String(event.active.id);
    const batchIds = activeDragIds.length > 0 ? activeDragIds : [draggedId];
    const targetOverId = event.over ? String(event.over.id) : null;
    const finalIndicator = insertIndicatorRef.current;

    justDraggedRef.current = true;
    setTimeout(() => {
      justDraggedRef.current = false;
    }, 0);

    setActiveDragId(null);
    setActiveDragIds([]);
    setOverId(null);
    setInsertIndicator(null);
    insertIndicatorRef.current = null;

    if (!targetOverId) return;

    if (targetOverId.startsWith(TAG_PREFIX)) {
      const targetTagId = targetOverId.slice(TAG_PREFIX.length);
      const effectiveMode: OrganizeTagDropMode = shiftHeld
        ? tagDropMode === 'replace'
          ? 'add'
          : 'replace'
        : tagDropMode;
      void commitApplyTag(batchIds, targetTagId, effectiveMode);
      return;
    }

    if (targetOverId.startsWith(ACTION_PREFIX)) {
      const action = targetOverId.slice(ACTION_PREFIX.length);
      if (action === 'new-parent') {
        void commitWrapInNewParent(batchIds);
      } else if (action === 'new-tag') {
        const effectiveMode: OrganizeTagDropMode = shiftHeld
          ? tagDropMode === 'replace'
            ? 'add'
            : 'replace'
          : tagDropMode;
        setEditingTagId(null);
        setTagCreateState({
          parentId: null,
          pendingTaskIds: batchIds,
          dropMode: effectiveMode,
        });
      } else {
        void commitQuickAction(batchIds, action);
      }
      return;
    }

    if (targetOverId === DROP_LOOSE) {
      void commitMoveToParent(batchIds, null);
      return;
    }

    if (targetOverId.startsWith(CHILD_PREFIX)) {
      const rest = targetOverId.slice(CHILD_PREFIX.length);
      const sep = rest.indexOf(':');
      if (sep !== -1) {
        const parentId = rest.slice(0, sep);
        const childId = rest.slice(sep + 1);
        if (batchIds.includes(childId)) return;
        const after =
          finalIndicator?.childId === childId ? finalIndicator.position === 'after' : false;
        void commitMoveToParent(batchIds, parentId, childId, after);
      }
      return;
    }

    if (targetOverId.startsWith(PARENT_PREFIX)) {
      const targetParentId = targetOverId.slice(PARENT_PREFIX.length);
      void commitMoveToParent(batchIds, targetParentId);
    }
  };

  const handleDragCancel = () => {
    justDraggedRef.current = true;
    setTimeout(() => {
      justDraggedRef.current = false;
    }, 0);
    setActiveDragId(null);
    setActiveDragIds([]);
    setOverId(null);
    setInsertIndicator(null);
    insertIndicatorRef.current = null;
  };

  const allParentsCollapsed =
    allParentGroups.length > 0 && allParentGroups.every((p) => collapsedParents.has(p.id));

  const toggleAllCollapsed = () => {
    if (allParentsCollapsed) {
      setCollapsedParents(new Set());
    } else {
      setCollapsedParents(new Set(allParentGroups.map((p) => p.id)));
    }
  };

  const effectiveTagMode = shiftHeld
    ? tagDropMode === 'replace'
      ? 'add'
      : 'replace'
    : tagDropMode;

  const overChildParentId = useMemo(() => {
    if (!overId || !overId.startsWith(CHILD_PREFIX)) return null;
    const rest = overId.slice(CHILD_PREFIX.length);
    const sep = rest.indexOf(':');
    return sep === -1 ? null : rest.slice(0, sep);
  }, [overId]);

  const hiddenLooseCount = Math.max(0, visibleLooseTasks.length - displayedLooseTasks.length);
  const showLooseExpandToggle = scope !== 'loose' && visibleLooseTasks.length > LOOSE_COLLAPSED_LIMIT;

  // 显式多列瀑布流分列（index % colCount）：消除不同子任务数量导致的网格行空洞，同时展开/收起/拖入不跳列
  const parentColumns = useMemo(() => {
    const cols: Task[][] = Array.from({ length: parentColCount }, () => []);
    visibleParentGroups.forEach((parent, idx) => {
      cols[idx % parentColCount].push(parent);
    });
    return cols;
  }, [visibleParentGroups, parentColCount]);

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={organizeCollisionDetection}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragMove={handleDragMove}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div
        data-testid="organize-workspace"
        aria-label={contextLabel ? `整理模式 · ${contextLabel}` : '整理模式'}
        className="relative flex flex-col h-full overflow-hidden bg-[var(--surface-window)]"
      >
        {/* 顶栏原地变形（Morphing Header）：平时筛选栏 ↔ 选中态状态栏 ↔ 拖拽态轻量引导，画布零浮层遮挡 */}
        <header className="shrink-0 min-h-[52px] px-5 py-2.5 border-b border-[var(--line-hairline)] bg-[var(--surface-window)] flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {activeDragTask ? (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: activeDragHasSubtasks
                      ? 'var(--signal-warning)'
                      : 'var(--signal-success)',
                  }}
                />
                <span className="text-[13px] font-medium text-[var(--ink-primary)] truncate">
                  {activeDragHasSubtasks
                    ? activeDragIds.length > 1
                      ? `批量拖动 ${activeDragIds.length} 项（含父任务）· 可拖往左侧标签或快捷归类`
                      : '拖动父任务 · 最多 2 层嵌套，可拖往左侧标签或快捷归类'
                    : activeDragIds.length > 1
                      ? `批量拖动 ${activeDragIds.length} 项 · 松手归入父任务、新建父分组或拖往左侧标签`
                      : `松手归入父任务并排序 · 拖到标签将${effectiveTagMode === 'replace' ? '替换' : '追加'}（Shift 切换）`}
                </span>
              </div>
              <span className="text-[11.5px] text-[var(--ink-tertiary)] shrink-0">
                Esc 取消拖拽
              </span>
            </>
          ) : effectiveSelectedIds.size > 0 ? (
            <div
              data-testid="organize-selection-bar"
              className="w-full flex flex-wrap items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)] text-[12.5px] font-semibold tabular-nums shrink-0">
                  已选 {effectiveSelectedIds.size} 项
                </span>
                <span className="text-[12px] text-[var(--ink-tertiary)] hidden lg:inline truncate">
                  拖动任意选中项批量归类，或点右侧 / 按快捷键改状态
                </span>
              </div>

              <div className="flex items-center gap-1.5 ml-auto shrink-0">
                <button
                  type="button"
                  onClick={() => void commitBatchComplete(Array.from(effectiveSelectedIds))}
                  title="标记完成 (E)"
                  className="h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] font-medium bg-[var(--signal-success-soft)] text-[var(--signal-success)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <CheckCheck size={13.5} />
                  <span>完成</span>
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline font-mono text-[10.5px] leading-none px-1 py-0.5 rounded border border-current/25 opacity-75"
                  >
                    E
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={() => void commitQuickAction(Array.from(effectiveSelectedIds), 'suspend')}
                  title={allSelectedSuspended ? '恢复挂起 (S)' : '暂缓 / 挂起 (S)'}
                  className="h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] font-medium border border-[var(--line-hairline)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                >
                  {allSelectedSuspended ? <Play size={12} /> : <PauseCircle size={13.5} />}
                  <span>{allSelectedSuspended ? '恢复' : '暂缓'}</span>
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline font-mono text-[10.5px] leading-none px-1 py-0.5 rounded bg-[var(--surface-recessed)] border border-[var(--line-hairline)] text-[var(--ink-tertiary)]"
                  >
                    S
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={() => void commitBatchAbandon(Array.from(effectiveSelectedIds))}
                  title="放弃任务 (X)"
                  className="h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] font-medium bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <XCircle size={13} />
                  <span>放弃</span>
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline font-mono text-[10.5px] leading-none px-1 py-0.5 rounded border border-current/25 opacity-75"
                  >
                    X
                  </kbd>
                </button>
                <button
                  type="button"
                  onClick={() => void commitBatchDelete(Array.from(effectiveSelectedIds))}
                  title="删除任务 (Delete)"
                  className="h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] font-medium bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] hover:opacity-90 transition-opacity cursor-pointer"
                >
                  <Trash2 size={13} />
                  <span>删除</span>
                  <kbd
                    aria-hidden="true"
                    className="hidden sm:inline font-mono text-[10.5px] leading-none px-1 py-0.5 rounded border border-current/25 opacity-75"
                  >
                    Del
                  </kbd>
                </button>

                <div className="w-px h-4 bg-[var(--line-hairline)] mx-0.5" aria-hidden="true" />

                <button
                  type="button"
                  onClick={clearSelection}
                  title="取消选择 (Esc)"
                  className="h-[30px] inline-flex items-center gap-1 px-2 rounded-lg text-[12px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                >
                  <X size={13} />
                  <span>取消</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="inline-flex items-center gap-2 shrink-0">
                  <span className="w-[26px] h-[26px] rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] inline-flex items-center justify-center shrink-0">
                    <FolderKanban size={13.5} strokeWidth={2} />
                  </span>
                  <h1 className="text-[16px] font-semibold tracking-[-0.02em] text-[var(--ink-primary)]">
                    整理模式
                  </h1>
                </div>

                <div className="w-px h-4 bg-[var(--line-hairline)] shrink-0" aria-hidden="true" />

                <div className="inline-flex items-center bg-[var(--surface-recessed)] rounded-lg p-0.5 border border-[var(--line-hairline)] text-[12px] shrink-0">
                  {(
                    [
                      ['all', '全部'],
                      ['untagged', '无标签'],
                      ['loose', '零散'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setScope(key)}
                      className={cn(
                        'px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer',
                        scope === key
                          ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-[var(--card-shadow)]'
                          : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* 原地关键词筛选（归属左侧筛选组，与分段器等高对齐） */}
                <div className="relative shrink-0">
                  <Filter
                    size={12.5}
                    className="text-[var(--ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="关键词筛选…"
                    className="h-[30px] w-32 sm:w-40 pl-7 pr-6 rounded-lg bg-transparent border border-transparent hover:bg-[var(--surface-hover)] focus:bg-[var(--surface-elevated)] focus:border-[var(--line-subtle)] text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] focus:outline-none transition-colors"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery('')}
                      aria-label="清除筛选"
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-[var(--ink-muted)] hover:text-[var(--ink-primary)] cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 ml-auto shrink-0 text-[12px]">
                {/* 撤销 / 重做 */}
                <div className="inline-flex items-center h-[30px] border border-[var(--line-hairline)] rounded-lg overflow-hidden bg-[var(--surface-elevated)]">
                  <button
                    type="button"
                    onClick={() => void handleUndo()}
                    disabled={undoStack.length === 0 || busyUndo}
                    title="撤销 (Ctrl+Z)"
                    aria-label="撤销"
                    className="h-full px-2.5 inline-flex items-center gap-1 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Undo2 size={13} />
                    <span>撤销</span>
                    {undoStack.length > 0 && (
                      <span className="text-[11px] tabular-nums opacity-70">{undoStack.length}</span>
                    )}
                  </button>
                  <div className="w-px h-3.5 bg-[var(--line-hairline)]" />
                  <button
                    type="button"
                    onClick={() => void handleRedo()}
                    disabled={redoStack.length === 0 || busyUndo}
                    title="重做 (Ctrl+Y)"
                    aria-label="重做"
                    className="h-full px-2 inline-flex items-center text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <Redo2 size={13} />
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onExit}
                  title="完成整理并恢复原视图 (Esc)"
                  className="h-[30px] inline-flex items-center gap-1.5 px-3.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] text-[12.5px] font-medium pressable shadow-[var(--card-shadow)] cursor-pointer shrink-0"
                >
                  <Check size={13.5} strokeWidth={2.2} />
                  完成整理
                </button>
              </div>
            </>
          )}
        </header>

        {/* 主工作区：左侧纯分类与规划栏 + 右侧零遮挡画布（支持单击选中与空白处拉框多选） */}
        <div className="flex-1 min-h-0 flex overflow-hidden">
          <aside className="w-[220px] xl:w-[236px] shrink-0 bg-[var(--surface-sidebar)] border-r border-[var(--line-hairline)] p-3 flex flex-col gap-4 overflow-y-auto scroll-panel">
            {/* 标签分类桶 */}
            <section>
              <div className="flex items-center justify-between gap-2 mb-2 px-1">
                <span className="text-[11px] font-semibold text-[var(--ink-tertiary)] tracking-wide">
                  标签分类
                </span>
                <div
                  title="拖入标签时的行为（拖拽中按住 Shift 可临时切换）"
                  className="inline-flex bg-[var(--surface-recessed)] border border-[var(--line-hairline)] rounded-md p-0.5 text-[11px] shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => setTagDropMode('replace')}
                    className={cn(
                      'px-1.5 py-[1px] rounded font-medium transition-colors cursor-pointer',
                      effectiveTagMode === 'replace'
                        ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)]'
                        : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                    )}
                  >
                    替换
                  </button>
                  <button
                    type="button"
                    onClick={() => setTagDropMode('add')}
                    className={cn(
                      'px-1.5 py-[1px] rounded font-medium transition-colors cursor-pointer',
                      effectiveTagMode === 'add'
                        ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)]'
                        : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                    )}
                  >
                    追加
                  </button>
                </div>
              </div>

              {tagFilter && (
                <div className="flex items-center justify-between px-2 py-1 mb-1.5 rounded-md bg-[var(--accent-soft)] text-[11.5px] text-[var(--accent-ink)]">
                  <span className="truncate">
                    已筛选：{tagFilter === 'untagged' ? '无标签' : tagMap.get(tagFilter)?.name ?? '标签'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTagFilter(null)}
                    className="ml-2 font-medium hover:underline cursor-pointer shrink-0"
                  >
                    清除
                  </button>
                </div>
              )}

              <div className="space-y-0.5">
                {tags.map((rootTag) => (
                  <div key={rootTag.id} className="space-y-0.5">
                    <TagDropBucket
                      tag={rootTag}
                      depth={0}
                      count={stats.tagCounts.get(rootTag.id) ?? 0}
                      active={tagFilter === rootTag.id}
                      tagDropMode={tagDropMode}
                      shiftHeld={shiftHeld}
                      isEditing={editingTagId === rootTag.id}
                      onClick={() => setTagFilter((prev) => (prev === rootTag.id ? null : rootTag.id))}
                      onContextMenu={(e) => openTagContextMenu(e, rootTag, 0)}
                      onCommitRename={(nextName) => void commitRenameTag(rootTag, nextName)}
                      onCancelRename={() => setEditingTagId(null)}
                    />
                    {rootTag.children?.map((childTag) => (
                      <TagDropBucket
                        key={childTag.id}
                        tag={childTag}
                        depth={1}
                        count={stats.tagCounts.get(childTag.id) ?? 0}
                        active={tagFilter === childTag.id}
                        tagDropMode={tagDropMode}
                        shiftHeld={shiftHeld}
                        isEditing={editingTagId === childTag.id}
                        onClick={() =>
                          setTagFilter((prev) => (prev === childTag.id ? null : childTag.id))
                        }
                        onContextMenu={(e) => openTagContextMenu(e, childTag, 1)}
                        onCommitRename={(nextName) => void commitRenameTag(childTag, nextName)}
                        onCancelRename={() => setEditingTagId(null)}
                      />
                    ))}
                    {tagCreateState && tagCreateState.parentId === rootTag.id && (
                      <div className="pt-0.5">
                        <InlineTagCreateRow
                          depth={1}
                          dotColor={rootTag.color}
                          placeholder={`在 #${rootTag.name} 下新建子标签…`}
                          onCommit={(name) => commitCreateTag(name)}
                          onCancel={() => setTagCreateState(null)}
                        />
                      </div>
                    )}
                  </div>
                ))}

                <div className="pt-0.5 space-y-1.5">
                  {tagCreateState && tagCreateState.parentId === null ? (
                    <InlineTagCreateRow
                      depth={0}
                      placeholder={
                        tagCreateState.pendingTaskIds.length > 0
                          ? '输入新标签名…'
                          : '新标签名称…'
                      }
                      pendingCount={tagCreateState.pendingTaskIds.length}
                      onCommit={(name) => commitCreateTag(name)}
                      onCancel={() => setTagCreateState(null)}
                    />
                  ) : (
                    <NewTagDropSlot
                      isDraggingAny={Boolean(activeDragTask)}
                      onClick={() => {
                        setEditingTagId(null);
                        setTagCreateState({
                          parentId: null,
                          pendingTaskIds: [],
                          dropMode: tagDropMode,
                        });
                      }}
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => setTagFilter((prev) => (prev === 'untagged' ? null : 'untagged'))}
                    className={cn(
                      'w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[12.5px] transition-colors cursor-pointer border border-dashed text-left',
                      tagFilter === 'untagged'
                        ? 'sidebar-selected border-[var(--line-strong)] font-medium'
                        : 'border-[var(--line-subtle)] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    <span className="w-[7px] h-[7px] rounded-full border border-[var(--ink-tertiary)] shrink-0" />
                    <span className="flex-1 truncate">无标签任务</span>
                    <span className="text-[11px] tabular-nums">{stats.untagged}</span>
                  </button>
                </div>
              </div>
            </section>

            {/* 快捷归类桶：统一单行等高 */}
            <section className="pt-3 border-t border-[var(--line-hairline)]">
              <div className="text-[11px] font-semibold text-[var(--ink-tertiary)] tracking-wide mb-2 px-1">
                快捷归类
              </div>
              <div className="space-y-1.5">
                <ActionDropBucket
                  id="promote"
                  icon={<ArrowUpRight size={14} className="text-[var(--accent-ink)]" />}
                  label="转为独立任务"
                  disabled={!!activeDragTask && !activeDragCanPromote}
                />
                <ActionDropBucket
                  id="new-parent"
                  icon={<Plus size={14} className="text-[var(--accent-ink)]" />}
                  label="新建父分组"
                  disabled={activeDragHasSubtasks}
                />
                <ActionDropBucket
                  id="myday"
                  icon={<Sun size={14} className="text-[var(--signal-warning)]" />}
                  label="加入我的一天"
                  count={stats.myDay}
                />
                <ActionDropBucket
                  id="priority-high"
                  icon={
                    <span
                      className="w-2.5 h-2.5 rounded-full block"
                      style={{ backgroundColor: PRIORITY_CSS_VAR[3] }}
                    />
                  }
                  label="设为高优先级"
                  count={stats.highPriority}
                />
              </div>
            </section>
          </aside>

          {/* 右侧可视化画布（零悬浮遮挡，支持空白处橡皮筋拉框多选与单击空白清选） */}
          <div
            ref={canvasRef}
            data-testid="organize-canvas"
            onPointerDown={handleCanvasPointerDown}
            onClick={(e) => {
              if (justMarqueedRef.current) return;
              if (!e.ctrlKey && !e.metaKey && effectiveSelectedIds.size > 0) {
                clearSelection();
              }
            }}
            className="flex-1 min-w-0 overflow-y-auto scroll-page px-5 py-4 pb-8 space-y-5 select-none"
          >
            <LooseTasksSection
              tasks={displayedLooseTasks}
              totalCount={visibleLooseTasks.length}
              hiddenCount={hiddenLooseCount}
              expanded={looseExpanded}
              showExpandToggle={showLooseExpandToggle}
              tagMap={tagMap}
              today={today}
              selectedIds={effectiveSelectedIds}
              activeDragIdsSet={activeDragIdsSet}
              dropDisabled={!activeDragTask || !activeDragCanPromote}
              editingTaskId={editingTaskId}
              onSelectClick={handleTaskSelectClick}
              onQuickComplete={(taskId) => void commitBatchComplete([taskId])}
              onToggleExpand={() => setLooseExpanded((v) => !v)}
              onStartEditTitle={(taskId) => { clearSelection(); setEditingTaskId(taskId); }}
              onCommitEditTitle={(taskId, title) => void commitRenameTask(taskId, title)}
              onCancelEditTitle={() => setEditingTaskId(null)}
              onRemoveTag={(task, tid) => void commitRemoveTag(task, tid)}
              onOpenDetail={(id) => setSelectedTaskId(id)}
              onContextMenu={openTaskContextMenu}
            />

            {scope !== 'loose' && (
              <section>
                <div className="flex items-center justify-between gap-2 mb-2.5">
                  <div className="flex items-center gap-2">
                    <h2 className="text-[12.5px] font-semibold text-[var(--ink-primary)]">
                      父任务分组
                    </h2>
                    <span className="text-[11px] px-1.5 py-[1px] rounded-full bg-[var(--surface-recessed)] text-[var(--ink-tertiary)] tabular-nums">
                      {visibleParentGroups.length}
                    </span>
                  </div>

                  {visibleParentGroups.length > 0 && (
                    <button
                      type="button"
                      onClick={toggleAllCollapsed}
                      className="text-[12px] text-[var(--accent-ink)] hover:underline cursor-pointer"
                    >
                      {allParentsCollapsed ? '全部展开' : '全部收起'}
                    </button>
                  )}
                </div>

                <div
                  ref={parentGridContainerRef}
                  className={cn(
                    'grid gap-3 items-start',
                    parentColCount === 3
                      ? 'grid-cols-3'
                      : parentColCount === 2
                        ? 'grid-cols-2'
                        : 'grid-cols-1',
                  )}
                >
                  {parentColumns.map((colParents, colIdx) => (
                    <div key={colIdx} className="flex flex-col gap-3 min-w-0">
                      {colParents.map((parent) => {
                        const allChildren = activeChildrenByParent.get(parent.id) ?? [];
                        const hasActiveFilter = Boolean(query.trim() || scope !== 'all' || tagFilter);
                        const displayedChildren = hasActiveFilter
                          ? allChildren.filter(
                              (c) =>
                                matchesOrganizeFilter(c, filterState, tagDescendantMap) ||
                                matchesOrganizeFilter(parent, filterState, tagDescendantMap),
                            )
                          : allChildren;
                        const isDropInvalid =
                          !!activeDragId && (activeDragHasSubtasks || activeDragIdsSet.has(parent.id));

                        return (
                          <OrganizeParentCard
                            key={parent.id}
                            parent={parent}
                            childrenList={displayedChildren}
                            totalChildCount={allChildren.length}
                            tagMap={tagMap}
                            today={today}
                            selectedIds={effectiveSelectedIds}
                            activeDragIdsSet={activeDragIdsSet}
                            collapsed={collapsedParents.has(parent.id)}
                            isDropInvalid={isDropInvalid}
                            isChildOverThisParent={overChildParentId === parent.id}
                            insertIndicator={insertIndicator}
                            editingTaskId={editingTaskId}
                            onSelectClick={handleTaskSelectClick}
                            onQuickComplete={(taskId) => void commitBatchComplete([taskId])}
                            onToggleCollapse={() =>
                              setCollapsedParents((prev) => {
                                const next = new Set(prev);
                                if (next.has(parent.id)) next.delete(parent.id);
                                else next.add(parent.id);
                                return next;
                              })
                            }
                            onStartEditTitle={(taskId) => { clearSelection(); setEditingTaskId(taskId); }}
                            onCommitEditTitle={(taskId, title) => void commitRenameTask(taskId, title)}
                            onCancelEditTitle={() => setEditingTaskId(null)}
                            onRemoveTag={(task, tid) => void commitRemoveTag(task, tid)}
                            onOpenDetail={(id) => setSelectedTaskId(id)}
                            onContextMenu={openTaskContextMenu}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </div>

      {/* 空白处拉框多选可视化矩形 */}
      {marqueeRect && (
        <div
          aria-hidden="true"
          data-testid="organize-marquee-box"
          className="fixed pointer-events-none z-40 rounded-lg border border-[var(--action-primary)] bg-[var(--accent-soft)]/50"
          style={{
            left: marqueeRect.left,
            top: marqueeRect.top,
            width: marqueeRect.width,
            height: marqueeRect.height,
          }}
        />
      )}

      {/* 任务右键快捷菜单（单条或当前 Ctrl 多选批） */}
      <OrganizeTaskContextMenu
        menu={taskMenu}
        targetTasks={taskMenuTargets}
        today={today}
        onClose={() => setTaskMenu(null)}
        onComplete={(ids) => void commitBatchComplete(ids)}
        onAbandon={(ids) => void commitBatchAbandon(ids)}
        onToggleSuspend={(ids) => void commitQuickAction(ids, 'suspend')}
        onToggleMyDay={(ids, add) => void commitToggleMyDay(ids, add)}
        onPromote={(ids) => void commitMoveToParent(ids, null)}
        onClearTags={(ids) => void commitClearTags(ids)}
        onRename={(taskId) => setEditingTaskId(taskId)}
        onOpenDetail={(taskId) => setSelectedTaskId(taskId)}
        onDelete={(ids) => void commitBatchDelete(ids)}
      />

      {/* 标签桶右键菜单（重命名 / 添加子标签） */}
      <OrganizeTagContextMenu
        menu={tagMenu}
        onClose={() => setTagMenu(null)}
        onRename={(tag) => {
          setTagCreateState(null);
          setEditingTagId(tag.id);
        }}
        onAddChild={(parentTag) => {
          setEditingTagId(null);
          setTagCreateState({
            parentId: parentTag.id,
            pendingTaskIds: [],
            dropMode: tagDropMode,
          });
        }}
      />

      {/* 拖拽跟随浮影（多选时展示精致纸叠层次与数量徽章） */}
      <DragOverlay dropAnimation={null}>
        {activeDragTask ? (
          <div className="relative pointer-events-none">
            {activeDragIds.length > 1 && (
              <div
                aria-hidden="true"
                className="absolute inset-0 translate-x-1.5 translate-y-1.5 rounded-xl border border-[var(--line-subtle)] bg-[var(--surface-recessed)] opacity-85"
              />
            )}
            <div className="relative popover-surface border rounded-xl px-3 py-2 text-[var(--ink-primary)] flex items-center gap-2 max-w-[300px]">
              <GripVertical size={13} className="text-[var(--ink-tertiary)] shrink-0" />
              {activeDragIds.length > 1 ? (
                <span className="px-1.5 py-0.5 rounded-md bg-[var(--action-primary)] text-[var(--action-primary-ink)] text-[11px] font-semibold tabular-nums shrink-0">
                  {activeDragIds.length} 项
                </span>
              ) : (
                <PriorityDot priority={activeDragTask.priority} />
              )}
              <span className="text-[12.5px] font-medium truncate">{activeDragTask.title}</span>
              {activeDragHasSubtasks && activeDragIds.length === 1 && (
                <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] shrink-0">
                  父任务
                </span>
              )}
            </div>
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
