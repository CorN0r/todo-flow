import { useCallback, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Repeat, CornerDownRight } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../../lib/cn';
import { useCalendarStore } from '../../stores/calendarStore';
import { useCalendarEvents, type CalendarEvent } from '../../hooks/useCalendarEvents';
import { useUIStore } from '../../stores/uiStore';
import { useCreateTask, useUpdateTask } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { submitInlineNlpTask } from '../../hooks/useTaskNlpInput';
import { parseTaskInput } from '../../lib/nlp';
import { NlpHighlightInput } from '../shared/NlpHighlightInput';
import {
  startOfWeek,
  addDays,
  isToday,
  format,
  todayISO,
  withPreservedTime,
} from '../../lib/date';
import { getHolidayName } from '../../lib/holidays';
import { hexToRgba } from '../../lib/priority';
import { buildTagMap } from '../../lib/tagTree';
import { extractDueTime } from '../../lib/calendarHelpers';
import { CalendarBacklogRail } from './CalendarBacklogRail';
import type { Task } from '../../types/task';
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useSensor,
  useSensors,
  useDraggable,
  useDroppable,
  type DragStartEvent,
  type DragEndEvent,
} from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';

function DraggableWeekTask({
  ev,
  dateKey,
  tagColor,
  isOverdue,
}: {
  ev: CalendarEvent;
  dateKey: string;
  tagColor?: string;
  isOverdue: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `task-${ev.task.id}`,
    data: {
      taskId: ev.task.id,
      fromDate: dateKey,
      originalDueDate: ev.task.due_date,
      title: ev.title,
    },
  });

  const style = transform ? { transform: CSS.Translate.toString(transform) } : undefined;
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const dueTime = extractDueTime(ev.task.due_date);

  return (
    <div ref={setNodeRef} style={style} className={cn(isDragging && 'opacity-35')}>
      <button
        type="button"
        {...attributes}
        {...listeners}
        onClick={(e) => {
          e.stopPropagation();
          setSelectedTaskId(ev.task.id);
        }}
        title={`${ev.title}${dueTime ? ` · ${dueTime}` : ''}${isOverdue ? '（已逾期）' : ''}`}
        className={cn(
          'w-full text-left text-[12px] leading-snug px-2 py-1.5 rounded-md flex items-center gap-1.5 transition-colors cursor-grab active:cursor-grabbing',
          ev.task.is_completed
            ? 'text-[var(--ink-muted)] line-through hover:bg-[var(--surface-hover)]'
            : 'text-[var(--ink-primary)] border-l-[2.5px] hover:brightness-95 dark:hover:brightness-110',
        )}
        style={
          ev.task.is_completed
            ? undefined
            : isOverdue
              ? {
                  borderLeftColor: 'var(--signal-danger)',
                  backgroundColor: 'var(--signal-danger-soft)',
                }
              : {
                  borderLeftColor: tagColor || 'var(--accent-ink)',
                  backgroundColor: tagColor ? hexToRgba(tagColor, 0.1) : 'var(--surface-recessed)',
                }
        }
      >
        {ev.task.parent_task_id && (
          <CornerDownRight size={10.5} className="shrink-0 text-[var(--ink-tertiary)] opacity-80" aria-label="子任务" />
        )}
        {dueTime && (
          <span className="tabular-nums text-[11px] text-[var(--ink-tertiary)] shrink-0">
            {dueTime}
          </span>
        )}
        <span className="truncate flex-1">{ev.title}</span>
        {ev.task.recurrence && (
          <Repeat size={10.5} className="shrink-0 text-[var(--ink-tertiary)] opacity-75" />
        )}
      </button>
    </div>
  );
}

function DroppableWeekDay({
  dateKey,
  isTodayDate,
  isWeekend,
  children,
}: {
  dateKey: string;
  isTodayDate: boolean;
  isWeekend: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `date-${dateKey}` });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'group/col h-full border-r border-[var(--line-hairline)] last:border-r-0 pt-2.5 pb-2 transition-colors flex flex-col relative',
        isTodayDate && 'bg-[var(--surface-recessed)]/45',
        isWeekend && !isTodayDate && 'bg-[var(--surface-recessed)]/20',
        'hover:bg-[var(--surface-hover)]',
        isOver && 'bg-[var(--surface-selected)] z-10',
      )}
    >
      {isOver && (
        <div className="absolute inset-0 ring-1 ring-inset ring-[var(--accent-ink)] pointer-events-none z-10" />
      )}
      {children}
    </div>
  );
}

interface WeekViewProps {
  activeTasks?: Task[];
}

export function WeekView({ activeTasks = [] }: WeekViewProps) {
  const navigate = useNavigate();
  const {
    currentDate,
    weekStartsOn,
    hideCompleted,
    showGhosts,
    showSubtasks,
    backlogOpen,
    tagFilterId,
    setCurrentDate,
    setViewMode,
  } = useCalendarStore();
  const { eventsByDate, ghostsByDate } = useCalendarEvents(currentDate, 'week', {
    weekStartsOn,
    hideCompleted,
    showGhosts,
    showSubtasks,
    tagFilterId,
    recurringTasks: activeTasks,
  });
  const updateTask = useUpdateTask();
  const createTask = useCreateTask();
  const { data: tags } = useTags();
  const [activeDrag, setActiveDrag] = useState<{ id: string; title: string } | null>(null);
  const [inlineAddDate, setInlineAddDate] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');

  const tagMap = useMemo(() => buildTagMap(tags), [tags]);
  const today = todayISO();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  const goToDay = useCallback(
    (d: Date) => {
      setCurrentDate(d);
      setViewMode('day');
      navigate('/calendar/day');
    },
    [navigate, setCurrentDate, setViewMode],
  );

  const handleDragStart = (event: DragStartEvent) => {
    const data = event.active.data.current as
      | { taskId?: string; title?: string }
      | undefined;
    if (data?.taskId) {
      setActiveDrag({ id: data.taskId, title: data.title ?? '' });
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveDrag(null);
    const { active, over } = event;
    if (!over) return;

    const targetDate = String(over.id).replace('date-', '');
    const data = active.data.current as
      | { taskId?: string; fromDate?: string | null; originalDueDate?: string | null }
      | undefined;
    const taskId = data?.taskId;
    const fromDate = data?.fromDate ?? null;

    if (targetDate && taskId && targetDate !== fromDate) {
      const nextDue = withPreservedTime(targetDate, data?.originalDueDate);
      const preserved = extractDueTime(nextDue);
      updateTask.mutate({ id: taskId, due_date: nextDue });
      toast.success(
        `已改期至 ${targetDate.slice(5)}${preserved ? ` ${preserved}` : ''}`,
      );
    }
  };

  const weekStart = startOfWeek(currentDate, { weekStartsOn });
  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="flex-1 min-h-0 flex gap-4 px-6 md:px-9">
        <div className="border border-[var(--line-hairline)] rounded-xl bg-[var(--surface-elevated)] flex flex-col flex-1 min-w-0 min-h-0 overflow-hidden mb-4">
          <div className="grid grid-cols-7 flex-1 min-h-0">
            {days.map((d) => {
              const dateKey = format(d, 'yyyy-MM-dd');
              const dayEvents = eventsByDate[dateKey] || [];
              const dayGhosts = ghostsByDate[dateKey] || [];
              const doneCount = dayEvents.filter((ev) => ev.task.is_completed).length;
              const activeCount = dayEvents.length - doneCount;
              const isTodayDate = isToday(d);
              const isWeekend = d.getDay() === 0 || d.getDay() === 6;
              const holidayName = getHolidayName(dateKey);

              return (
                <DroppableWeekDay
                  key={dateKey}
                  dateKey={dateKey}
                  isTodayDate={isTodayDate}
                  isWeekend={isWeekend}
                >
                  <button
                    type="button"
                    onClick={() => goToDay(d)}
                    className="w-full cursor-pointer px-2.5 pb-2.5 mb-2 border-b border-[var(--line-hairline)] text-center shrink-0"
                  >
                    <div className="text-[11px] text-[var(--ink-tertiary)] tracking-wide">
                      {['周日', '周一', '周二', '周三', '周四', '周五', '周六'][d.getDay()]}
                    </div>
                    <div
                      className={cn(
                        'text-[14px] w-7 h-7 flex items-center justify-center rounded-full mx-auto mt-1 tabular-nums',
                        isTodayDate
                          ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] font-semibold'
                          : 'text-[var(--ink-primary)] font-medium',
                      )}
                    >
                      {d.getDate()}
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-1 text-[10.5px] tabular-nums">
                      {dayEvents.length > 0 ? (
                        <span
                          className={cn(
                            activeCount >= 4
                              ? 'text-[var(--signal-warning)] font-medium'
                              : 'text-[var(--ink-tertiary)]',
                          )}
                        >
                          {doneCount}/{dayEvents.length}
                        </span>
                      ) : (
                        <span className="text-[var(--ink-muted)]">空闲</span>
                      )}
                      {holidayName && (
                        <span className="text-[var(--signal-warning)] truncate">
                          · {holidayName}
                        </span>
                      )}
                    </div>
                  </button>

                  <div
                    className="flex-1 min-h-0 overflow-y-auto scroll-panel pl-2.5 pr-0.5 pb-2 space-y-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {dayEvents.map((ev) => (
                      <DraggableWeekTask
                        key={ev.task.id}
                        ev={ev}
                        dateKey={dateKey}
                        tagColor={ev.task.tag_ids?.[0] ? tagMap.get(ev.task.tag_ids[0])?.color : undefined}
                        isOverdue={!ev.task.is_completed && dateKey < today}
                      />
                    ))}
                    {dayGhosts.map((ev, idx) => (
                      <div
                        key={`w-ghost-${ev.task.id}-${idx}`}
                        title={`周期任务预计落点：${ev.title}`}
                        className="w-full text-left text-[11.5px] leading-snug px-2 py-1.5 rounded-md flex items-center gap-1.5 border border-dashed border-[var(--line-subtle)] text-[var(--ink-tertiary)] bg-[var(--surface-recessed)]/45"
                      >
                        <Repeat size={10.5} className="shrink-0 opacity-75" />
                        <span className="truncate flex-1">{ev.title}</span>
                      </div>
                    ))}
                  </div>

                  {inlineAddDate === dateKey ? (
                    <form
                      className="px-2.5 pt-1.5 border-t border-[var(--line-hairline)] shrink-0"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const trimmed = inlineTitle.trim();
                        if (trimmed) {
                          submitInlineNlpTask(createTask, trimmed, {
                            baseDate: dateKey,
                            existingTags: tags ?? [],
                            defaults: {
                              due_date: dateKey,
                              ...(tagFilterId ? { tag_ids: [tagFilterId] } : {}),
                            },
                          });
                        }
                        setInlineAddDate(null);
                        setInlineTitle('');
                      }}
                    >
                      {(() => {
                        const inlineNlp = inlineTitle.trim()
                          ? parseTaskInput(inlineTitle, tags ?? [], { baseDate: dateKey })
                          : null;
                        return (
                          <NlpHighlightInput
                            autoFocus
                            value={inlineTitle}
                            spans={inlineNlp?.spans ?? []}
                            unmatchedTagNames={inlineNlp?.unmatchedTagNames ?? []}
                            onChange={(e) => setInlineTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Escape') {
                                setInlineAddDate(null);
                                setInlineTitle('');
                              }
                            }}
                            onBlur={() => {
                              if (!inlineTitle.trim()) setInlineAddDate(null);
                            }}
                            placeholder="回车添加..."
                            containerClassName="w-full rounded-md border border-[var(--line-strong)] bg-[var(--surface-elevated)] px-2 py-1"
                            className="text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                          />
                        );
                      })()}
                    </form>
                  ) : (
                    <div className="px-2.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setInlineAddDate(dateKey);
                          setInlineTitle('');
                        }}
                        className="mt-1 w-full py-1.5 rounded-md text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-active)] flex items-center justify-center gap-1 opacity-0 group-hover/col:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                      >
                        <Plus size={12} />
                        添加
                      </button>
                    </div>
                  )}
                </DroppableWeekDay>
              );
            })}
          </div>
        </div>

        {backlogOpen && (
          <CalendarBacklogRail
            tasks={activeTasks}
            tagMap={tagMap}
            tagFilterId={tagFilterId}
          />
        )}
      </div>

      <DragOverlay>
        {activeDrag ? (
          <div className="px-2.5 py-1.5 rounded-md popover-surface border border-[var(--line-subtle)] border-l-[2.5px] border-l-[var(--accent-ink)] text-[var(--ink-primary)] text-[12px] shadow-[var(--popover-shadow)]">
            {activeDrag.title}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
