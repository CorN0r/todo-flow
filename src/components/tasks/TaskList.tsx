import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Collision,
  type CollisionDetection,
  type DragEndEvent,
  type DragMoveEvent,
  type DragOverEvent,
  type DragStartEvent,
  type Modifier,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  type SortingStrategy,
} from '@dnd-kit/sortable';
import { getEventCoordinates } from '@dnd-kit/utilities';
import {
  Calendar,
  Flag,
  ListChecks,
  PauseCircle,
  Pin,
  Sparkles,
  Sun,
  XCircle,
} from 'lucide-react';
import { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { formatDate, isOverdue, todayISO } from '../../lib/date';
import {
  computeCompactOverlayOffsetY,
  resolveKeyboardInsertionSlot,
  resolveVerticalInsertionSlot,
  slotIndexToTargetIndex,
  type VerticalItemRect,
} from '../../lib/listDragInsertion';
import { priorityColors } from '../../lib/priority';
import { getSubtaskProgress } from '../../lib/subtask';
import { mergeVisibleTaskOrder } from '../../lib/taskOrder';
import { useReorderTasks } from '../../hooks/useTasks';
import { useUIStore } from '../../stores/uiStore';
import type { Task } from '../../types/task';
import { TaskCard } from './TaskCard';
import { HideMyDayBadgeContext } from './taskCardContext';

// Static list strategy: items stay completely stationary during drag so tall
// expanded subtask cards never jump, jitter, or trigger scale distortion.
const staticListSortingStrategy: SortingStrategy = () => null;

const DND_MEASURING = {
  droppable: {
    strategy: MeasuringStrategy.Always,
  },
};

function extractSlotIndex(collisions: readonly Collision[] | null | undefined): number | null {
  const raw = collisions?.[0]?.data?.slotIndex;
  return typeof raw === 'number' ? raw : null;
}

function InsertionIndicator({ position }: { position: 'top' | 'bottom' }) {
  return (
    <div
      data-testid={`task-drop-indicator-${position}`}
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute left-0 right-0 z-20 flex items-center',
        position === 'top' ? '-top-[4px]' : '-bottom-[4px]',
      )}
    >
      <span className="h-[7px] w-[7px] -ml-[3px] rounded-full border-[1.75px] border-[var(--accent-ink)] bg-[var(--surface-overlay-solid)] shrink-0" />
      <span className="h-[2px] flex-1 rounded-full bg-[var(--accent-ink)]" />
    </div>
  );
}

function TaskDragOverlayCard({
  task,
  width,
}: {
  task: Task;
  width: number | undefined;
}) {
  const hideMyDayBadge = useContext(HideMyDayBadgeContext);
  const isSuspended = task.is_suspended;
  const isAbandoned = task.is_abandoned;
  const overdue = !isSuspended && !isAbandoned && isOverdue(task.due_date);
  const subtaskProgress = useMemo(
    () => getSubtaskProgress(task.children, task.children_count),
    [task.children, task.children_count],
  );
  const hasSubtasks = subtaskProgress.rawTotal > 0;

  return (
    <div
      data-testid="task-drag-overlay"
      className="relative pointer-events-none select-none cursor-grabbing"
      style={width ? { width } : undefined}
    >
      {hasSubtasks && (
        <div
          data-testid="task-drag-overlay-stack"
          aria-hidden="true"
          className="absolute inset-x-2 -bottom-[5px] h-3 rounded-b-[10px] border border-t-0 border-[var(--line-subtle)] bg-[var(--surface-recessed)] opacity-90"
        />
      )}
      <div
        className={cn(
          'relative flex items-center gap-3 rounded-[10px] px-3.5 py-2.5 border border-[var(--line-strong)] bg-[var(--surface-overlay-solid)] shadow-[var(--card-shadow-expanded)] opacity-[0.97]',
          (task.is_completed || isSuspended || isAbandoned) && 'opacity-80',
        )}
      >
        {isSuspended ? (
          <span className="flex items-center justify-center shrink-0 text-[var(--ink-tertiary)]">
            <PauseCircle size={18} strokeWidth={1.6} />
          </span>
        ) : isAbandoned ? (
          <span className="flex items-center justify-center shrink-0 text-[var(--signal-danger)] opacity-80">
            <XCircle size={18} strokeWidth={1.6} />
          </span>
        ) : (
          <span
            className={cn(
              'w-[18px] h-[18px] rounded-full border-[1.5px] flex items-center justify-center shrink-0',
              task.is_completed
                ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
                : overdue
                  ? 'border-[var(--signal-danger)] bg-[var(--overdue-check-bg)]'
                  : 'border-[var(--line-strong)]',
            )}
          >
            {task.is_completed && (
              <svg width="10" height="10" viewBox="0 0 12 12" fill="none">
                <path
                  d="M2.5 6L5 8.5L9.5 3.5"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            )}
          </span>
        )}

        <div className="flex-1 min-w-0 flex items-center gap-2">
          <span
            className={cn(
              'text-[14px] leading-[1.45] font-medium truncate',
              isAbandoned && 'line-through text-[var(--ink-tertiary)]',
              isSuspended && 'text-[var(--ink-tertiary)] italic',
              task.is_completed && !isAbandoned && 'line-through text-[var(--ink-tertiary)] font-normal',
              !task.is_completed && !isSuspended && !isAbandoned && 'text-[var(--ink-primary)]',
            )}
          >
            {task.title}
          </span>
          {task.is_pinned && (
            <Pin size={11.5} strokeWidth={1.75} className="text-[var(--ink-tertiary)] shrink-0" />
          )}
          {task.source === 'agent' && (
            <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded text-[10px] font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)] shrink-0">
              <Sparkles size={10} strokeWidth={2} />
              AI
            </span>
          )}
          {hasSubtasks && (
            <span
              data-testid="task-drag-overlay-subtask-badge"
              className={cn(
                'inline-flex items-center gap-1 px-1.5 py-[1px] rounded-md text-[11px] font-medium tabular-nums shrink-0',
                subtaskProgress.allDone
                  ? 'bg-[var(--signal-success-soft)] text-[var(--signal-success)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent-ink)]',
              )}
            >
              <ListChecks size={11} strokeWidth={1.9} />
              {subtaskProgress.label}
            </span>
          )}
        </div>

        {((!hideMyDayBadge && task.my_day_date === todayISO()) || task.priority > 0 || task.due_date) && (
          <div className="flex items-center gap-2.5 shrink-0">
            {!hideMyDayBadge && task.my_day_date === todayISO() && (
              <span className="text-[var(--signal-warning)] opacity-85 shrink-0">
                <Sun size={13} strokeWidth={1.75} />
              </span>
            )}
            {task.due_date && (
              <span
                className={cn(
                  'text-[11.5px] tabular-nums inline-flex items-center gap-1 shrink-0',
                  overdue && !task.is_completed
                    ? 'px-2 py-0.5 rounded-md bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] font-medium'
                    : 'text-[var(--ink-tertiary)]',
                )}
              >
                <Calendar size={11} strokeWidth={1.8} className="opacity-80 shrink-0" />
                {formatDate(task.due_date)}
              </span>
            )}
            {task.priority > 0 && (
              <span
                className={cn(
                  'w-4 flex items-center justify-center shrink-0 text-sm',
                  priorityColors[task.priority],
                )}
              >
                <Flag size={12.5} strokeWidth={1.75} />
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function SortableTaskRow({
  task,
  parentTitle,
  sortableEnabled,
  showTopIndicator,
  showBottomIndicator,
}: {
  task: Task;
  parentTitle?: string;
  sortableEnabled: boolean;
  showTopIndicator: boolean;
  showBottomIndicator: boolean;
}) {
  const [isEditing, setIsEditing] = useState(false);
  const dragDisabled = !sortableEnabled || task.parent_task_id !== null || isEditing;

  const { attributes, listeners, setNodeRef, isDragging } = useSortable({
    id: task.id,
    disabled: dragDisabled,
  });

  const handleEditingChange = useCallback((editing: boolean) => {
    setIsEditing(editing);
  }, []);

  return (
    <div
      ref={setNodeRef}
      {...(dragDisabled ? {} : attributes)}
      {...(dragDisabled ? {} : listeners)}
      data-dragging={isDragging ? 'true' : undefined}
      className={cn(
        'relative',
        dragDisabled ? 'cursor-default' : 'cursor-grab active:cursor-grabbing [&_button]:cursor-pointer',
        isDragging && 'opacity-35 transition-opacity duration-150',
      )}
    >
      {showTopIndicator && <InsertionIndicator position="top" />}
      <TaskCard task={task} onEditingChange={handleEditingChange} parentTitle={parentTitle} />
      {showBottomIndicator && <InsertionIndicator position="bottom" />}
    </div>
  );
}

export function TaskList({
  tasks,
  reorderScope = tasks,
  parentTitleMap,
}: {
  tasks: Task[];
  reorderScope?: Task[];
  treeMode?: boolean;
  parentTitleMap?: ReadonlyMap<string, string>;
}) {
  const reorderTasks = useReorderTasks();
  const sortMode = useUIStore((s) => s.sortMode) ?? 'manual';
  const selectionMode = useUIStore((s) => s.selectionMode) ?? false;
  const sortableEnabled = sortMode === 'manual' && !selectionMode;

  const [optimisticOrder, setOptimisticOrder] = useState<{
    sourceTasks: Task[];
    orderedIds: string[];
  } | null>(null);

  const [activeDrag, setActiveDrag] = useState<{
    task: Task;
    width: number | undefined;
    grabOffsetY: number;
  } | null>(null);

  const [insertionSlot, setInsertionSlot] = useState<number | null>(null);
  const insertionSlotRef = useRef<number | null>(null);

  const displayTasks = useMemo(() => {
    if (!optimisticOrder || optimisticOrder.sourceTasks !== tasks) return tasks;
    const byId = new Map(tasks.map((t) => [t.id, t]));
    const reordered = optimisticOrder.orderedIds
      .map((id) => byId.get(id))
      .filter((t): t is Task => Boolean(t));
    return reordered.length === tasks.length ? reordered : tasks;
  }, [tasks, optimisticOrder]);

  useEffect(() => {
    if (!activeDrag) return;
    const previousCursor = document.body.style.cursor;
    document.body.style.cursor = 'grabbing';
    return () => {
      document.body.style.cursor = previousCursor;
    };
  }, [activeDrag]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const syncInsertionSlot = useCallback((nextSlot: number | null) => {
    if (insertionSlotRef.current !== nextSlot) {
      insertionSlotRef.current = nextSlot;
      setInsertionSlot(nextSlot);
    }
  }, []);

  const collisionDetection = useCallback<CollisionDetection>(
    (args) => {
      const activeId = String(args.active.id);
      const activeListIndex = displayTasks.findIndex((t) => t.id === activeId);
      if (activeListIndex === -1) return [];

      // Keyboard drag (pointerCoordinates is null): use closestCenter + index order.
      if (!args.pointerCoordinates) {
        const fallback = closestCenter(args);
        const overId = fallback[0]?.id ? String(fallback[0].id) : null;
        if (!overId) return [];
        const overListIndex = displayTasks.findIndex((t) => t.id === overId);
        const slot = resolveKeyboardInsertionSlot(activeListIndex, overListIndex, displayTasks.length);
        if (slot === null) return [];
        return [{ id: overId, data: { slotIndex: slot } }];
      }

      const orderedRects: (VerticalItemRect & { listIndex: number })[] = [];
      let enabledActiveIndex = -1;
      for (let i = 0; i < displayTasks.length; i += 1) {
        const taskId = displayTasks[i].id;
        const rect = args.droppableRects.get(taskId);
        if (!rect) continue;
        if (taskId === activeId) {
          enabledActiveIndex = orderedRects.length;
        }
        orderedRects.push({
          id: taskId,
          top: rect.top,
          bottom: rect.bottom,
          height: rect.height,
          left: rect.left,
          right: rect.right,
          listIndex: i,
        });
      }

      if (enabledActiveIndex === -1) return [];

      const enabledSlot = resolveVerticalInsertionSlot({
        pointerX: args.pointerCoordinates.x,
        pointerY: args.pointerCoordinates.y,
        rects: orderedRects,
        activeIndex: enabledActiveIndex,
      });

      if (enabledSlot === null) return [];

      const listSlot =
        enabledSlot < orderedRects.length
          ? orderedRects[enabledSlot].listIndex
          : orderedRects[orderedRects.length - 1].listIndex + 1;

      if (listSlot === activeListIndex || listSlot === activeListIndex + 1) return [];

      const targetRow = orderedRects[Math.min(enabledSlot, orderedRects.length - 1)];
      return [{ id: targetRow.id, data: { slotIndex: listSlot } }];
    },
    [displayTasks],
  );

  const overlayModifiers = useMemo<Modifier[]>(() => {
    const offsetY = activeDrag?.grabOffsetY ?? 0;
    if (!offsetY) return [];
    return [
      ({ transform }) => ({
        ...transform,
        y: transform.y + offsetY,
      }),
    ];
  }, [activeDrag?.grabOffsetY]);

  const handleDragStart = (event: DragStartEvent) => {
    const activeId = String(event.active.id);
    const task = displayTasks.find((t) => t.id === activeId);
    if (!task) return;
    const initialRect = event.active.rect.current.initial;
    const pointer = event.activatorEvent ? getEventCoordinates(event.activatorEvent) : null;
    const grabOffsetY = computeCompactOverlayOffsetY(
      pointer?.y ?? null,
      initialRect?.top ?? null,
    );
    setActiveDrag({
      task,
      width: initialRect?.width || undefined,
      grabOffsetY,
    });
    syncInsertionSlot(null);
  };

  const handleDragMove = (event: DragMoveEvent) => {
    syncInsertionSlot(extractSlotIndex(event.collisions));
  };

  const handleDragOver = (event: DragOverEvent) => {
    syncInsertionSlot(extractSlotIndex(event.collisions));
  };

  const handleDragCancel = () => {
    setActiveDrag(null);
    syncInsertionSlot(null);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over, collisions } = event;
    const activeId = String(active.id);
    const oldIndex = displayTasks.findIndex((t) => t.id === activeId);

    setActiveDrag(null);
    syncInsertionSlot(null);

    if (oldIndex === -1) return;

    let newIndex: number | null;
    if (collisions !== undefined) {
      const slot = extractSlotIndex(collisions);
      newIndex = slotIndexToTargetIndex(oldIndex, slot, displayTasks.length);
    } else if (over && over.id !== active.id) {
      const fallbackIdx = displayTasks.findIndex((t) => t.id === over.id);
      newIndex = fallbackIdx === -1 ? null : fallbackIdx;
    } else {
      newIndex = null;
    }

    if (newIndex === null || newIndex === oldIndex) return;

    const reordered = arrayMove(displayTasks, oldIndex, newIndex);
    setOptimisticOrder({
      sourceTasks: tasks,
      orderedIds: reordered.map((t) => t.id),
    });

    const mergedOrder = mergeVisibleTaskOrder(reorderScope, reordered);
    const items = mergedOrder.map((t, i) => ({
      id: t.id,
      sort_order: i,
      parent_task_id: t.parent_task_id,
    }));
    reorderTasks.mutate(items, {
      onError: () => setOptimisticOrder(null),
    });
  };

  return (
    <DndContext
      sensors={sensors}
      measuring={DND_MEASURING}
      collisionDetection={collisionDetection}
      onDragStart={handleDragStart}
      onDragMove={handleDragMove}
      onDragOver={handleDragOver}
      onDragCancel={handleDragCancel}
      onDragEnd={handleDragEnd}
    >
      <SortableContext
        items={displayTasks.map((t) => t.id)}
        strategy={staticListSortingStrategy}
      >
        <div className="flex flex-col gap-1.5">
          {displayTasks.map((task, index) => (
            <SortableTaskRow
              key={task.id}
              task={task}
              sortableEnabled={sortableEnabled}
              showTopIndicator={insertionSlot === index}
              showBottomIndicator={
                index === displayTasks.length - 1 && insertionSlot === displayTasks.length
              }
              parentTitle={task.parent_task_id ? parentTitleMap?.get(task.parent_task_id) : undefined}
            />
          ))}
        </div>
      </SortableContext>
      <DragOverlay dropAnimation={null} adjustScale={false} modifiers={overlayModifiers}>
        {activeDrag ? (
          <TaskDragOverlayCard task={activeDrag.task} width={activeDrag.width} />
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
