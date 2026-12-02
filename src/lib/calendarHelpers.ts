import type { Task } from '../types/task';
import { addDays, addMonths, format, parseISO } from './date';
import { parseRecurrence } from './recurrence';

export interface CalendarEvent {
  title: string;
  date: string; // YYYY-MM-DD
  task: Task;
  isGhost?: boolean;
}

/** 提取截止日期中的时分部分（如 "2026-12-01 14:30" -> "14:30"），纯日期返回 "" */
export function extractDueTime(dueDate: string | null | undefined): string {
  if (!dueDate || dueDate.length <= 10) return '';
  const match = dueDate.slice(11).trim().match(/^(\d{2}:\d{2})/);
  return match ? match[1] : '';
}

/** 同一天内事件排序：未完成优先 → 带具体时分按时间升序 → 优先级降序 → sort_order 升序 */
export function sortCalendarEvents(events: CalendarEvent[]): CalendarEvent[] {
  return [...events].sort((a, b) => {
    if (a.task.is_completed !== b.task.is_completed) {
      return a.task.is_completed ? 1 : -1;
    }
    const ta = extractDueTime(a.task.due_date);
    const tb = extractDueTime(b.task.due_date);
    if (ta && tb && ta !== tb) return ta.localeCompare(tb);
    if (ta && !tb) return -1;
    if (!ta && tb) return 1;
    if (a.task.priority !== b.task.priority) {
      return b.task.priority - a.task.priority;
    }
    return a.task.sort_order - b.task.sort_order;
  });
}

/**
 * 为周期任务生成 [rangeStart, rangeEnd] 窗口内的未来虚影落点（不改写数据库）。
 * 仅投影严格晚于任务当前 due_date 且不早于 today 的日期。
 */
export function expandRecurringGhosts(
  tasks: Task[],
  rangeStart: string,
  rangeEnd: string,
  today: string,
): Record<string, CalendarEvent[]> {
  const result: Record<string, CalendarEvent[]> = {};
  const minDate = rangeStart > today ? rangeStart : today;
  if (minDate > rangeEnd) return result;

  for (const task of tasks) {
    if (!task.recurrence || !task.due_date || task.is_completed || task.is_abandoned || task.is_archived || task.parent_task_id) {
      continue;
    }
    const config = parseRecurrence(task.recurrence);
    if (!config || config.interval < 1) continue;

    const baseDateStr = task.due_date.slice(0, 10);
    const baseDate = parseISO(baseDateStr);
    if (Number.isNaN(baseDate.getTime())) continue;

    // 防御上限：最多步进 120 次，避免异常超长跨度卡顿
    for (let step = 1; step <= 120; step++) {
      let cursor: Date;
      if (config.type === 'daily') {
        cursor = addDays(baseDate, step * config.interval);
      } else if (config.type === 'weekly') {
        cursor = addDays(baseDate, step * 7 * config.interval);
      } else if (config.type === 'monthly') {
        cursor = addMonths(baseDate, step * config.interval);
      } else if (config.type === 'yearly') {
        cursor = addMonths(baseDate, step * 12 * config.interval);
      } else {
        break;
      }

      const iso = format(cursor, 'yyyy-MM-dd');
      if (iso > rangeEnd) break;
      if (iso > baseDateStr && iso >= minDate) {
        if (!result[iso]) result[iso] = [];
        result[iso].push({
          title: task.title,
          date: iso,
          task,
          isGhost: true,
        });
      }
    }
  }

  return result;
}
