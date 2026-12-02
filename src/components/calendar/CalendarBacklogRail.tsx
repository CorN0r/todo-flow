import { useMemo } from 'react';
import { useDraggable } from '@dnd-kit/core';
import { CSS } from '@dnd-kit/utilities';
import { Inbox, GripVertical } from 'lucide-react';
import { cn } from '../../lib/cn';
import { todayISO, withPreservedTime } from '../../lib/date';
import { extractDueTime } from '../../lib/calendarHelpers';
import { PRIORITY_HEX } from '../../lib/priority';
import { useUIStore } from '../../stores/uiStore';
import { useUpdateTask } from '../../hooks/useTasks';
import type { Task } from '../../types/task';
import type { TagWithCount } from '../../types/tag';
import { toast } from 'sonner';

function DraggableBacklogItem({
  task,
  isOverdue,
  tag,
}: {
  task: Task;
  isOverdue: boolean;
  tag?: TagWithCount;
}) {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `backlog-${task.id}`,
    data: {
      taskId: task.id,
      fromDate: task.due_date ? task.due_date.slice(0, 10) : null,
      originalDueDate: task.due_date,
      title: task.title,
    },
  });
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const style = transform ? { transform: CSS.Translate.toString(transform) } : undefined;
  const dueTime = extractDueTime(task.due_date);

  return (
    <div ref={setNodeRef} style={style} className={cn(isDragging && 'opacity-35')}>
      <div
        {...attributes}
        {...listeners}
        onClick={() => setSelectedTaskId(task.id)}
        className={cn(
          'group rounded-lg border px-2.5 py-2 transition-colors cursor-grab active:cursor-grabbing',
          isOverdue
            ? 'border-[var(--signal-danger-border)] bg-[var(--signal-danger-soft)] hover:brightness-95'
            : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/55 hover:bg-[var(--surface-hover)]',
        )}
      >
        <div className="flex items-start gap-1.5">
          <GripVertical
            size={12}
            className="mt-0.5 shrink-0 text-[var(--ink-muted)] opacity-55 group-hover:opacity-90"
          />
          <div className="flex-1 min-w-0">
            <p className="text-[12px] font-medium text-[var(--ink-primary)] leading-snug line-clamp-2">
              {task.title}
            </p>
            <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--ink-tertiary)] flex-wrap">
              {isOverdue && task.due_date && (
                <span className="text-[var(--signal-danger)] tabular-nums font-medium">
                  {task.due_date.slice(5, 10)}
                  {dueTime ? ` ${dueTime}` : ''}
                </span>
              )}
              {tag && (
                <span className="inline-flex items-center gap-1 truncate max-w-[110px]">
                  <span
                    className="w-1.5 h-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: tag.color }}
                  />
                  <span className="truncate">{tag.name}</span>
                </span>
              )}
              {task.priority > 0 && (
                <span
                  className="w-1.5 h-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: PRIORITY_HEX[task.priority] }}
                />
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

interface CalendarBacklogRailProps {
  tasks: Task[];
  tagMap: Map<string, TagWithCount>;
  tagFilterId: string | null;
}

export function CalendarBacklogRail({
  tasks,
  tagMap,
  tagFilterId,
}: CalendarBacklogRailProps) {
  const today = todayISO();
  const updateTask = useUpdateTask();

  const { overdue, unscheduled } = useMemo(() => {
    const overdueList: Task[] = [];
    const unscheduledList: Task[] = [];
    for (const t of tasks) {
      if (t.parent_task_id || t.is_completed || t.is_abandoned || t.is_archived) continue;
      if (tagFilterId && !t.tag_ids.includes(tagFilterId)) continue;
      if (!t.due_date) {
        unscheduledList.push(t);
      } else if (t.due_date.slice(0, 10) < today) {
        overdueList.push(t);
      }
    }
    overdueList.sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''));
    unscheduledList.sort((a, b) => b.priority - a.priority || a.sort_order - b.sort_order);
    return { overdue: overdueList, unscheduled: unscheduledList };
  }, [tasks, tagFilterId, today]);

  const handlePostponeAllOverdue = () => {
    if (overdue.length === 0) return;
    overdue.forEach((task) => {
      updateTask.mutate({
        id: task.id,
        due_date: withPreservedTime(today, task.due_date),
      });
    });
    toast.success(`已将 ${overdue.length} 项逾期任务顺延到今天`);
  };

  return (
    <aside
      aria-label="待排期抽屉"
      className="w-[248px] shrink-0 rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] flex flex-col overflow-hidden mb-4"
    >
      <div className="px-3.5 py-2.5 border-b border-[var(--line-hairline)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Inbox size={13.5} className="text-[var(--ink-tertiary)] shrink-0" />
          <span className="text-[12.5px] font-medium text-[var(--ink-primary)] truncate">
            待排期
          </span>
        </div>
        <span className="text-[11px] text-[var(--ink-muted)] shrink-0">拖入左侧日历</span>
      </div>

      <div className="flex-1 overflow-y-auto scroll-panel pl-2.5 pr-1 py-2.5 space-y-4">
        {overdue.length > 0 && (
          <div>
            <div className="flex items-center justify-between px-1 mb-1.5">
              <span className="text-[11.5px] font-medium text-[var(--signal-danger)] tabular-nums">
                已逾期 · {overdue.length}
              </span>
              <button
                type="button"
                onClick={handlePostponeAllOverdue}
                className="text-[11px] text-[var(--accent-ink)] hover:underline cursor-pointer"
              >
                全顺延今天
              </button>
            </div>
            <div className="space-y-1.5">
              {overdue.map((task) => (
                <DraggableBacklogItem
                  key={task.id}
                  task={task}
                  isOverdue
                  tag={task.tag_ids[0] ? tagMap.get(task.tag_ids[0]) : undefined}
                />
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="px-1 mb-1.5 flex items-center justify-between">
            <span className="text-[11.5px] font-medium text-[var(--ink-tertiary)] tabular-nums">
              未设日期 · {unscheduled.length}
            </span>
          </div>
          {unscheduled.length > 0 ? (
            <div className="space-y-1.5">
              {unscheduled.map((task) => (
                <DraggableBacklogItem
                  key={task.id}
                  task={task}
                  isOverdue={false}
                  tag={task.tag_ids[0] ? tagMap.get(task.tag_ids[0]) : undefined}
                />
              ))}
            </div>
          ) : (
            <p className="text-[12px] text-[var(--ink-muted)] text-center py-6">
              {overdue.length === 0 ? '所有待办都已排期' : '没有未设日期的任务'}
            </p>
          )}
        </div>
      </div>
    </aside>
  );
}
