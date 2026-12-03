import { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  CornerDownRight,
  GripVertical,
  Play,
  Plus,
  Repeat,
  Sun,
  CalendarArrowUp,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../../lib/cn';
import { PageChrome, PageScrollViewport } from '../layout/PageShell';
import { useScrollShadow } from '../../hooks/useScrollState';
import { useCalendarStore } from '../../stores/calendarStore';
import { useCalendarEvents, type CalendarEvent } from '../../hooks/useCalendarEvents';
import { useUIStore } from '../../stores/uiStore';
import { usePomodoroStore } from '../../stores/pomodoroStore';
import {
  useCreateTask,
  useReorderTasks,
  useToggleMyDay,
  useUpdateTask,
} from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { submitInlineNlpTask } from '../../hooks/useTaskNlpInput';
import { parseTaskInput } from '../../lib/nlp';
import { NlpHighlightInput } from '../shared/NlpHighlightInput';
import {
  addDays,
  format,
  isToday,
  startOfWeek,
  todayISO,
  withPreservedTime,
} from '../../lib/date';
import { getHolidayName } from '../../lib/holidays';
import { PRIORITY_HEX } from '../../lib/priority';
import { buildTagMap } from '../../lib/tagTree';
import { extractDueTime } from '../../lib/calendarHelpers';
import type { Task } from '../../types/task';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';

const WEEKDAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function DroppableMiniDay({
  date,
  dateKey,
  isSelected,
  activeCount,
  onSelect,
}: {
  date: Date;
  dateKey: string;
  isSelected: boolean;
  activeCount: number;
  onSelect: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `strip-date-${dateKey}` });
  const isTodayDate = isToday(date);
  const overloaded = activeCount >= 4;

  return (
    <button
      ref={setNodeRef}
      type="button"
      onClick={onSelect}
      title="点击切换当天；也可拖拽下方任务到此改期"
      className={cn(
        'rounded-xl px-2 py-2 border text-center transition-colors cursor-pointer relative',
        isSelected
          ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] border-[var(--action-primary)]'
          : isTodayDate
            ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] border-[var(--accent-ink)]/50 hover:bg-[var(--surface-hover)]'
            : 'bg-[var(--surface-elevated)] text-[var(--ink-secondary)] border-[var(--line-hairline)] hover:bg-[var(--surface-hover)]',
        isOver && 'ring-2 ring-[var(--accent-ink)]',
      )}
    >
      <div
        className={cn(
          'text-[11px]',
          isSelected
            ? 'opacity-80'
            : isTodayDate
              ? 'text-[var(--accent-ink)] font-medium'
              : 'text-[var(--ink-tertiary)]',
        )}
      >
        {isTodayDate ? '今天' : WEEKDAYS_CN[date.getDay()]}
      </div>
      <div className="text-[15px] font-semibold tabular-nums leading-tight mt-0.5">
        {date.getDate()}
      </div>
      <div className="mt-1 flex items-center justify-center gap-0.5 h-2">
        {activeCount > 0 ? (
          Array.from({ length: Math.min(3, activeCount) }).map((_, i) => (
            <span
              key={i}
              className={cn(
                'w-1.5 h-1.5 rounded-full',
                isSelected
                  ? 'bg-[var(--action-primary-ink)]'
                  : overloaded
                    ? 'bg-[var(--signal-warning)]'
                    : 'bg-[var(--accent-ink)]',
              )}
            />
          ))
        ) : (
          <span className="text-[10px] opacity-30">·</span>
        )}
      </div>
    </button>
  );
}

function SortableDayTask({
  event,
  tagName,
  tagColor,
  today,
  onOpen,
  onToggleComplete,
  onToggleMyDay,
  onMoveTomorrow,
  onStartPomodoro,
}: {
  event: CalendarEvent;
  tagName?: string;
  tagColor?: string;
  today: string;
  onOpen: () => void;
  onToggleComplete: () => void;
  onToggleMyDay: () => void;
  onMoveTomorrow: () => void;
  onStartPomodoro: () => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: event.task.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const { task } = event;
  const dueTime = extractDueTime(task.due_date);
  const inMyDay = task.my_day_date === today;
  const isOverdue = !task.is_completed && !!task.due_date && task.due_date.slice(0, 10) < today;

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(isDragging && 'opacity-50 z-50')}
    >
      <div
        className={cn(
          'group flex items-center gap-2.5 px-3 py-3 rounded-lg hover:bg-[var(--surface-hover)] transition-colors',
          task.is_completed && 'opacity-65',
        )}
      >
        <span
          {...attributes}
          {...listeners}
          title="拖拽排序或拖到上方日期条改期"
          className="text-[var(--ink-muted)] opacity-0 group-hover:opacity-75 cursor-grab active:cursor-grabbing shrink-0 -ml-1"
        >
          <GripVertical size={14} />
        </span>

        {/* 真正可点击勾选的复选框 */}
        <button
          type="button"
          aria-label={task.is_completed ? '取消完成' : '标记完成'}
          onClick={(e) => {
            e.stopPropagation();
            onToggleComplete();
          }}
          className={cn(
            'w-[18px] h-[18px] rounded-full border-[1.5px] flex items-center justify-center shrink-0 transition-colors cursor-pointer pressable',
            task.is_completed
              ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--action-primary-ink)]'
              : isOverdue
                ? 'border-[var(--signal-danger)] bg-[var(--signal-danger-soft)]'
                : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
          )}
        >
          {task.is_completed && <Check size={10} strokeWidth={2.4} />}
        </button>

        <button
          type="button"
          onClick={onOpen}
          className="flex-1 min-w-0 text-left cursor-pointer"
        >
          <div className="flex items-center gap-2">
            {task.parent_task_id && (
              <span className="inline-flex items-center gap-0.5 text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)] shrink-0">
                <CornerDownRight size={10} />
                子任务
              </span>
            )}
            {task.priority > 0 && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: PRIORITY_HEX[task.priority] }}
              />
            )}
            <span
              className={cn(
                'text-[14px] leading-snug truncate',
                task.is_completed
                  ? 'line-through text-[var(--ink-muted)]'
                  : 'text-[var(--ink-primary)]',
              )}
            >
              {task.title}
            </span>
            {inMyDay && (
              <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-ink)] shrink-0">
                我的一天
              </span>
            )}
            {task.is_suspended && (
              <span className="text-[10.5px] px-1.5 py-0.5 rounded bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] shrink-0">
                已挂起
              </span>
            )}
            {task.recurrence && (
              <Repeat size={11} className="text-[var(--ink-tertiary)] shrink-0" />
            )}
          </div>
          {(dueTime || (task.children_count ?? 0) > 0) && (
            <div className="flex items-center gap-3 mt-0.5 text-[11.5px] text-[var(--ink-tertiary)] tabular-nums">
              {dueTime && (
                <span className="inline-flex items-center gap-1">
                  <Clock size={11} />
                  {dueTime}
                </span>
              )}
              {(task.children_count ?? 0) > 0 && (
                <span>{task.children_count} 个子任务</span>
              )}
            </div>
          )}
        </button>

        {tagName && (
          <span className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--ink-secondary)] shrink-0">
            <span
              className="w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: tagColor }}
            />
            {tagName}
          </span>
        )}

        <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleMyDay();
            }}
            title={inMyDay ? '移出我的一天' : '加入我的一天'}
            className={cn(
              'p-1.5 rounded-md transition-colors cursor-pointer',
              inMyDay
                ? 'text-[var(--accent-ink)] bg-[var(--accent-soft)]'
                : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-active)]',
            )}
          >
            <Sun size={13} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onMoveTomorrow();
            }}
            title="顺延到下一天"
            className="p-1.5 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-active)] transition-colors cursor-pointer"
          >
            <CalendarArrowUp size={13} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onStartPomodoro();
            }}
            title="开始番茄钟"
            className="p-1.5 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-active)] transition-colors cursor-pointer"
          >
            <Play size={12.5} />
          </button>
        </div>
      </div>
    </div>
  );
}

interface DayViewProps {
  activeTasks?: Task[];
}

export function DayView({ activeTasks = [] }: DayViewProps) {
  const {
    currentDate,
    weekStartsOn,
    hideCompleted,
    showGhosts,
    showSubtasks,
    tagFilterId,
    setCurrentDate,
  } = useCalendarStore();
  // 拉取整周事件以同时渲染顶部 7 天微型日期条的负荷圆点与当日列表
  const { eventsByDate, ghostsByDate } = useCalendarEvents(currentDate, 'week', {
    weekStartsOn,
    hideCompleted,
    showGhosts,
    showSubtasks,
    tagFilterId,
    recurringTasks: activeTasks,
  });
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const reorderTasks = useReorderTasks();
  const updateTask = useUpdateTask();
  const createTask = useCreateTask();
  const toggleMyDay = useToggleMyDay();
  const { data: tags } = useTags();
  const [quickTitle, setQuickTitle] = useState('');

  const tagMap = useMemo(() => buildTagMap(tags), [tags]);
  const today = todayISO();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const dateKey = format(currentDate, 'yyyy-MM-dd');
  const quickNlp = useMemo(
    () => (quickTitle.trim() ? parseTaskInput(quickTitle, tags ?? [], { baseDate: dateKey }) : null),
    [quickTitle, tags, dateKey],
  );
  const dayEvents = eventsByDate[dateKey] || [];
  const dayGhosts = ghostsByDate[dateKey] || [];
  const isTodayDate = isToday(currentDate);
  const holidayName = getHolidayName(dateKey);

  const weekStart = startOfWeek(currentDate, { weekStartsOn });
  const miniWeekDays = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over) return;

    const overId = String(over.id);
    if (overId.startsWith('strip-date-')) {
      const targetDate = overId.replace('strip-date-', '');
      const dragged = dayEvents.find((e) => e.task.id === active.id);
      if (dragged && targetDate !== dateKey) {
        const nextDue = withPreservedTime(targetDate, dragged.task.due_date);
        updateTask.mutate({ id: dragged.task.id, due_date: nextDue });
        toast.success(`已改期至 ${targetDate.slice(5)}`);
      }
      return;
    }

    if (active.id === over.id) return;
    const oldIndex = dayEvents.findIndex((e) => e.task.id === active.id);
    const newIndex = dayEvents.findIndex((e) => e.task.id === over.id);
    if (oldIndex === -1 || newIndex === -1) return;

    const reordered = arrayMove(dayEvents, oldIndex, newIndex);
    reorderTasks.mutate(
      reordered.map((e, i) => ({
        id: e.task.id,
        sort_order: i,
        parent_task_id: e.task.parent_task_id,
      })),
    );
  };

  const { scrollRef, scrolled, onScroll } = useScrollShadow();
  const dn = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];
  const fullDateLabel = `${dn[currentDate.getDay()]} · ${currentDate.getFullYear()}年${currentDate.getMonth() + 1}月${currentDate.getDate()}日`;

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {/* 固定区：7 天微型拖放日期条 + 当日状态摘要 + 行内快添（永不随列表滚走） */}
        <PageChrome
          scrolled={scrolled}
          maxWidthClass="max-w-[720px]"
          className="pt-0 pb-3.5"
          innerClassName="space-y-3.5"
        >
          {/* 7 天微型日期条：一步切天 + 拖放改期靶标 */}
          <div className="grid grid-cols-7 gap-2">
            {miniWeekDays.map((d) => {
              const k = format(d, 'yyyy-MM-dd');
              const activeCnt = (eventsByDate[k] || []).filter((e) => !e.task.is_completed).length;
              return (
                <DroppableMiniDay
                  key={k}
                  date={d}
                  dateKey={k}
                  isSelected={k === dateKey}
                  activeCount={activeCnt}
                  onSelect={() => setCurrentDate(d)}
                />
              );
            })}
          </div>

          {/* 当日状态摘要与行内快速添加 */}
          <div className="flex items-center justify-between pb-2.5 border-b border-[var(--line-hairline)]">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="text-[14px] font-medium text-[var(--ink-primary)] tabular-nums">
                {fullDateLabel}
              </span>
              {isTodayDate && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--action-primary)] text-[var(--action-primary-ink)]">
                  今天
                </span>
              )}
              {holidayName && (
                <span className="text-[11.5px] text-[var(--signal-warning)]">{holidayName}</span>
              )}
            </div>
            {dayEvents.length > 0 && (
              <span className="text-[12px] text-[var(--ink-tertiary)] tabular-nums">
                已完成 {dayEvents.filter((e) => e.task.is_completed).length} / {dayEvents.length}
              </span>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const trimmed = quickTitle.trim();
              if (!trimmed) return;
              submitInlineNlpTask(createTask, trimmed, {
                baseDate: dateKey,
                existingTags: tags ?? [],
                defaults: {
                  due_date: dateKey,
                  ...(tagFilterId ? { tag_ids: [tagFilterId] } : {}),
                },
              });
              setQuickTitle('');
            }}
            className="flex items-center gap-2 px-3 py-2 rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] focus-within:border-[var(--line-strong)] transition-colors"
          >
            <Plus size={14} className="text-[var(--ink-tertiary)] shrink-0" />
            <NlpHighlightInput
              value={quickTitle}
              spans={quickNlp?.spans ?? []}
              unmatchedTagNames={quickNlp?.unmatchedTagNames ?? []}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={`为 ${currentDate.getMonth() + 1}月${currentDate.getDate()}日 添加一条任务（支持 下午3点 #标签），回车确认...`}
              className="text-[13.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
            />
            {quickTitle.trim() && (
              <button
                type="submit"
                className="px-2.5 py-1 rounded-md text-[12px] font-medium bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] cursor-pointer"
              >
                添加
              </button>
            )}
          </form>
        </PageChrome>

        {/* 独立滚动任务列表：滚动条贴窗口最右缘，内容居中 720px */}
        <PageScrollViewport
          scrollRef={scrollRef}
          onScroll={onScroll}
          maxWidthClass="max-w-[720px]"
          className="pt-2 pb-8"
        >

        {dayEvents.length === 0 && dayGhosts.length === 0 && (
          <p className="text-center text-[13px] text-[var(--ink-tertiary)] py-12">
            当天没有安排任务，可在上方直接输入新建
          </p>
        )}

        <SortableContext
          items={dayEvents.map((e) => e.task.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="divide-y divide-[var(--line-hairline)]">
            {dayEvents.map((ev) => {
              const tag = ev.task.tag_ids?.[0] ? tagMap.get(ev.task.tag_ids[0]) : undefined;
              const nextDay = format(addDays(currentDate, 1), 'yyyy-MM-dd');
              return (
                <SortableDayTask
                  key={ev.task.id}
                  event={ev}
                  tagName={tag?.name}
                  tagColor={tag?.color}
                  today={today}
                  onOpen={() => setSelectedTaskId(ev.task.id)}
                  onToggleComplete={() =>
                    updateTask.mutate({
                      id: ev.task.id,
                      is_completed: !ev.task.is_completed,
                    })
                  }
                  onToggleMyDay={() =>
                    toggleMyDay(ev.task, ev.task.my_day_date !== today)
                  }
                  onMoveTomorrow={() => {
                    const nextDue = withPreservedTime(nextDay, ev.task.due_date);
                    updateTask.mutate({ id: ev.task.id, due_date: nextDue });
                    toast.success(`已顺延至 ${nextDay.slice(5)}`);
                  }}
                  onStartPomodoro={() => {
                    usePomodoroStore.getState().startTimer(ev.task.id, ev.task.title);
                    toast.success(`已为「${ev.task.title}」开启番茄钟`);
                  }}
                />
              );
            })}
            {dayGhosts.map((ev, idx) => (
              <div
                key={`day-ghost-${ev.task.id}-${idx}`}
                className="flex items-center gap-3 px-3 py-3 text-[13px] text-[var(--ink-tertiary)]"
              >
                <Repeat size={14} className="shrink-0 opacity-75" />
                <span className="flex-1 truncate">{ev.title}</span>
                <span className="text-[11px] px-2 py-0.5 rounded border border-dashed border-[var(--line-subtle)]">
                  周期预计落点
                </span>
              </div>
            ))}
          </div>
        </SortableContext>
        </PageScrollViewport>
      </div>
    </DndContext>
  );
}
