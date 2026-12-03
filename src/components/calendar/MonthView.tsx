import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, Repeat, X, Check, CornerDownRight } from 'lucide-react';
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
import { getHolidayName } from '../../lib/holidays';
import { hexToRgba } from '../../lib/priority';
import { buildTagMap } from '../../lib/tagTree';
import { extractDueTime } from '../../lib/calendarHelpers';
import {
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  addDays,
  isToday,
  format,
  todayISO,
  withPreservedTime,
} from '../../lib/date';
import { Portal } from '../shared/Portal';
import { menuSurface } from '../workspace/popupSurface';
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

function DraggableTask({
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
          'w-full text-left text-[11.5px] leading-[15px] px-1.5 py-[3px] rounded-[5px] flex items-center gap-1 transition-colors cursor-grab active:cursor-grabbing',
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
          <CornerDownRight size={10} className="shrink-0 text-[var(--ink-tertiary)] opacity-80" aria-label="子任务" />
        )}
        {dueTime && (
          <span className="tabular-nums text-[10.5px] text-[var(--ink-tertiary)] shrink-0">
            {dueTime}
          </span>
        )}
        <span className="truncate flex-1">{ev.title}</span>
        {ev.task.recurrence && (
          <Repeat size={10} className="shrink-0 text-[var(--ink-tertiary)] opacity-75" />
        )}
      </button>
    </div>
  );
}

function GhostTaskChip({ ev }: { ev: CalendarEvent }) {
  const dueTime = extractDueTime(ev.task.due_date);
  return (
    <div
      title={`周期任务预计落点：${ev.title}`}
      className="w-full text-left text-[11px] leading-[15px] px-1.5 py-[3px] rounded-[5px] flex items-center gap-1 border border-dashed border-[var(--line-subtle)] text-[var(--ink-tertiary)] bg-[var(--surface-recessed)]/45"
    >
      <Repeat size={10} className="shrink-0 opacity-75" />
      {dueTime && <span className="tabular-nums shrink-0">{dueTime}</span>}
      <span className="truncate flex-1">{ev.title}</span>
    </div>
  );
}

function DroppableDay({
  dateKey,
  isCurrentMonth,
  isWeekend,
  children,
}: {
  dateKey: string;
  isCurrentMonth: boolean;
  isWeekend: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `date-${dateKey}` });

  return (
    <div
      ref={setNodeRef}
      className={cn(
        'group/cell h-full min-h-0 min-w-0 overflow-hidden border-r border-[var(--line-hairline)] last:border-r-0 p-1.5 transition-colors relative flex flex-col',
        !isCurrentMonth && 'bg-[var(--surface-recessed)]/55',
        isCurrentMonth && isWeekend && 'bg-[var(--surface-recessed)]/25',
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

interface MonthViewProps {
  activeTasks?: Task[];
}

export function MonthView({ activeTasks = [] }: MonthViewProps) {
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
  const { eventsByDate, ghostsByDate } = useCalendarEvents(currentDate, 'month', {
    weekStartsOn,
    hideCompleted,
    showGhosts,
    showSubtasks,
    tagFilterId,
    recurringTasks: activeTasks,
  });
  const updateTask = useUpdateTask();
  const createTask = useCreateTask();
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const { data: tags } = useTags();

  const [activeDrag, setActiveDrag] = useState<{ id: string; title: string } | null>(null);
  const [inlineAddDate, setInlineAddDate] = useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const [overflowPopover, setOverflowPopover] = useState<{
    dateKey: string;
    date: Date;
    pos: { top: number; left: number };
  } | null>(null);
  const [popoverAddTitle, setPopoverAddTitle] = useState('');
  const gridRef = useRef<HTMLDivElement>(null);
  const [gridHeight, setGridHeight] = useState(0);

  useEffect(() => {
    const el = gridRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const h = el.getBoundingClientRect().height;
      if (h > 0) setGridHeight(h);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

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

  const submitInlineCreate = (dateKey: string, titleText: string, clear: () => void) => {
    const trimmed = titleText.trim();
    if (!trimmed) {
      clear();
      return;
    }
    submitInlineNlpTask(createTask, trimmed, {
      baseDate: dateKey,
      existingTags: tags ?? [],
      defaults: {
        due_date: dateKey,
        ...(tagFilterId ? { tag_ids: [tagFilterId] } : {}),
      },
    });
    clear();
  };

  const monthStart = startOfMonth(currentDate);
  const calStart = startOfWeek(monthStart, { weekStartsOn });
  const calEnd = endOfWeek(endOfMonth(currentDate), { weekStartsOn });

  const dayNames =
    weekStartsOn === 1
      ? ['一', '二', '三', '四', '五', '六', '日']
      : ['日', '一', '二', '三', '四', '五', '六'];

  const weeks: Date[][] = [];
  let day = calStart;
  while (day <= calEnd) {
    const week: Date[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(day);
      day = addDays(day, 1);
    }
    weeks.push(week);
  }

  const popoverEvents = overflowPopover ? eventsByDate[overflowPopover.dateKey] || [] : [];
  const popoverGhosts = overflowPopover ? ghostsByDate[overflowPopover.dateKey] || [] : [];

  // 根据月历网格真实像素高度动态计算每格可安全容纳的任务条数量，确保既一屏铺满、又绝不溢出
  const rowHeight = gridHeight > 0 ? gridHeight / weeks.length : 132;
  const computeMaxVisible = (totalCount: number, hasInlineInput: boolean) => {
    const overhead = 40 + (hasInlineInput ? 26 : 0); // p-1.5 (12) + header (28) + optional input (26)
    const avail = Math.max(24, rowHeight - overhead);
    const chipStep = 24; // 21px chip + 3px gap
    const overflowRow = 18;
    // 若全部条目都能直接放下，无需留出「+N 项」行
    if (totalCount * chipStep - 3 <= avail) return totalCount;
    return Math.max(1, Math.floor((avail - overflowRow + 3) / chipStep));
  };

  return (
    <DndContext sensors={sensors} onDragStart={handleDragStart} onDragEnd={handleDragEnd}>
      <div className="flex-1 min-h-0 flex gap-4 px-6 md:px-9">
        <div className="pb-4 flex-1 min-w-0 min-h-0 flex flex-col">
          {/* Day headers */}
          <div className="grid grid-cols-7 mb-1 shrink-0">
            {dayNames.map((name) => (
              <div
                key={name}
                className="text-center text-[11px] text-[var(--ink-tertiary)] py-1 font-medium tracking-wider"
              >
                {name}
              </div>
            ))}
          </div>

          {/* Calendar grid — 始终严丝合缝铺满当前视口（零裁切、零滚动），单元格内按行高动态折算 +N 项 */}
          <div
            ref={gridRef}
            className="flex-1 min-h-0 border border-[var(--line-hairline)] rounded-xl bg-[var(--surface-elevated)] overflow-hidden grid"
            style={{
              gridTemplateRows: `repeat(${weeks.length}, minmax(0, 1fr))`,
            }}
          >
            {weeks.map((week, wi) => (
              <div
                key={wi}
                className="grid grid-cols-7 min-h-0 border-b border-[var(--line-hairline)] last:border-b-0"
              >
                {week.map((d, di) => {
                  const dateKey = format(d, 'yyyy-MM-dd');
                  const dayEvents = eventsByDate[dateKey] || [];
                  const dayGhosts = ghostsByDate[dateKey] || [];
                  const combined = [...dayEvents, ...dayGhosts];
                  const activeCount = dayEvents.filter((ev) => !ev.task.is_completed).length;
                  const overloaded = activeCount >= 4;
                  const isCurrentMonth = d.getMonth() === currentDate.getMonth();
                  const isTodayDate = isToday(d);
                  const isWeekend = d.getDay() === 0 || d.getDay() === 6;
                  const holidayName = getHolidayName(dateKey);

                  return (
                    <DroppableDay
                      key={di}
                      dateKey={dateKey}
                      isCurrentMonth={isCurrentMonth}
                      isWeekend={isWeekend}
                    >
                      <div className="flex items-center justify-between gap-1 mb-1 shrink-0">
                        <div className="flex items-center gap-1 min-w-0">
                          <button
                            type="button"
                            onClick={() => goToDay(d)}
                            title="进入当日视图"
                            className={cn(
                              'text-[12px] w-6 h-6 flex items-center justify-center rounded-full tabular-nums transition-colors cursor-pointer shrink-0',
                              isTodayDate
                                ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] font-semibold'
                                : isCurrentMonth
                                  ? 'text-[var(--ink-primary)] font-medium hover:bg-[var(--surface-active)]'
                                  : 'text-[var(--ink-muted)] hover:bg-[var(--surface-active)]',
                            )}
                          >
                            {d.getDate()}
                          </button>
                          {holidayName && (
                            <span className="text-[10px] text-[var(--signal-warning)] truncate">
                              {holidayName}
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {activeCount > 0 && (
                            <span
                              title={overloaded ? `当日待办 ${activeCount} 项，负荷较高` : `待办 ${activeCount} 项`}
                              className={cn(
                                'text-[10.5px] tabular-nums px-1 rounded',
                                overloaded
                                  ? 'bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] font-medium'
                                  : 'text-[var(--ink-muted)]',
                              )}
                            >
                              {activeCount}
                            </span>
                          )}
                          <button
                            type="button"
                            aria-label={`在 ${dateKey} 添加任务`}
                            title={`在 ${dateKey} 快速添加任务`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setInlineAddDate(inlineAddDate === dateKey ? null : dateKey);
                              setInlineTitle('');
                            }}
                            className="w-5 h-5 rounded flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-active)] opacity-0 group-hover/cell:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      </div>

                      {inlineAddDate === dateKey && (
                        <form
                          className="mb-1"
                          onSubmit={(e) => {
                            e.preventDefault();
                            submitInlineCreate(dateKey, inlineTitle, () => {
                              setInlineAddDate(null);
                              setInlineTitle('');
                            });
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
                                containerClassName="w-full rounded border border-[var(--line-strong)] bg-[var(--surface-elevated)] px-1.5 py-0.5"
                                className="text-[11.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                              />
                            );
                          })()}
                        </form>
                      )}

                      {(() => {
                        const maxVisible = computeMaxVisible(
                          combined.length,
                          inlineAddDate === dateKey,
                        );
                        return (
                          <div
                            className="space-y-[3px] flex-1 min-h-0 overflow-hidden"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {combined.slice(0, maxVisible).map((ev, idx) =>
                              ev.isGhost ? (
                                <GhostTaskChip key={`ghost-${ev.task.id}-${idx}`} ev={ev} />
                              ) : (
                                <DraggableTask
                                  key={ev.task.id}
                                  ev={ev}
                                  dateKey={dateKey}
                                  tagColor={ev.task.tag_ids?.[0] ? tagMap.get(ev.task.tag_ids[0])?.color : undefined}
                                  isOverdue={!ev.task.is_completed && dateKey < today}
                                />
                              ),
                            )}
                            {combined.length > maxVisible && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const popW = 308;
                                  const popH = 320;
                                  const left = Math.max(
                                    12,
                                    Math.min(rect.left, window.innerWidth - popW - 12),
                                  );
                                  const top =
                                    rect.bottom + popH + 12 > window.innerHeight
                                      ? Math.max(12, rect.top - popH - 6)
                                      : rect.bottom + 6;
                                  setPopoverAddTitle('');
                                  setOverflowPopover({ dateKey, date: d, pos: { top, left } });
                                }}
                                className="block text-[11px] leading-[16px] text-[var(--accent-ink)] hover:underline pl-1.5 font-medium tabular-nums transition-colors cursor-pointer"
                              >
                                +{combined.length - maxVisible} 项
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </DroppableDay>
                  );
                })}
              </div>
            ))}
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

      {/* Month Overflow Popover（就地展开当日全部任务，不打断月度浏览） */}
      {overflowPopover && (
        <Portal>
          <div
            className="fixed inset-0 z-[190]"
            onClick={() => setOverflowPopover(null)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-label={`${overflowPopover.dateKey} 全部任务`}
            className={cn(
              'fixed z-[200] w-[308px] max-w-[92vw] rounded-xl overflow-hidden',
              menuSurface(),
            )}
            style={overflowPopover.pos}
          >
            <div className="px-3.5 py-2.5 border-b border-[var(--line-hairline)] flex items-center justify-between gap-2">
              <div className="text-[13px] font-semibold text-[var(--ink-primary)] tabular-nums">
                {overflowPopover.date.getMonth() + 1}月{overflowPopover.date.getDate()}日
                <span className="ml-1.5 text-[11.5px] font-normal text-[var(--ink-tertiary)]">
                  共 {popoverEvents.length} 项
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    const target = overflowPopover.date;
                    setOverflowPopover(null);
                    goToDay(target);
                  }}
                  className="text-[11.5px] text-[var(--accent-ink)] hover:underline px-1.5 py-0.5 cursor-pointer"
                >
                  日视图
                </button>
                <button
                  type="button"
                  aria-label="关闭浮层"
                  onClick={() => setOverflowPopover(null)}
                  className="p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] cursor-pointer"
                >
                  <X size={13} />
                </button>
              </div>
            </div>

            <div className="max-h-[240px] overflow-y-auto scroll-popover divide-y divide-[var(--line-hairline)]">
              {popoverEvents.map((ev) => {
                const dueTime = extractDueTime(ev.task.due_date);
                const tag = ev.task.tag_ids?.[0] ? tagMap.get(ev.task.tag_ids[0]) : undefined;
                return (
                  <div
                    key={ev.task.id}
                    className="flex items-center gap-2 px-3.5 py-2 hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    <button
                      type="button"
                      aria-label={ev.task.is_completed ? '取消完成' : '标记完成'}
                      onClick={() =>
                        updateTask.mutate({
                          id: ev.task.id,
                          is_completed: !ev.task.is_completed,
                        })
                      }
                      className={cn(
                        'w-4 h-4 rounded-full border-[1.5px] flex items-center justify-center shrink-0 transition-colors cursor-pointer',
                        ev.task.is_completed
                          ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--action-primary-ink)]'
                          : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
                      )}
                    >
                      {ev.task.is_completed && <Check size={10} strokeWidth={2.4} />}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOverflowPopover(null);
                        setSelectedTaskId(ev.task.id);
                      }}
                      className={cn(
                        'flex-1 min-w-0 text-left text-[12.5px] truncate cursor-pointer',
                        ev.task.is_completed
                          ? 'line-through text-[var(--ink-muted)]'
                          : 'text-[var(--ink-primary)]',
                      )}
                    >
                      {dueTime && (
                        <span className="mr-1.5 text-[11px] tabular-nums text-[var(--ink-tertiary)]">
                          {dueTime}
                        </span>
                      )}
                      {ev.title}
                    </button>
                    {tag && (
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        title={tag.name}
                        style={{ backgroundColor: tag.color }}
                      />
                    )}
                  </div>
                );
              })}
              {popoverGhosts.map((ev, idx) => (
                <div
                  key={`pop-ghost-${ev.task.id}-${idx}`}
                  className="flex items-center gap-2 px-3.5 py-2 text-[12px] text-[var(--ink-tertiary)]"
                >
                  <Repeat size={11} className="shrink-0" />
                  <span className="flex-1 truncate">{ev.title}</span>
                  <span className="text-[10.5px]">预计周期</span>
                </div>
              ))}
            </div>

            <form
              className="p-2.5 border-t border-[var(--line-hairline)] flex items-center gap-1.5"
              onSubmit={(e) => {
                e.preventDefault();
                submitInlineCreate(overflowPopover.dateKey, popoverAddTitle, () => {
                  setPopoverAddTitle('');
                });
              }}
            >
              {(() => {
                const popNlp = popoverAddTitle.trim()
                  ? parseTaskInput(popoverAddTitle, tags ?? [], { baseDate: overflowPopover.dateKey })
                  : null;
                return (
                  <NlpHighlightInput
                    value={popoverAddTitle}
                    spans={popNlp?.spans ?? []}
                    unmatchedTagNames={popNlp?.unmatchedTagNames ?? []}
                    onChange={(e) => setPopoverAddTitle(e.target.value)}
                    placeholder="在这一天快速添加..."
                    containerClassName="rounded-md border border-[var(--line-subtle)] bg-[var(--surface-recessed)] px-2 py-1 focus-within:border-[var(--line-strong)]"
                    className="text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                  />
                );
              })()}
              <button
                type="submit"
                className="px-2.5 py-1 rounded-md text-[11.5px] font-medium bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] cursor-pointer"
              >
                添加
              </button>
            </form>
          </div>
        </Portal>
      )}

      {/* Drag overlay */}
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
