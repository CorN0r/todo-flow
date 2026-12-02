import { cn } from '../../lib/cn';
import { isOverdue } from '../../lib/date';
import { useUpdateTask } from '../../hooks/useTasks';
import { DatePicker } from '../shared/DatePicker';
import type { Task } from '../../types/task';

/** 子任务截止日期:父任务同款柔和日期样式,点击弹日历编辑。无日期时由调用方控制悬停浮现。 */
export function SubtaskDateChip({ child, emptyTriggerClassName }: { child: Task; emptyTriggerClassName?: string }) {
  const updateTask = useUpdateTask();
  const overdue = !child.is_completed && child.due_date ? isOverdue(child.due_date) : false;

  return (
    <DatePicker
      value={child.due_date || ''}
      onChange={(v) => updateTask.mutate({ id: child.id, due_date: v })}
      showTime
      compact={!!child.due_date}
      hideClear
      iconOnly={child.due_date ? undefined : true}
      triggerClassName={child.due_date ? cn(
        '!gap-1 !border-0 text-[11.5px] shrink-0 cursor-pointer transition-colors tabular-nums',
        overdue
          ? '!px-1.5 !py-0.5 !rounded-md !bg-[var(--signal-danger-soft)] !text-[var(--signal-danger)] !font-medium'
          : '!px-0 !py-0 !bg-transparent !rounded-none !font-normal !text-[var(--ink-tertiary)] hover:!text-[var(--ink-primary)]',
      ) : emptyTriggerClassName}
    />
  );
}
