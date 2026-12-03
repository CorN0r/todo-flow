import { useCallback, useMemo, useState } from 'react';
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
import { AlertTriangle, ChevronDown, ChevronRight, Plus } from 'lucide-react';
import { toast } from 'sonner';
import type { Task } from '../../types/task';
import { TaskCard } from './TaskCard';
import { useCreateTask, useUpdateTask } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { submitInlineNlpTask } from '../../hooks/useTaskNlpInput';
import { parseTaskInput } from '../../lib/nlp';
import { NlpHighlightInput } from '../shared/NlpHighlightInput';
import {
  addDays,
  diffCalendarDays,
  format,
  withPreservedTime,
} from '../../lib/date';
import { extractDueTime } from '../../lib/calendarHelpers';
import { getHolidayName } from '../../lib/holidays';
import { cn } from '../../lib/cn';
import { PageCanvasBody, PageChrome, PageScrollViewport } from '../layout/PageShell';
import { useScrollShadow } from '../../hooks/useScrollState';

const WEEKDAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function formatDayHeading(iso: string, today: string): string {
  const d = new Date(`${iso}T00:00:00`);
  const diff = diffCalendarDays(iso, today);
  const prefix = diff === 0 ? '今天 · ' : diff === 1 ? '明天 · ' : diff === 2 ? '后天 · ' : '';
  return `${prefix}${d.getMonth() + 1}月${d.getDate()}日 ${WEEKDAYS_CN[d.getDay()]}`;
}

function DraggablePlannedCard({ task }: { task: Task }) {
  const [isEditing, setIsEditing] = useState(false);
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `plan-task-${task.id}`,
    disabled: isEditing,
    data: {
      taskId: task.id,
      title: task.title,
      fromDate: task.due_date ? task.due_date.slice(0, 10) : null,
      originalDueDate: task.due_date,
    },
  });

  const handleEditingChange = useCallback((editing: boolean) => {
    setIsEditing(editing);
  }, []);

  const style = transform ? { transform: CSS.Translate.toString(transform) } : undefined;

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...(isEditing ? {} : attributes)}
      {...(isEditing ? {} : listeners)}
      className={cn(
        'cursor-grab active:cursor-grabbing [&_button]:cursor-pointer',
        isDragging && 'opacity-35',
      )}
    >
      <TaskCard task={task} onEditingChange={handleEditingChange} />
    </div>
  );
}

function DroppableStripDay({
  dateKey,
  today,
  activeCount,
  focused,
  onToggleFocus,
}: {
  dateKey: string;
  today: string;
  activeCount: number;
  focused: boolean;
  onToggleFocus: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `drop-day-${dateKey}` });
  const d = new Date(`${dateKey}T00:00:00`);
  const isTodayDate = dateKey === today;
  const overloaded = activeCount >= 4;

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onToggleFocus}
      aria-pressed={focused}
      data-testid={`planned-strip-${dateKey}`}
      title="点击聚焦该日任务；也可直接拖拽任务卡片到此改期"
      className={cn(
        'flex-1 min-w-[74px] text-center px-2.5 py-2 rounded-xl border transition-colors cursor-pointer relative',
        focused
          ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] border-[var(--action-primary)]'
          : isTodayDate
            ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] border-[var(--accent-ink)]/55 hover:bg-[var(--surface-hover)]'
            : 'bg-[var(--surface-elevated)] text-[var(--ink-secondary)] border-[var(--line-hairline)] hover:bg-[var(--surface-hover)]',
        isOver && 'ring-2 ring-[var(--accent-ink)] bg-[var(--surface-selected)]',
      )}
    >
      <div
        className={cn(
          'text-[11px] font-medium tracking-wide',
          focused
            ? 'opacity-80'
            : isTodayDate
              ? 'text-[var(--accent-ink)]'
              : 'text-[var(--ink-tertiary)]',
        )}
      >
        {isTodayDate ? '今天' : WEEKDAYS_CN[d.getDay()]}
      </div>
      <div
        className={cn(
          'text-[17px] font-semibold leading-tight mt-0.5 tabular-nums',
          !focused && 'text-[var(--ink-primary)]',
        )}
      >
        {d.getDate()}
      </div>
      <div className="mt-1 flex items-center justify-center gap-0.5 h-3">
        {activeCount > 0 ? (
          <>
            {Array.from({ length: Math.min(3, activeCount) }).map((_, idx) => (
              <span
                key={idx}
                className={cn(
                  'w-1.5 h-1.5 rounded-full',
                  focused
                    ? 'bg-[var(--action-primary-ink)]'
                    : overloaded
                      ? 'bg-[var(--signal-warning)]'
                      : 'bg-[var(--accent-ink)]',
                )}
              />
            ))}
            <span
              className={cn(
                'text-[10.5px] tabular-nums ml-0.5',
                focused
                  ? 'opacity-85'
                  : overloaded
                    ? 'text-[var(--signal-warning)] font-medium'
                    : 'text-[var(--ink-tertiary)]',
              )}
            >
              {activeCount}
            </span>
          </>
        ) : (
          <span className={cn('text-[10px]', focused ? 'opacity-65' : 'text-[var(--ink-muted)]')}>
            空
          </span>
        )}
      </div>
    </button>
  );
}

function DroppableAgendaSection({
  dateKey,
  today,
  tasks,
  inlineOpen,
  inlineTitle,
  onToggleInline,
  onInlineTitleChange,
  onSubmitInline,
}: {
  dateKey: string;
  today: string;
  tasks: Task[];
  inlineOpen: boolean;
  inlineTitle: string;
  onToggleInline: () => void;
  onInlineTitleChange: (v: string) => void;
  onSubmitInline: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `drop-group-${dateKey}` });
  const activeCount = tasks.filter((t) => !t.is_completed).length;
  const overloaded = activeCount >= 4;
  const holiday = getHolidayName(dateKey);
  const isEmpty = tasks.length === 0;

  return (
    <section
      ref={setNodeRef}
      data-testid={`planned-group-${dateKey}`}
      className={cn(
        'rounded-xl border transition-colors',
        isOver
          ? 'border-[var(--accent-ink)] bg-[var(--surface-selected)]/45 ring-1 ring-[var(--accent-ink)]'
          : isEmpty
            ? 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/35'
            : 'border-[var(--line-hairline)] bg-[var(--surface-elevated)]/65',
      )}
    >
      <div className="group/hdr flex items-center justify-between gap-2 px-3.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={cn(
              'text-[12.5px] font-semibold tabular-nums',
              dateKey === today ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-primary)]',
            )}
          >
            {formatDayHeading(dateKey, today)}
          </span>
          {holiday && (
            <span className="text-[11px] text-[var(--signal-warning)]">{holiday}</span>
          )}
          {overloaded && (
            <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] font-medium tabular-nums">
              负荷较高 · {activeCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <span className="text-[11.5px] text-[var(--ink-tertiary)] tabular-nums">
            {isEmpty ? '无安排' : `${tasks.length} 项`}
          </span>
          <button
            type="button"
            onClick={onToggleInline}
            className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-md text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <Plus size={12} />
            添加
          </button>
        </div>
      </div>

      {inlineOpen && (
        <form
          className="px-3.5 pb-2.5 flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onSubmitInline();
          }}
        >
          {(() => {
            const inlineNlp = inlineTitle.trim()
              ? parseTaskInput(inlineTitle, [], { baseDate: dateKey })
              : null;
            return (
              <NlpHighlightInput
                autoFocus
                value={inlineTitle}
                spans={inlineNlp?.spans ?? []}
                onChange={(e) => onInlineTitleChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') onToggleInline();
                }}
                placeholder={`添加至 ${formatDayHeading(dateKey, today)}（支持 下午3点 #标签），回车确认...`}
                containerClassName="rounded-lg border border-[var(--line-strong)] bg-[var(--surface-elevated)] px-2.5 py-1.5"
                className="text-[12.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
              />
            );
          })()}
          <button
            type="submit"
            className="px-2.5 py-1.5 rounded-lg text-[12px] font-medium bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] cursor-pointer"
          >
            添加
          </button>
        </form>
      )}

      {!isEmpty && (
        <div className="px-2 pb-2 flex flex-col gap-1.5">
          {tasks.map((task) => (
            <DraggablePlannedCard key={task.id} task={task} />
          ))}
        </div>
      )}
    </section>
  );
}

interface PlannedWorkspaceProps {
  range: 'today' | 'tomorrow' | 'this-week' | 'this-month' | 'later';
  today: string;
  allTasks: Task[];
  overdueTasks: Task[];
  filteredTasks: Task[];
  focusedDay: string | null;
  onFocusedDayChange: (day: string | null) => void;
  showGroupedList: boolean;
  isFlowView?: boolean;
  maxWidthClass?: string;
  headerChrome?: React.ReactNode;
  fallbackBody?: React.ReactNode;
}

export function PlannedWorkspace({
  range,
  today,
  allTasks,
  overdueTasks,
  filteredTasks,
  focusedDay,
  onFocusedDayChange,
  showGroupedList,
  isFlowView = true,
  maxWidthClass,
  headerChrome,
  fallbackBody,
}: PlannedWorkspaceProps) {
  const updateTask = useUpdateTask();
  const createTask = useCreateTask();
  const { data: tags = [] } = useTags();
  const [overdueExpandedOverride, setOverdueExpandedOverride] = useState<boolean | null>(null);
  const [activeDrag, setActiveDrag] = useState<{ id: string; title: string } | null>(null);
  const [inlineAddDate, setInlineAddDate] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const { scrollRef, scrolled, onScroll } = useScrollShadow();
  // 列表/便签墙模式默认展开逾期区;看板/四象限/一体式默认折叠成一行警示条,避免挤占下方多栏高度
  const overdueExpanded = overdueExpandedOverride ?? isFlowView;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );

  const tomorrowISO = useMemo(
    () => format(addDays(new Date(`${today}T00:00:00`), 1), 'yyyy-MM-dd'),
    [today],
  );

  const sevenDays = useMemo(() => {
    const base = new Date(`${today}T00:00:00`);
    return Array.from({ length: 7 }, (_, i) => format(addDays(base, i), 'yyyy-MM-dd'));
  }, [today]);

  const activeCountByDate = useMemo(() => {
    const map: Record<string, number> = {};
    for (const t of allTasks) {
      if (t.parent_task_id || t.is_completed || t.is_abandoned || t.is_archived || !t.due_date) continue;
      const k = t.due_date.slice(0, 10);
      map[k] = (map[k] || 0) + 1;
    }
    return map;
  }, [allTasks]);

  const showOverdue = overdueTasks.length > 0 && range !== 'tomorrow' && range !== 'later';
  const showStrip = (range === 'this-week' || range === 'this-month') && showGroupedList;

  const groupedDates = useMemo(() => {
    if (focusedDay) return [focusedDay];
    if (range === 'today') return [today];
    if (range === 'tomorrow') return [tomorrowISO];
    if (range === 'this-week') return sevenDays;
    const set = new Set<string>();
    for (const t of filteredTasks) {
      if (t.due_date) set.add(t.due_date.slice(0, 10));
    }
    return [...set].sort();
  }, [focusedDay, range, today, tomorrowISO, sevenDays, filteredTasks]);

  const tasksByDate = useMemo(() => {
    const map: Record<string, Task[]> = {};
    for (const t of filteredTasks) {
      if (!t.due_date) continue;
      const k = t.due_date.slice(0, 10);
      if (!map[k]) map[k] = [];
      map[k].push(t);
    }
    return map;
  }, [filteredTasks]);

  const handlePostponeAllOverdue = () => {
    if (overdueTasks.length === 0) return;
    overdueTasks.forEach((task) => {
      updateTask.mutate({
        id: task.id,
        due_date: withPreservedTime(today, task.due_date),
      });
    });
    toast.success(`已将 ${overdueTasks.length} 项逾期任务顺延到今天`);
  };

  const handleQuickMove = (task: Task, targetISO: string) => {
    const nextDue = withPreservedTime(targetISO, task.due_date);
    const preserved = extractDueTime(nextDue);
    updateTask.mutate({ id: task.id, due_date: nextDue });
    toast.success(
      `已改期至 ${targetISO === today ? '今天' : targetISO === tomorrowISO ? '明天' : targetISO.slice(5)}${preserved ? ` ${preserved}` : ''}`,
    );
  };

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as { taskId?: string; title?: string } | undefined;
    if (data?.taskId) setActiveDrag({ id: data.taskId, title: data.title ?? '' });
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over) return;
    const overId = String(over.id);
    let targetDate = '';
    if (overId.startsWith('drop-day-')) targetDate = overId.slice('drop-day-'.length);
    else if (overId.startsWith('drop-group-')) targetDate = overId.slice('drop-group-'.length);
    if (!targetDate) return;

    const data = active.data.current as
      | { taskId?: string; fromDate?: string | null; originalDueDate?: string | null }
      | undefined;
    if (data?.taskId && targetDate !== data.fromDate) {
      const nextDue = withPreservedTime(targetDate, data.originalDueDate);
      const preserved = extractDueTime(nextDue);
      updateTask.mutate({ id: data.taskId, due_date: nextDue });
      toast.success(
        `已改期至 ${targetDate.slice(5)}${preserved ? ` ${preserved}` : ''}`,
      );
    }
  };

  const handleSubmitInline = (dateKey: string) => {
    const trimmed = inlineTitle.trim();
    if (trimmed) {
      submitInlineNlpTask(createTask, trimmed, {
        baseDate: dateKey,
        existingTags: tags,
        defaults: { due_date: dateKey },
      });
    }
    setInlineAddDate(null);
    setInlineTitle('');
  };

  const isSingleDayView = range === 'today' || range === 'tomorrow';

  const overdueSection = showOverdue && (
    <section
      aria-label="已逾期任务"
      className="shrink-0 rounded-xl border border-[var(--signal-danger-border)] border-l-[3px] border-l-[var(--signal-danger)] bg-[var(--surface-elevated)] overflow-hidden"
    >
      <div className="px-3.5 py-2 flex items-center justify-between gap-2 bg-[var(--signal-danger-soft)]">
        <button
          type="button"
          onClick={() => setOverdueExpandedOverride(!overdueExpanded)}
          className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--signal-danger)] cursor-pointer"
        >
          {overdueExpanded ? <ChevronDown size={13.5} /> : <ChevronRight size={13.5} />}
          <AlertTriangle size={13} />
          <span className="tabular-nums">已逾期 · {overdueTasks.length} 项待处理</span>
        </button>
        <button
          type="button"
          onClick={handlePostponeAllOverdue}
          className="text-[11.5px] font-medium px-2.5 py-1 rounded-md bg-[var(--surface-elevated)] border border-[var(--line-subtle)] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        >
          全部顺延到今天
        </button>
      </div>
      {overdueExpanded && (
        <div
          className={cn(
            'p-2 flex flex-col gap-1.5',
            !isFlowView && 'max-h-[168px] overflow-y-auto scroll-popover',
          )}
        >
          {overdueTasks.map((task) => (
            <div key={task.id} className="flex items-center gap-2">
              <div className="flex-1 min-w-0">
                <DraggablePlannedCard task={task} />
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => handleQuickMove(task, today)}
                  className="px-2 py-1 rounded-md text-[11px] font-medium bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] cursor-pointer"
                >
                  今天
                </button>
                <button
                  type="button"
                  onClick={() => handleQuickMove(task, tomorrowISO)}
                  className="px-2 py-1 rounded-md text-[11px] bg-[var(--surface-recessed)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  明天
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );

  const mainListContent = showGroupedList ? (
    isSingleDayView ? (
      filteredTasks.length > 0 ? (
        <div className="flex flex-col gap-1.5 pb-6">
          {filteredTasks.map((task) => (
            <DraggablePlannedCard key={task.id} task={task} />
          ))}
        </div>
      ) : (
        fallbackBody
      )
    ) : groupedDates.length > 0 && filteredTasks.length > 0 ? (
      <div className="flex flex-col gap-2.5 pb-8">
        {groupedDates.map((dateKey) => (
          <DroppableAgendaSection
            key={dateKey}
            dateKey={dateKey}
            today={today}
            tasks={tasksByDate[dateKey] || []}
            inlineOpen={inlineAddDate === dateKey}
            inlineTitle={inlineTitle}
            onToggleInline={() => {
              setInlineAddDate(inlineAddDate === dateKey ? null : dateKey);
              setInlineTitle('');
            }}
            onInlineTitleChange={setInlineTitle}
            onSubmitInline={() => handleSubmitInline(dateKey)}
          />
        ))}
      </div>
    ) : (
      fallbackBody
    )
  ) : (
    fallbackBody
  );

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="flex flex-col h-full overflow-hidden">
        {/* 固定顶壳：标题/范围切换 + 常驻 7 天拖放负荷条（永不随下方列表滚走） */}
        <PageChrome
          scrolled={isFlowView && scrolled}
          maxWidthClass={maxWidthClass}
          className="pb-3"
        >
          {headerChrome}

          {showStrip && (
            <div className="mt-3 space-y-1.5">
              <div className="flex gap-2 flex-wrap">
                {sevenDays.map((d) => (
                  <DroppableStripDay
                    key={d}
                    dateKey={d}
                    today={today}
                    activeCount={activeCountByDate[d] || 0}
                    focused={focusedDay === d}
                    onToggleFocus={() => onFocusedDayChange(focusedDay === d ? null : d)}
                  />
                ))}
              </div>
              {focusedDay && (
                <div className="flex items-center justify-between text-[11.5px] text-[var(--ink-tertiary)] px-0.5">
                  <span>已聚焦 {formatDayHeading(focusedDay, today)}</span>
                  <button
                    type="button"
                    onClick={() => onFocusedDayChange(null)}
                    className="text-[var(--accent-ink)] hover:underline cursor-pointer"
                  >
                    显示全部日期
                  </button>
                </div>
              )}
            </div>
          )}

          {!isFlowView && overdueSection && (
            <div className="mt-3">{overdueSection}</div>
          )}
        </PageChrome>

        {/* 主体区域：列表/便签墙用窗口右缘单层滚动，多栏视图占满剩余画布 */}
        {isFlowView ? (
          <PageScrollViewport
            scrollRef={scrollRef}
            onScroll={onScroll}
            maxWidthClass={maxWidthClass}
            className="pt-2.5 pb-8"
            contentClassName="space-y-3.5"
          >
            {overdueSection}
            {mainListContent}
          </PageScrollViewport>
        ) : (
          <PageCanvasBody className="pt-1.5">
            {mainListContent}
          </PageCanvasBody>
        )}
      </div>

      <DragOverlay>
        {activeDrag ? (
          <div className="px-3 py-1.5 rounded-lg popover-surface border border-[var(--line-subtle)] border-l-[2.5px] border-l-[var(--accent-ink)] text-[var(--ink-primary)] text-[12px] shadow-[var(--popover-shadow)]">
            {activeDrag.title}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
