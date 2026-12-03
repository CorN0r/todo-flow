import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pin, Plus, Wind } from 'lucide-react';
import { toast } from 'sonner';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  rectSortingStrategy,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useCreateTask, useReorderTasks, useUpdateTask } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { submitInlineNlpTask } from '../../hooks/useTaskNlpInput';
import { parseTaskInput } from '../../lib/nlp';
import { NlpHighlightInput } from '../shared/NlpHighlightInput';
import { useUIStore, type KanbanGroupBy } from '../../stores/uiStore';
import { BoardTaskCard, type BoardQuickMoveTarget } from './BoardTaskCard';
import { sortTasks } from '../../lib/sortTasks';
import { mergeVisibleTaskOrder } from '../../lib/taskOrder';
import { PRIORITY_CSS_VAR } from '../../lib/priority';
import { addDays, diffCalendarDays, format, todayISO, withPreservedTime } from '../../lib/date';
import { cn } from '../../lib/cn';
import type { CreateTaskInput, Task, UpdateTaskInput } from '../../types/task';

const PRIORITY_GROUPS = [4, 3, 2, 1, 0];
const EMPTY_TAGS_GROUP_ID = '__empty_tags__';
const MAX_UNGROUPED_TAG_COLS = 8;
const HOVER_EXPAND_STORAGE_KEY = 'kanbanHoverExpand';
const HOVER_DWELL_MS = 240;
const HOVER_COOLDOWN_MS = 300;
const DRAG_SPRING_MS = 500;

interface ColumnDef {
  id: string;
  label: string;
  shortLabel: string;
  dotColor: string;
  tasks: Task[];
  overdueCount?: number;
  canQuickAdd?: boolean;
  groupedEmptyTags?: ColumnDef[];
}

interface CardDisplayHints {
  hidePriority?: boolean;
  hideTagId?: string;
  compactTodayDate?: boolean;
  highlightOverdueBorder?: boolean;
}

interface KanbanBoardProps {
  tasks: Task[];
  reorderScope?: Task[];
  createDefaults?: Partial<CreateTaskInput>;
}

const kanbanCollisionDetection: CollisionDetection = (args) => {
  const pointerCollisions = pointerWithin(args);
  if (pointerCollisions.length > 0) return pointerCollisions;
  return closestCorners(args);
};

function readSavedHoverExpand(): boolean {
  try {
    return localStorage.getItem(HOVER_EXPAND_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function getCardDisplayHints(groupBy: KanbanGroupBy, columnId: string): CardDisplayHints {
  if (groupBy === 'priority') return { hidePriority: true };
  if (groupBy === 'date' && columnId === 'd_today') {
    return { compactTodayDate: true, highlightOverdueBorder: true };
  }
  if (groupBy === 'tag' && columnId.startsWith('tag_')) {
    return { hideTagId: columnId.slice(4) };
  }
  return {};
}

function SortableKanbanCard({
  task,
  columnId,
  hints,
  sortableEnabled,
  quickMoveTargets,
  onQuickMove,
}: {
  task: Task;
  columnId: string;
  hints: CardDisplayHints;
  sortableEnabled: boolean;
  quickMoveTargets: BoardQuickMoveTarget[];
  onQuickMove: (targetColId: string) => void;
}) {
  const dragId = `${columnId}::${task.id}`;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: dragId,
    data: { task, columnId },
  });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition: sortableEnabled ? transition : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={style}
      className={cn(isDragging && 'opacity-0', 'h-full cursor-grab')}
    >
      <BoardTaskCard
        task={task}
        testId="kanban-card"
        hidePriority={hints.hidePriority}
        hideTagId={hints.hideTagId}
        compactTodayDate={hints.compactTodayDate}
        highlightOverdueBorder={hints.highlightOverdueBorder}
        fillHeight
        quickMoveTargets={quickMoveTargets}
        onQuickMove={onQuickMove}
      />
    </div>
  );
}

function EmptyTagDropTile({
  tagCol,
  isAdding,
  newTitle,
  onNewTitleChange,
  onStartAdd,
  onCancelAdd,
  onSubmitAdd,
}: {
  tagCol: ColumnDef;
  isAdding: boolean;
  newTitle: string;
  onNewTitleChange: (val: string) => void;
  onStartAdd: () => void;
  onCancelAdd: () => void;
  onSubmitAdd: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: tagCol.id,
    data: { columnId: tagCol.id },
  });

  return (
    <div
      ref={setNodeRef}
      data-testid={`kanban-empty-tag-tile-${tagCol.id}`}
      className={cn(
        'rounded-xl border border-dashed border-[var(--line-subtle)] bg-[var(--surface-elevated)]/70 p-3 flex flex-col gap-2 transition-colors duration-150',
        isOver && 'border-solid border-[var(--action-primary)] bg-[var(--surface-selected)]',
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ backgroundColor: tagCol.dotColor }} />
        <span className="text-[13px] font-medium text-[var(--ink-primary)] truncate">{tagCol.label}</span>
        <span className="ml-auto text-[11px] tabular-nums text-[var(--ink-muted)]">0</span>
      </div>
      {isAdding ? (
        <div className="space-y-1.5">
          <input
            type="text"
            autoFocus
            value={newTitle}
            onChange={(e) => onNewTitleChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); onSubmitAdd(); }
              if (e.key === 'Escape') { e.preventDefault(); onCancelAdd(); }
            }}
            placeholder="输入任务标题，回车创建..."
            aria-label={`在${tagCol.label}添加任务`}
            className="w-full rounded-md border border-[var(--line-strong)] bg-[var(--surface-elevated)] px-2 py-1 text-[12.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
          />
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={onCancelAdd}
              className="px-2 py-0.5 text-[11px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] rounded"
            >
              取消
            </button>
            <button
              type="button"
              onClick={onSubmitAdd}
              disabled={!newTitle.trim()}
              className="px-2 py-0.5 text-[11px] font-medium rounded bg-[var(--action-primary)] text-[var(--action-primary-ink)] disabled:opacity-40"
            >
              添加
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={onStartAdd}
          className="text-left text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] inline-flex items-center gap-1 transition-colors"
        >
          <Plus size={12} strokeWidth={2} />
          添加任务或拖入此处
        </button>
      )}
    </div>
  );
}

function SpineDensityBars({ count, overdueCount, dotColor }: { count: number; overdueCount: number; dotColor: string }) {
  if (count === 0) {
    return <span className="w-3.5 h-[2px] rounded-full bg-[var(--line-subtle)] opacity-65" aria-hidden="true" />;
  }
  const barCount = Math.min(5, count);
  const overdueBars = Math.min(barCount, overdueCount);
  return (
    <div className="flex flex-col items-center gap-[3px]" aria-hidden="true">
      {Array.from({ length: barCount }).map((_, idx) => {
        const isOverdueBar = idx < overdueBars;
        return (
          <span
            key={idx}
            className="block w-4 h-[2.5px] rounded-full"
            style={{
              backgroundColor: isOverdueBar ? 'var(--signal-danger)' : dotColor,
              opacity: isOverdueBar ? 0.9 : 0.48,
            }}
          />
        );
      })}
    </div>
  );
}

function KanbanAccordionColumn({
  column,
  groupBy,
  expanded,
  pinned,
  canPin,
  spineWidth,
  innerGridCols,
  isDraggingAny,
  chargeMode,
  sortableEnabled,
  addingColId,
  newTitle,
  quickMoveTargets,
  onNewTitleChange,
  onStartAdd,
  onCancelAdd,
  onSubmitAdd,
  onOpen,
  onTogglePin,
  onHoverStart,
  onHoverEnd,
  onQuickMoveTask,
}: {
  column: ColumnDef;
  groupBy: KanbanGroupBy;
  expanded: boolean;
  pinned: boolean;
  canPin: boolean;
  spineWidth: number;
  innerGridCols: 1 | 2 | 3;
  isDraggingAny: boolean;
  chargeMode: 'hover' | 'drag' | null;
  sortableEnabled: boolean;
  addingColId: string | null;
  newTitle: string;
  quickMoveTargets: BoardQuickMoveTarget[];
  onNewTitleChange: (val: string) => void;
  onStartAdd: (colId: string) => void;
  onCancelAdd: () => void;
  onSubmitAdd: (col: ColumnDef) => void;
  onOpen: () => void;
  onTogglePin: () => void;
  onHoverStart: () => void;
  onHoverEnd: () => void;
  onQuickMoveTask: (task: Task, sourceColId: string, targetColId: string) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({
    id: column.id,
    data: { columnId: column.id },
  });

  const hints = useMemo(() => getCardDisplayHints(groupBy, column.id), [groupBy, column.id]);
  const itemIds = useMemo(
    () => column.tasks.map((t) => `${column.id}::${t.id}`),
    [column.id, column.tasks],
  );

  const isEmpty = column.tasks.length === 0 && !column.groupedEmptyTags;
  const gridClass = innerGridCols === 3 ? 'grid-cols-3' : innerGridCols === 2 ? 'grid-cols-2' : 'grid-cols-1';
  const sortStrategy = innerGridCols > 1 ? rectSortingStrategy : verticalListSortingStrategy;
  const isAddingThisCol = addingColId === column.id;
  const overdueCount = column.overdueCount || 0;
  const hasSplitOverdue = column.id === 'd_today' && overdueCount > 0 && overdueCount < column.tasks.length;
  const overdueTasks = hasSplitOverdue ? column.tasks.slice(0, overdueCount) : [];
  const todayTasks = hasSplitOverdue ? column.tasks.slice(overdueCount) : [];

  return (
    <section
      ref={setNodeRef}
      data-expanded={expanded ? 'true' : 'false'}
      data-testid={expanded ? `kanban-col-${column.id}` : `kanban-col-collapsed-${column.id}`}
      style={{ flexBasis: `${spineWidth}px` }}
      onMouseEnter={!expanded ? onHoverStart : undefined}
      onMouseLeave={!expanded ? onHoverEnd : undefined}
      className={cn(
        'kanban-scroll-col rounded-xl border flex flex-col h-full',
        expanded
          ? 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/75'
          : isEmpty
            ? 'border-dashed border-[var(--line-subtle)] bg-[var(--surface-recessed)]/45 hover:bg-[var(--surface-recessed)] hover:border-[var(--line-strong)] cursor-pointer'
            : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/65 hover:bg-[var(--surface-recessed)] hover:border-[var(--line-subtle)] cursor-pointer',
        !expanded && isDraggingAny && 'border-dashed border-[var(--line-strong)]',
        isOver && 'border-solid border-[var(--action-primary)] bg-[var(--surface-selected)]',
      )}
    >
      {/* 悬停蓄力 / 拖拽弹簧展开顶部进度微条 */}
      {chargeMode && (
        <div
          key={`${column.id}-${chargeMode}`}
          className={cn(
            'absolute top-0 left-0 h-[2.5px] bg-[var(--action-primary)] rounded-full pointer-events-none z-10',
            chargeMode === 'drag' ? 'kanban-dwell-drag' : 'kanban-dwell-hover',
          )}
        />
      )}

      {!expanded ? (
        <div
          role="button"
          tabIndex={0}
          onClick={onOpen}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onOpen();
            }
          }}
          aria-label={`展开${column.label}（${column.groupedEmptyTags ? `${column.groupedEmptyTags.length} 个空标签` : `${column.tasks.length} 项`}）`}
          title={`${column.label}（点击展开，或直接拖入任务；拖入悬停片刻可自动展开）`}
          className="h-full w-full flex flex-col items-center py-3 px-1 gap-2.5 select-none"
        >
          <span className="w-[7px] h-[7px] rounded-full shrink-0" style={{ backgroundColor: column.dotColor }} />
          <span
            className={cn(
              'min-w-[20px] h-[18px] px-1 rounded-md text-[11px] font-semibold tabular-nums flex items-center justify-center leading-none',
              overdueCount > 0
                ? 'bg-[var(--signal-danger-soft)] text-[var(--signal-danger)]'
                : column.groupedEmptyTags
                  ? 'bg-[var(--chip-surface)] text-[var(--ink-tertiary)]'
                  : column.tasks.length > 0
                    ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] border border-[var(--line-hairline)]'
                    : 'text-[var(--ink-muted)]',
            )}
          >
            {column.groupedEmptyTags ? `+${column.groupedEmptyTags.length}` : column.tasks.length}
          </span>
          <span className="[writing-mode:vertical-rl] text-[12.5px] font-medium text-[var(--ink-secondary)] tracking-[0.14em] truncate max-h-[240px]">
            {column.shortLabel}
          </span>
          <div className="mt-auto pt-2 flex flex-col items-center">
            <SpineDensityBars
              count={column.groupedEmptyTags ? 0 : column.tasks.length}
              overdueCount={overdueCount}
              dotColor={column.dotColor}
            />
          </div>
        </div>
      ) : (
        <div className="kanban-face-enter flex-1 flex flex-col min-h-0">
          <div className="flex items-center gap-2 px-3.5 py-2.5 border-b border-[var(--line-hairline)] shrink-0 select-none">
            <span className="w-[8px] h-[8px] rounded-full shrink-0" style={{ backgroundColor: column.dotColor }} />
            <span className="text-[13.5px] font-semibold text-[var(--ink-primary)] truncate">{column.label}</span>
            <span className="text-[11.5px] font-medium tabular-nums text-[var(--ink-tertiary)]">
              {column.groupedEmptyTags ? `${column.groupedEmptyTags.length} 个` : column.tasks.length}
            </span>
            {canPin && !column.groupedEmptyTags && (
              <button
                type="button"
                onClick={onTogglePin}
                aria-pressed={pinned}
                aria-label={pinned ? `取消固定${column.shortLabel}` : `固定${column.shortLabel}对照`}
                title={pinned ? '取消固定（恢复单卷独享）' : '固定此列（翻阅其他列时双卷对照）'}
                className={cn(
                  'ml-auto w-6 h-6 rounded-md flex items-center justify-center transition-colors duration-150 pressable cursor-pointer',
                  pinned
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <Pin size={12.5} strokeWidth={1.85} className={cn(pinned && 'fill-current')} />
              </button>
            )}
          </div>

          <div className="flex-1 overflow-y-auto overflow-x-hidden scroll-panel pl-2.5 pr-1 py-2.5">
            {column.groupedEmptyTags ? (
              <div className="space-y-2.5">
                <p className="text-[11.5px] text-[var(--ink-tertiary)] px-0.5">
                  以下标签当前无任务，可直接拖入卡片或新建任务：
                </p>
                <div className={cn('grid gap-2', gridClass)}>
                  {column.groupedEmptyTags.map((tagCol) => (
                    <EmptyTagDropTile
                      key={tagCol.id}
                      tagCol={tagCol}
                      isAdding={addingColId === tagCol.id}
                      newTitle={addingColId === tagCol.id ? newTitle : ''}
                      onNewTitleChange={onNewTitleChange}
                      onStartAdd={() => onStartAdd(tagCol.id)}
                      onCancelAdd={onCancelAdd}
                      onSubmitAdd={() => onSubmitAdd(tagCol)}
                    />
                  ))}
                </div>
              </div>
            ) : column.tasks.length === 0 ? (
              <div className="flex items-center justify-center h-28 rounded-lg border border-dashed border-[var(--line-hairline)] text-[12px] text-[var(--ink-muted)]">
                拖拽任务到此处
              </div>
            ) : (
              <SortableContext items={itemIds} strategy={sortStrategy}>
                {hasSplitOverdue ? (
                  <div className="space-y-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1.5 px-0.5">
                        <span className="text-[11px] font-medium text-[var(--signal-danger)] tabular-nums">
                          待处理逾期 · {overdueTasks.length}
                        </span>
                        <div className="h-px flex-1 bg-[var(--line-hairline)]" />
                      </div>
                      <div className={cn('grid gap-2', gridClass)}>
                        {overdueTasks.map((task) => (
                          <SortableKanbanCard
                            key={`${column.id}::${task.id}`}
                            task={task}
                            columnId={column.id}
                            hints={hints}
                            sortableEnabled={sortableEnabled}
                            quickMoveTargets={quickMoveTargets}
                            onQuickMove={(targetColId) => onQuickMoveTask(task, column.id, targetColId)}
                          />
                        ))}
                      </div>
                    </div>
                    <div>
                      <div className="flex items-center gap-2 mb-1.5 px-0.5">
                        <span className="text-[11px] font-medium text-[var(--ink-tertiary)] tabular-nums">
                          今日到期 · {todayTasks.length}
                        </span>
                        <div className="h-px flex-1 bg-[var(--line-hairline)]" />
                      </div>
                      <div className={cn('grid gap-2', gridClass)}>
                        {todayTasks.map((task) => (
                          <SortableKanbanCard
                            key={`${column.id}::${task.id}`}
                            task={task}
                            columnId={column.id}
                            hints={hints}
                            sortableEnabled={sortableEnabled}
                            quickMoveTargets={quickMoveTargets}
                            onQuickMove={(targetColId) => onQuickMoveTask(task, column.id, targetColId)}
                          />
                        ))}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className={cn('grid gap-2', gridClass)}>
                    {column.tasks.map((task) => (
                      <SortableKanbanCard
                        key={`${column.id}::${task.id}`}
                        task={task}
                        columnId={column.id}
                        hints={hints}
                        sortableEnabled={sortableEnabled}
                        quickMoveTargets={quickMoveTargets}
                        onQuickMove={(targetColId) => onQuickMoveTask(task, column.id, targetColId)}
                      />
                    ))}
                  </div>
                )}
              </SortableContext>
            )}
          </div>

          {column.canQuickAdd && (
            <div className="p-2.5 pt-0 shrink-0">
              {isAddingThisCol ? (
                <div className="rounded-lg bg-[var(--surface-elevated)] border border-[var(--line-strong)] p-2 space-y-2 shadow-[var(--card-shadow)]">
                  {(() => {
                    const inlineNlp = newTitle.trim() ? parseTaskInput(newTitle) : null;
                    return (
                      <NlpHighlightInput
                        type="text"
                        autoFocus
                        value={newTitle}
                        spans={inlineNlp?.spans ?? []}
                        onChange={(e) => onNewTitleChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                          if (e.key === 'Enter') { e.preventDefault(); onSubmitAdd(column); }
                          if (e.key === 'Escape') { e.preventDefault(); onCancelAdd(); }
                        }}
                        placeholder="输入任务标题，回车创建..."
                        aria-label={`在${column.label}添加任务`}
                        containerClassName="w-full"
                        className="text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                      />
                    );
                  })()}
                  <div className="flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      onClick={onCancelAdd}
                      className="px-2 py-1 text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] rounded transition-colors"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={() => onSubmitAdd(column)}
                      disabled={!newTitle.trim()}
                      className="px-2.5 py-1 text-[11.5px] font-medium rounded-md bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 transition-colors"
                    >
                      添加
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onStartAdd(column.id)}
                  className="w-full py-1.5 px-2 rounded-lg text-[12px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus size={13} strokeWidth={2} />
                  添加任务
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function KanbanBoard({ tasks, reorderScope, createDefaults }: KanbanBoardProps) {
  const { data: tags } = useTags();
  const updateTask = useUpdateTask();
  const createTask = useCreateTask();
  const reorderTasks = useReorderTasks();
  const sortMode = useUIStore((s) => s.sortMode);
  const groupBy = useUIStore((s) => s.kanbanGroupBy);
  const setGroupBy = useUIStore((s) => s.setKanbanGroupBy);
  const taskStatusFilter = useUIStore((s) => s.taskStatusFilter);
  const selectedTaskId = useUIStore((s) => s.selectedTaskId);
  const commandPaletteOpen = useUIStore((s) => s.commandPaletteOpen);

  const [activeColByGroup, setActiveColByGroup] = useState<Partial<Record<KanbanGroupBy, string>>>({});
  const [pinnedColByGroup, setPinnedColByGroup] = useState<Partial<Record<KanbanGroupBy, string | null>>>({});
  const [hoverExpand, setHoverExpand] = useState<boolean>(() => readSavedHoverExpand());
  const [hoverChargingColId, setHoverChargingColId] = useState<string | null>(null);
  const [springChargingColId, setSpringChargingColId] = useState<string | null>(null);
  const [addingColId, setAddingColId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState('');
  const [containerWidth, setContainerWidth] = useState<number>(892);
  const [activeDrag, setActiveDrag] = useState<{
    task: Task;
    sourceColId: string;
    width: number | undefined;
    hints: CardDisplayHints;
  } | null>(null);

  const trackRef = useRef<HTMLDivElement>(null);
  const hoverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverCooldownUntilRef = useRef<number>(0);
  const springTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const springTargetRef = useRef<string | null>(null);

  useEffect(() => {
    const el = trackRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        if (w > 0) setContainerWidth((prev) => (Math.abs(prev - w) > 4 ? w : prev));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (hoverTimerRef.current) clearTimeout(hoverTimerRef.current);
      if (springTimerRef.current) clearTimeout(springTimerRef.current);
    };
  }, []);

  const sorted = useMemo(() => sortTasks(tasks, sortMode), [tasks, sortMode]);
  const topLevel = useMemo(() => sorted.filter((t) => !t.parent_task_id), [sorted]);
  const today = todayISO();

  // 全部真实分桶（用于快捷移桶菜单与多标签收纳前计算）
  const rawColumns = useMemo((): ColumnDef[] => {
    if (groupBy === 'date') {
      const overdueActive: Task[] = [];
      const todayTasks: Task[] = [];
      const weekTasks: Task[] = [];
      const laterTasks: Task[] = [];
      const noDateTasks: Task[] = [];
      const pastDoneTasks: Task[] = [];

      for (const t of topLevel) {
        const diff = diffCalendarDays(t.due_date, today);
        if (diff === null) {
          noDateTasks.push(t);
        } else if (diff < 0) {
          if (t.is_completed || t.is_abandoned) {
            pastDoneTasks.push(t);
          } else if (t.is_suspended) {
            todayTasks.push(t);
          } else {
            overdueActive.push(t);
          }
        } else if (diff === 0) {
          todayTasks.push(t);
        } else if (diff <= 6) {
          weekTasks.push(t);
        } else {
          laterTasks.push(t);
        }
      }

      const cols: ColumnDef[] = [
        {
          id: 'd_today',
          label: overdueActive.length > 0 ? '今天 · 含逾期' : '今天',
          shortLabel: '今天',
          dotColor: overdueActive.length > 0 ? 'var(--signal-danger)' : 'var(--signal-warning)',
          overdueCount: overdueActive.length,
          tasks: [...overdueActive, ...todayTasks],
          canQuickAdd: true,
        },
        {
          id: 'd_week',
          label: '本周',
          shortLabel: '本周',
          dotColor: 'var(--signal-info)',
          tasks: weekTasks,
          canQuickAdd: true,
        },
        {
          id: 'd_later',
          label: '更晚',
          shortLabel: '更晚',
          dotColor: 'var(--accent-ink)',
          tasks: laterTasks,
          canQuickAdd: true,
        },
        {
          id: 'd_none',
          label: '无日期',
          shortLabel: '无日期',
          dotColor: 'var(--ink-tertiary)',
          tasks: noDateTasks,
          canQuickAdd: true,
        },
      ];

      if (pastDoneTasks.length > 0) {
        cols.push({
          id: 'd_past_done',
          label: '过往完成',
          shortLabel: '过往完成',
          dotColor: 'var(--signal-success)',
          tasks: pastDoneTasks,
          canQuickAdd: false,
        });
      }

      return cols;
    }

    if (groupBy === 'status') {
      const activeTasks = topLevel.filter((t) => !t.is_completed && !t.is_suspended && !t.is_abandoned);
      const suspendedTasks = topLevel.filter((t) => t.is_suspended && !t.is_completed && !t.is_abandoned);
      const completedTasks = topLevel.filter((t) => t.is_completed && !t.is_abandoned);
      const abandonedTasks = topLevel.filter((t) => t.is_abandoned);

      const cols: ColumnDef[] = [
        { id: 's_active', label: '进行中', shortLabel: '进行中', dotColor: 'var(--signal-info)', tasks: activeTasks, canQuickAdd: true },
        { id: 's_suspended', label: '已挂起', shortLabel: '已挂起', dotColor: 'var(--signal-warning)', tasks: suspendedTasks, canQuickAdd: false },
        { id: 's_completed', label: '已完成', shortLabel: '已完成', dotColor: 'var(--signal-success)', tasks: completedTasks, canQuickAdd: false },
      ];
      if (abandonedTasks.length > 0) {
        cols.push({ id: 's_abandoned', label: '已放弃', shortLabel: '已放弃', dotColor: 'var(--signal-danger)', tasks: abandonedTasks, canQuickAdd: false });
      }
      return cols;
    }

    if (groupBy === 'priority') {
      const names: Record<number, string> = { 4: '最高', 3: '高', 2: '中', 1: '低', 0: '无' };
      return PRIORITY_GROUPS.map((p) => ({
        id: `p${p}`,
        label: names[p],
        shortLabel: names[p],
        dotColor: PRIORITY_CSS_VAR[p],
        tasks: topLevel.filter((t) => t.priority === p),
        canQuickAdd: true,
      }));
    }

    const tagCols: ColumnDef[] = (tags || []).map((tag) => ({
      id: `tag_${tag.id}`,
      label: tag.name,
      shortLabel: tag.name,
      dotColor: tag.color,
      tasks: topLevel.filter((t) => (t.tag_ids || []).includes(tag.id)),
      canQuickAdd: true,
    }));
    const untagged: ColumnDef = {
      id: 'untagged',
      label: '无标签',
      shortLabel: '无标签',
      dotColor: 'var(--ink-tertiary)',
      tasks: topLevel.filter((t) => !t.tag_ids || t.tag_ids.length === 0),
      canQuickAdd: true,
    };
    return [...tagCols, untagged];
  }, [topLevel, groupBy, tags, today]);

  // 多标签兜底：标签列总数 > 8 时，将 0 任务的空标签收拢进末尾一条「空标签」折页，保底不挤压展开列
  const columns = useMemo((): ColumnDef[] => {
    if (groupBy !== 'tag' || rawColumns.length <= MAX_UNGROUPED_TAG_COLS) {
      return rawColumns;
    }
    const emptyTagCols = rawColumns.filter((c) => c.id.startsWith('tag_') && c.tasks.length === 0);
    if (emptyTagCols.length < 2) {
      return rawColumns;
    }
    const emptyIds = new Set(emptyTagCols.map((c) => c.id));
    const kept = rawColumns.filter((c) => !emptyIds.has(c.id));
    kept.push({
      id: EMPTY_TAGS_GROUP_ID,
      label: `空标签 (${emptyTagCols.length})`,
      shortLabel: '空标签',
      dotColor: 'var(--ink-tertiary)',
      tasks: [],
      canQuickAdd: false,
      groupedEmptyTags: emptyTagCols,
    });
    return kept;
  }, [groupBy, rawColumns]);

  // 派生当前固定列（双卷对照）与当前展开列
  const resolvedPinnedId = useMemo(() => {
    if (columns.length <= 1) return null;
    const candidate = pinnedColByGroup[groupBy] || null;
    if (candidate && columns.some((c) => c.id === candidate && !c.groupedEmptyTags)) {
      return candidate;
    }
    return null;
  }, [columns, groupBy, pinnedColByGroup]);

  const resolvedActiveId = useMemo(() => {
    if (columns.length === 0) return null;
    if (addingColId) {
      if (columns.some((c) => c.id === addingColId)) return addingColId;
      if (columns.some((c) => c.groupedEmptyTags?.some((t) => t.id === addingColId))) {
        return EMPTY_TAGS_GROUP_ID;
      }
    }
    const stored = activeColByGroup[groupBy];
    if (stored) {
      if (columns.some((c) => c.id === stored)) return stored;
      if (columns.some((c) => c.groupedEmptyTags?.some((t) => t.id === stored))) {
        return EMPTY_TAGS_GROUP_ID;
      }
    }
    if (groupBy === 'date' && (taskStatusFilter === 'completed' || taskStatusFilter === 'abandoned')) {
      const pastDone = columns.find((c) => c.id === 'd_past_done' && c.tasks.length > 0);
      if (pastDone) return pastDone.id;
    }
    const firstNonEmpty = columns.find((c) => c.tasks.length > 0 && c.id !== 'd_past_done')
      || columns.find((c) => c.tasks.length > 0);
    return (firstNonEmpty || columns[0]).id;
  }, [activeColByGroup, addingColId, columns, groupBy, taskStatusFilter]);

  const expandedIds = useMemo(() => {
    const set = new Set<string>();
    if (resolvedActiveId) set.add(resolvedActiveId);
    if (resolvedPinnedId) set.add(resolvedPinnedId);
    return set;
  }, [resolvedActiveId, resolvedPinnedId]);

  const foldedCount = Math.max(0, columns.length - expandedIds.size);
  const spineWidth = foldedCount >= 7 ? 44 : 52;
  const expandedCount = Math.max(1, expandedIds.size);
  const gapTotal = Math.max(0, columns.length - 1) * 8;
  const expandedWidth = Math.max(260, (containerWidth - gapTotal - foldedCount * spineWidth) / expandedCount);
  const innerGridCols: 1 | 2 | 3 = expandedWidth >= 760 ? 3 : expandedWidth >= 480 ? 2 : 1;

  const pinnedColumn = useMemo(
    () => (resolvedPinnedId ? columns.find((c) => c.id === resolvedPinnedId) || null : null),
    [columns, resolvedPinnedId],
  );

  const cancelHoverDwell = useCallback(() => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setHoverChargingColId(null);
  }, []);

  const cancelDragSpring = useCallback(() => {
    if (springTimerRef.current) {
      clearTimeout(springTimerRef.current);
      springTimerRef.current = null;
    }
    springTargetRef.current = null;
    setSpringChargingColId(null);
  }, []);

  const openColumn = useCallback((colId: string, fromHover = false) => {
    cancelHoverDwell();
    if (colId === resolvedPinnedId) return;
    setActiveColByGroup((prev) => ({ ...prev, [groupBy]: colId }));
    setAddingColId(null);
    if (fromHover) {
      hoverCooldownUntilRef.current = Date.now() + HOVER_COOLDOWN_MS;
    }
  }, [cancelHoverDwell, groupBy, resolvedPinnedId]);

  const handleTogglePin = useCallback((colId: string) => {
    cancelHoverDwell();
    if (resolvedPinnedId === colId) {
      setPinnedColByGroup((prev) => ({ ...prev, [groupBy]: null }));
      setActiveColByGroup((prev) => ({ ...prev, [groupBy]: colId }));
      return;
    }
    setPinnedColByGroup((prev) => ({ ...prev, [groupBy]: colId }));
    if (resolvedActiveId === colId && columns.length > 1) {
      const idx = columns.findIndex((c) => c.id === colId);
      const neighbor = columns[idx + 1] || columns[idx - 1];
      if (neighbor) {
        setActiveColByGroup((prev) => ({ ...prev, [groupBy]: neighbor.id }));
      }
    }
  }, [cancelHoverDwell, columns, groupBy, resolvedActiveId, resolvedPinnedId]);

  const handleToggleHoverExpand = useCallback(() => {
    cancelHoverDwell();
    setHoverExpand((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HOVER_EXPAND_STORAGE_KEY, next ? '1' : '0');
      } catch { /* ignore */ }
      return next;
    });
  }, [cancelHoverDwell]);

  const handleSpineHoverStart = useCallback((colId: string) => {
    if (!hoverExpand || activeDrag) return;
    if (Date.now() < hoverCooldownUntilRef.current) return;
    cancelHoverDwell();
    setHoverChargingColId(colId);
    hoverTimerRef.current = setTimeout(() => {
      hoverTimerRef.current = null;
      setHoverChargingColId(null);
      openColumn(colId, true);
    }, HOVER_DWELL_MS);
  }, [activeDrag, cancelHoverDwell, hoverExpand, openColumn]);

  // 键盘 ← / → 翻阅绘卷（不与输入框、详情抽屉、命令面板冲突）
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
      if (selectedTaskId || commandPaletteOpen || addingColId) return;
      const target = e.target as HTMLElement | null;
      if (target && (
        target.tagName === 'INPUT'
        || target.tagName === 'TEXTAREA'
        || target.tagName === 'SELECT'
        || target.isContentEditable
      )) {
        return;
      }
      if (columns.length < 2 || !resolvedActiveId) return;
      const curIdx = columns.findIndex((c) => c.id === resolvedActiveId);
      if (curIdx === -1) return;
      e.preventDefault();
      const delta = e.key === 'ArrowRight' ? 1 : -1;
      let nextIdx = (curIdx + delta + columns.length) % columns.length;
      if (columns[nextIdx].id === resolvedPinnedId && columns.length > 2) {
        nextIdx = (nextIdx + delta + columns.length) % columns.length;
      }
      openColumn(columns[nextIdx].id, false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addingColId, columns, commandPaletteOpen, openColumn, resolvedActiveId, resolvedPinnedId, selectedTaskId]);

  const moveTaskToColumn = useCallback((task: Task, sourceColId: string, targetColId: string) => {
    if (!targetColId || sourceColId === targetColId) return;
    if (targetColId === EMPTY_TAGS_GROUP_ID) {
      openColumn(EMPTY_TAGS_GROUP_ID, false);
      return;
    }

    const targetCol = rawColumns.find((c) => c.id === targetColId);
    let patch: UpdateTaskInput | null = null;
    let undoPatch: UpdateTaskInput | null = null;

    if (groupBy === 'date') {
      const prevDue = task.due_date ?? '';
      if (targetColId === 'd_today') {
        patch = { id: task.id, due_date: withPreservedTime(todayISO(), task.due_date) };
        undoPatch = { id: task.id, due_date: prevDue };
      } else if (targetColId === 'd_week') {
        const tomorrow = format(addDays(new Date(), 1), 'yyyy-MM-dd');
        patch = { id: task.id, due_date: withPreservedTime(tomorrow, task.due_date) };
        undoPatch = { id: task.id, due_date: prevDue };
      } else if (targetColId === 'd_later') {
        const nextWeek = format(addDays(new Date(), 7), 'yyyy-MM-dd');
        patch = { id: task.id, due_date: withPreservedTime(nextWeek, task.due_date) };
        undoPatch = { id: task.id, due_date: prevDue };
      } else if (targetColId === 'd_none') {
        patch = { id: task.id, due_date: '' };
        undoPatch = { id: task.id, due_date: prevDue };
      } else if (targetColId === 'd_past_done') {
        patch = { id: task.id, is_completed: true, is_suspended: false, is_abandoned: false };
        undoPatch = {
          id: task.id,
          is_completed: task.is_completed,
          is_suspended: task.is_suspended,
          is_abandoned: task.is_abandoned,
        };
      }
    } else if (groupBy === 'status') {
      undoPatch = {
        id: task.id,
        is_completed: task.is_completed,
        is_suspended: task.is_suspended,
        is_abandoned: task.is_abandoned,
      };
      if (targetColId === 's_active') {
        patch = { id: task.id, is_completed: false, is_suspended: false, is_abandoned: false };
      } else if (targetColId === 's_suspended') {
        patch = { id: task.id, is_completed: false, is_suspended: true, is_abandoned: false };
      } else if (targetColId === 's_completed') {
        patch = { id: task.id, is_completed: true, is_suspended: false, is_abandoned: false };
      } else if (targetColId === 's_abandoned') {
        patch = { id: task.id, is_completed: false, is_suspended: false, is_abandoned: true };
      }
    } else if (groupBy === 'priority') {
      const priority = parseInt(targetColId.replace('p', ''), 10);
      if (!Number.isNaN(priority) && priority !== task.priority) {
        patch = { id: task.id, priority };
        undoPatch = { id: task.id, priority: task.priority };
      }
    } else if (groupBy === 'tag') {
      const prevTags = task.tag_ids || [];
      if (targetColId === 'untagged') {
        if (prevTags.length > 0) {
          patch = { id: task.id, tag_ids: [] };
          undoPatch = { id: task.id, tag_ids: prevTags };
        }
      } else if (targetColId.startsWith('tag_')) {
        const toTagId = targetColId.slice(4);
        const fromTagId = sourceColId.startsWith('tag_') ? sourceColId.slice(4) : null;
        const withoutSource = fromTagId ? prevTags.filter((id) => id !== fromTagId) : [...prevTags];
        const next = withoutSource.includes(toTagId) ? withoutSource : [...withoutSource, toTagId];
        patch = { id: task.id, tag_ids: next };
        undoPatch = { id: task.id, tag_ids: prevTags };
      }
    }

    if (!patch) return;
    updateTask.mutate(patch);

    if (targetCol && undoPatch) {
      const revert = undoPatch;
      toast.success(() => (
        <span className="inline-flex items-center gap-2">
          <span>已移至「{targetCol.shortLabel}」</span>
          <button
            type="button"
            onClick={() => {
              updateTask.mutate(revert);
              toast.dismiss();
            }}
            className="font-semibold underline underline-offset-2 text-xs"
          >
            撤销
          </button>
        </span>
      ), { duration: 5000 });
    }
  }, [groupBy, openColumn, rawColumns, updateTask]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const handleDragStart = useCallback((event: DragStartEvent) => {
    cancelHoverDwell();
    cancelDragSpring();
    const task = event.active.data.current?.task as Task | undefined;
    const sourceColId = String(event.active.data.current?.columnId || '');
    const width = event.active.rect.current.initial?.width || undefined;
    if (task) {
      setActiveDrag({
        task,
        sourceColId,
        width,
        hints: getCardDisplayHints(groupBy, sourceColId),
      });
    }
  }, [cancelDragSpring, cancelHoverDwell, groupBy]);

  // 拖拽悬停在折叠书脊上 500ms 自动弹簧展开（类似 macOS Spring-Loaded Folders）
  const handleDragOver = useCallback((event: DragOverEvent) => {
    const { active, over } = event;
    if (!over) {
      cancelDragSpring();
      return;
    }
    const sourceColId = String(active.data.current?.columnId || '');
    const targetColId = String(over.data.current?.columnId || over.id);
    const isFoldedTarget = columns.some((c) => c.id === targetColId) && !expandedIds.has(targetColId);

    if (isFoldedTarget && targetColId !== sourceColId) {
      if (springTargetRef.current !== targetColId) {
        cancelDragSpring();
        springTargetRef.current = targetColId;
        setSpringChargingColId(targetColId);
        springTimerRef.current = setTimeout(() => {
          springTimerRef.current = null;
          springTargetRef.current = null;
          setSpringChargingColId(null);
          openColumn(targetColId, true);
        }, DRAG_SPRING_MS);
      }
    } else {
      cancelDragSpring();
    }
  }, [cancelDragSpring, columns, expandedIds, openColumn]);

  const handleDragCancel = useCallback(() => {
    cancelDragSpring();
    setActiveDrag(null);
  }, [cancelDragSpring]);

  const handleDragEnd = useCallback((event: DragEndEvent) => {
    cancelDragSpring();
    setActiveDrag(null);
    const { active, over } = event;
    if (!over) return;

    const task = active.data.current?.task as Task | undefined;
    if (!task) return;

    const sourceColId = String(active.data.current?.columnId || '');
    const targetColId = String(over.data.current?.columnId || over.id);
    if (!targetColId) return;

    // 同列内拖拽：手动排序模式下调整顺序，其它排序模式下不做属性改动
    if (sourceColId && sourceColId === targetColId) {
      if (sortMode === 'manual' && over.data.current?.task && active.id !== over.id) {
        const col = columns.find((c) => c.id === sourceColId);
        if (!col) return;
        const overTask = over.data.current.task as Task;
        const oldIndex = col.tasks.findIndex((t) => t.id === task.id);
        const newIndex = col.tasks.findIndex((t) => t.id === overTask.id);
        if (oldIndex === -1 || newIndex === -1 || oldIndex === newIndex) return;

        const reorderedCol = arrayMove(col.tasks, oldIndex, newIndex);
        const merged = mergeVisibleTaskOrder(reorderScope || topLevel, reorderedCol);
        reorderTasks.mutate(
          merged.map((t, idx) => ({ id: t.id, sort_order: idx, parent_task_id: t.parent_task_id })),
        );
      }
      return;
    }

    moveTaskToColumn(task, sourceColId, targetColId);
  }, [cancelDragSpring, columns, moveTaskToColumn, reorderScope, reorderTasks, sortMode, topLevel]);

  const handleSubmitInlineAdd = useCallback((col: ColumnDef) => {
    const title = newTitle.trim();
    if (!title) {
      setAddingColId(null);
      setNewTitle('');
      return;
    }

    const defaults: Partial<CreateTaskInput> = {
      ...createDefaults,
    };

    if (groupBy === 'date') {
      if (col.id === 'd_today') defaults.due_date = todayISO();
      else if (col.id === 'd_week') defaults.due_date = format(addDays(new Date(), 1), 'yyyy-MM-dd');
      else if (col.id === 'd_later') defaults.due_date = format(addDays(new Date(), 7), 'yyyy-MM-dd');
      else if (col.id === 'd_none') delete defaults.due_date;
    } else if (groupBy === 'priority') {
      const priority = parseInt(col.id.replace('p', ''), 10);
      if (!Number.isNaN(priority)) defaults.priority = priority;
    } else if (groupBy === 'tag') {
      if (col.id === 'untagged') {
        defaults.tag_ids = [];
      } else if (col.id.startsWith('tag_')) {
        const colTagId = col.id.slice(4);
        const baseTags = createDefaults?.tag_ids || [];
        defaults.tag_ids = baseTags.includes(colTagId) ? baseTags : [...baseTags, colTagId];
      }
    }

    submitInlineNlpTask(createTask, title, {
      baseDate: defaults.due_date,
      existingTags: tags ?? [],
      defaults,
    });
    setActiveColByGroup((prev) => ({ ...prev, [groupBy]: col.id }));
    setAddingColId(null);
    setNewTitle('');
  }, [createDefaults, createTask, groupBy, newTitle, tags]);

  return (
    <div className="h-full flex flex-col">
      <div className="shrink-0 flex items-center justify-between gap-2 mb-3 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          {pinnedColumn && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[var(--accent-soft)] text-[var(--accent-ink)] text-[11.5px] font-medium">
              <Pin size={11} strokeWidth={2} className="fill-current shrink-0" />
              <span className="truncate">双卷对照 · 已固定「{pinnedColumn.shortLabel}」</span>
              <button
                type="button"
                onClick={() => handleTogglePin(pinnedColumn.id)}
                className="ml-0.5 underline underline-offset-2 hover:opacity-80 cursor-pointer shrink-0"
              >
                恢复单卷
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <button
            type="button"
            onClick={handleToggleHoverExpand}
            aria-pressed={hoverExpand}
            title="开启后鼠标停驻在折叠书脊片刻自动展开（默认纯点击，零误触）"
            className={cn(
              'inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11.5px] font-medium border transition-colors duration-150 cursor-pointer',
              hoverExpand
                ? 'border-[var(--line-strong)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-[var(--card-shadow)]'
                : 'border-transparent text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
            )}
          >
            <Wind size={12} strokeWidth={1.8} />
            悬停展开
          </button>

          <div role="group" aria-label="看板分组" className="inline-flex items-center gap-0.5 bg-[var(--surface-recessed)] rounded-lg p-0.5">
            {([
              ['date', '日期'],
              ['status', '状态'],
              ['priority', '优先级'],
              ['tag', '标签'],
            ] as [KanbanGroupBy, string][]).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  cancelHoverDwell();
                  cancelDragSpring();
                  setGroupBy(k);
                  setAddingColId(null);
                }}
                aria-pressed={groupBy === k}
                className={cn(
                  'px-2.5 py-1 text-[12px] font-medium rounded-md transition-colors duration-150 cursor-pointer',
                  groupBy === k
                    ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-[var(--card-shadow)]'
                    : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={kanbanCollisionDetection}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragCancel={handleDragCancel}
        onDragEnd={handleDragEnd}
      >
        <div ref={trackRef} className="flex-1 flex gap-2 overflow-hidden pb-4 min-h-0">
          {columns.map((col) => {
            const expanded = expandedIds.has(col.id);
            const pinned = resolvedPinnedId === col.id;
            const quickMoveTargets: BoardQuickMoveTarget[] = rawColumns
              .filter((c) => c.id !== col.id)
              .map((c) => ({
                id: c.id,
                label: c.label,
                dotColor: c.dotColor,
                count: c.tasks.length,
              }));
            const chargeMode: 'hover' | 'drag' | null =
              springChargingColId === col.id
                ? 'drag'
                : hoverChargingColId === col.id
                  ? 'hover'
                  : null;

            return (
              <KanbanAccordionColumn
                key={col.id}
                column={col}
                groupBy={groupBy}
                expanded={expanded}
                pinned={pinned}
                canPin={columns.length > 1}
                spineWidth={spineWidth}
                innerGridCols={innerGridCols}
                isDraggingAny={!!activeDrag}
                chargeMode={chargeMode}
                sortableEnabled={sortMode === 'manual'}
                addingColId={addingColId}
                newTitle={newTitle}
                quickMoveTargets={quickMoveTargets}
                onNewTitleChange={setNewTitle}
                onStartAdd={(targetId) => {
                  setAddingColId(targetId);
                  setNewTitle('');
                }}
                onCancelAdd={() => { setAddingColId(null); setNewTitle(''); }}
                onSubmitAdd={handleSubmitInlineAdd}
                onOpen={() => openColumn(col.id, false)}
                onTogglePin={() => handleTogglePin(col.id)}
                onHoverStart={() => handleSpineHoverStart(col.id)}
                onHoverEnd={cancelHoverDwell}
                onQuickMoveTask={moveTaskToColumn}
              />
            );
          })}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeDrag ? (
            <div
              className="opacity-95 scale-[1.02] shadow-[var(--card-shadow-expanded)] rounded-lg cursor-grabbing [&_*]:!cursor-grabbing"
              style={{ width: activeDrag.width }}
            >
              <BoardTaskCard
                task={activeDrag.task}
                testId="kanban-card"
                hidePriority={activeDrag.hints.hidePriority}
                hideTagId={activeDrag.hints.hideTagId}
                compactTodayDate={activeDrag.hints.compactTodayDate}
                highlightOverdueBorder={activeDrag.hints.highlightOverdueBorder}
                disableContextMenu
              />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
