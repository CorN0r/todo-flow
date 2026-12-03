import { useMemo, useState } from 'react';
import { Zap } from 'lucide-react';
import { toast } from 'sonner';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { useUpdateTask } from '../../hooks/useTasks';
import { useUIStore, type MatrixUrgentDays } from '../../stores/uiStore';
import { EmptyState } from '../shared/EmptyState';
import { BoardTaskCard } from './BoardTaskCard';
import { sortTasks } from '../../lib/sortTasks';
import { addDays, diffCalendarDays, format, formatDate, todayISO, withPreservedTime } from '../../lib/date';
import { cn } from '../../lib/cn';
import type { Task, UpdateTaskInput } from '../../types/task';

interface QuadrantDef {
  code: string;
  title: string;
  subtitle: string;
  dotColor: string;
  urgent: boolean;
  important: boolean;
}

const URGENT_OPTIONS: readonly [MatrixUrgentDays, string][] = [
  [0, '今天'],
  [3, '3天内'],
  [7, '7天内'],
];

function buildQuadrants(urgentDays: MatrixUrgentDays): QuadrantDef[] {
  const windowLabel = urgentDays === 0 ? '今天/逾期' : `${urgentDays}天内`;
  return [
    {
      code: '01',
      title: '立即处理',
      subtitle: `高/紧急 · ${windowLabel}`,
      dotColor: 'var(--priority-4)',
      urgent: true,
      important: true,
    },
    {
      code: '02',
      title: '计划安排',
      subtitle: '高/紧急 · 较充裕',
      dotColor: 'var(--priority-1)',
      urgent: false,
      important: true,
    },
    {
      code: '03',
      title: '顺手处理',
      subtitle: `中及以下 · ${windowLabel}`,
      dotColor: 'var(--priority-3)',
      urgent: true,
      important: false,
    },
    {
      code: '04',
      title: '稍后考虑',
      subtitle: '中及以下 · 较充裕',
      dotColor: 'var(--ink-tertiary)',
      urgent: false,
      important: false,
    },
  ];
}

function bucketMatrixTask(task: Task, urgentDays: MatrixUrgentDays, baseISO = todayISO()): number {
  const diff = diffCalendarDays(task.due_date, baseISO);
  const urgent = diff !== null && diff <= urgentDays;
  const important = task.priority >= 3;

  if (important && urgent) return 0;
  if (important && !urgent) return 1;
  if (!important && urgent) return 2;
  return 3;
}

function DraggableMatrixCard({ task }: { task: Task }) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
    data: { task },
  });

  const style = transform
    ? { transform: CSS.Translate.toString(transform) }
    : undefined;

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      style={style}
      className={cn(isDragging && 'opacity-0', 'cursor-grab [&_*]:!cursor-grab')}
    >
      <BoardTaskCard task={task} testId="matrix-card" />
    </div>
  );
}

function QuadrantColumn({ index, q, tasks }: {
  index: number;
  q: QuadrantDef;
  tasks: Task[];
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `quadrant-${index}` });

  return (
    <div
      ref={setNodeRef}
      data-testid={`matrix-quadrant-${index}`}
      className={cn(
        'rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/55 flex flex-col overflow-hidden h-full transition-colors duration-150 relative',
        isOver && 'border-[var(--line-strong)] bg-[var(--surface-recessed)]',
      )}
    >
      <div className="flex items-center gap-2.5 px-4 py-2.5 border-b border-[var(--line-hairline)] shrink-0">
        <span className="font-mono text-[11px] text-[var(--ink-tertiary)] tabular-nums">{q.code}</span>
        <span className="w-[6px] h-[6px] rounded-full shrink-0" style={{ backgroundColor: q.dotColor }} />
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="text-[13.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)] shrink-0">{q.title}</span>
          <span className="text-[11.5px] text-[var(--ink-tertiary)] truncate">{q.subtitle}</span>
        </div>
        <span className="ml-auto text-[11.5px] font-medium tabular-nums text-[var(--ink-tertiary)]">
          {tasks.length}
        </span>
      </div>

      <div className="flex-1 overflow-y-auto overflow-x-hidden scroll-panel pl-2.5 pr-1 py-2 pb-4 flex flex-col gap-1.5">
        {tasks.length === 0 ? (
          <div className="flex items-center justify-center h-full text-[12px] text-[var(--ink-muted)]">
            拖拽任务到此处
          </div>
        ) : (
          tasks.map((task) => (
            <DraggableMatrixCard key={task.id} task={task} />
          ))
        )}
      </div>
    </div>
  );
}

export function MatrixBoard({ tasks }: { tasks: Task[] }) {
  const updateTask = useUpdateTask();
  const sortMode = useUIStore((s) => s.sortMode);
  const urgentDays = useUIStore((s) => s.matrixUrgentDays);
  const setUrgentDays = useUIStore((s) => s.setMatrixUrgentDays);
  const taskStatusFilter = useUIStore((s) => s.taskStatusFilter);
  const setTaskStatusFilter = useUIStore((s) => s.setTaskStatusFilter);

  const [activeDrag, setActiveDrag] = useState<{ task: Task; width: number | undefined } | null>(null);

  const today = todayISO();
  const quadrants = useMemo(() => buildQuadrants(urgentDays), [urgentDays]);
  const sorted = useMemo(() => sortTasks(tasks, sortMode), [tasks, sortMode]);

  const { buckets, excluded } = useMemo(() => {
    const result: Task[][] = [[], [], [], []];
    const counts = { completed: 0, suspended: 0, abandoned: 0 };

    for (const t of sorted) {
      if (t.parent_task_id) continue;
      if (t.is_abandoned) {
        counts.abandoned += 1;
        continue;
      }
      if (t.is_completed) {
        counts.completed += 1;
        continue;
      }
      if (t.is_suspended) {
        counts.suspended += 1;
        continue;
      }
      result[bucketMatrixTask(t, urgentDays, today)].push(t);
    }

    return { buckets: result, excluded: counts };
  }, [sorted, urgentDays, today]);

  const excludedSummary = useMemo(() => {
    const parts: string[] = [];
    if (excluded.completed > 0) parts.push(`${excluded.completed} 已完成`);
    if (excluded.suspended > 0) parts.push(`${excluded.suspended} 已挂起`);
    if (excluded.abandoned > 0) parts.push(`${excluded.abandoned} 已放弃`);
    return parts.join(' · ');
  }, [excluded]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    const task = event.active.data.current?.task as Task | undefined;
    const width = event.active.rect.current.initial?.width || undefined;
    if (task) setActiveDrag({ task, width });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over) return;

    const taskId = String(active.id);
    const task = (active.data.current?.task as Task | undefined) || tasks.find((t) => t.id === taskId);
    if (!task) return;

    const toQuadrant = parseInt(String(over.id).replace('quadrant-', ''), 10);
    if (Number.isNaN(toQuadrant) || toQuadrant < 0 || toQuadrant > 3) return;

    const fromQuadrant = bucketMatrixTask(task, urgentDays, today);
    if (fromQuadrant === toQuadrant) return;

    const fromQ = quadrants[fromQuadrant];
    const toQ = quadrants[toQuadrant];
    const patch: UpdateTaskInput = { id: task.id };

    if (fromQ.important !== toQ.important) {
      patch.priority = toQ.important ? Math.max(task.priority, 3) : 1;
    }

    let shiftedOutOfUrgent = false;
    if (fromQ.urgent !== toQ.urgent) {
      if (toQ.urgent) {
        patch.due_date = withPreservedTime(today, task.due_date);
      } else {
        const nextDate = format(addDays(new Date(), urgentDays + 1), 'yyyy-MM-dd');
        patch.due_date = withPreservedTime(nextDate, task.due_date);
        shiftedOutOfUrgent = true;
      }
    }

    updateTask.mutate(patch);

    if (shiftedOutOfUrgent && patch.due_date) {
      const prevPriority = task.priority;
      const prevDueDate = task.due_date ?? '';
      const shiftedLabel = formatDate(patch.due_date);
      toast.success(() => (
        <span className="inline-flex items-center gap-2">
          <span>已顺延至 {shiftedLabel}</span>
          <button
            type="button"
            onClick={() => {
              updateTask.mutate({ id: task.id, due_date: '' });
              toast.dismiss();
            }}
            className="font-semibold underline underline-offset-2 text-xs"
          >
            清空日期
          </button>
          <button
            type="button"
            onClick={() => {
              updateTask.mutate({
                id: task.id,
                due_date: prevDueDate,
                ...(patch.priority !== undefined ? { priority: prevPriority } : {}),
              });
              toast.dismiss();
            }}
            className="font-semibold underline underline-offset-2 text-xs"
          >
            撤销
          </button>
        </span>
      ), { duration: 6000 });
    }
  };

  const allEmpty = buckets.every((b) => b.length === 0);
  const isNonActiveStatusFilter =
    taskStatusFilter === 'completed' || taskStatusFilter === 'suspended' || taskStatusFilter === 'abandoned';

  if (allEmpty) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3">
        <EmptyState
          icon={<Zap size={36} strokeWidth={1.4} />}
          title="没有可安排的任务"
          description="四象限只显示进行中的任务（已完成、已挂起、已放弃自动排除）"
        />
        {isNonActiveStatusFilter && (
          <button
            type="button"
            onClick={() => setTaskStatusFilter('active')}
            className="px-3 py-1.5 rounded-lg text-[12.5px] font-medium bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors"
          >
            切换到进行中
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="h-full flex flex-col pb-4">
      <div className="shrink-0 flex items-center justify-between gap-3 mb-3 flex-wrap">
        <div className="text-[11.5px] text-[var(--ink-tertiary)] tabular-nums">
          {excludedSummary ? `已排除：${excludedSummary}` : '仅展示进行中的任务'}
        </div>

        <div className="flex items-center gap-2 ml-auto">
          <span className="text-[11.5px] text-[var(--ink-tertiary)]">紧急阈值</span>
          <div role="group" aria-label="紧急阈值" className="inline-flex items-center gap-0.5 bg-[var(--surface-recessed)] rounded-lg p-0.5">
            {URGENT_OPTIONS.map(([days, label]) => (
              <button
                key={days}
                type="button"
                onClick={() => setUrgentDays(days)}
                aria-pressed={urgentDays === days}
                className={cn(
                  'px-2.5 py-1 text-[12px] font-medium rounded-md transition-colors duration-150',
                  urgentDays === days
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

      <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
        <div className="grid grid-cols-2 gap-3.5 flex-1 min-h-0">
          {quadrants.map((q, i) => (
            <QuadrantColumn key={q.code} index={i} q={q} tasks={buckets[i]} />
          ))}
        </div>
        <DragOverlay dropAnimation={null}>
          {activeDrag ? (
            <div
              className="opacity-95 scale-[1.02] shadow-[var(--card-shadow-expanded)] rounded-lg cursor-grabbing [&_*]:!cursor-grabbing"
              style={{ width: activeDrag.width }}
            >
              <BoardTaskCard task={activeDrag.task} testId="matrix-card" disableContextMenu />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>
    </div>
  );
}
