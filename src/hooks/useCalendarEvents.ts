import { useMemo } from 'react';
import { startOfMonth, endOfMonth, startOfWeek, endOfWeek, todayISO } from '../lib/date';
import { useTasks } from './useTasks';
import type { Task } from '../types/task';
import type { WeekStartsOn } from '../stores/calendarStore';
import {
  expandRecurringGhosts,
  sortCalendarEvents,
  type CalendarEvent,
} from '../lib/calendarHelpers';

export type { CalendarEvent };

export interface CalendarEventOptions {
  weekStartsOn?: WeekStartsOn;
  hideCompleted?: boolean;
  showGhosts?: boolean;
  showSubtasks?: boolean;
  tagFilterId?: string | null;
  recurringTasks?: Task[];
}

export function useCalendarEvents(
  currentDate: Date,
  viewMode: 'month' | 'week' | 'day',
  options: CalendarEventOptions = {},
) {
  const {
    weekStartsOn = 1,
    hideCompleted = false,
    showGhosts = false,
    showSubtasks = false,
    tagFilterId = null,
    recurringTasks,
  } = options;

  let from: string;
  let to: string;

  if (viewMode === 'month') {
    const start = startOfWeek(startOfMonth(currentDate), { weekStartsOn });
    const end = endOfWeek(endOfMonth(currentDate), { weekStartsOn });
    from = formatToString(start);
    to = formatToString(end);
  } else if (viewMode === 'week') {
    from = formatToString(startOfWeek(currentDate, { weekStartsOn }));
    to = formatToString(endOfWeek(currentDate, { weekStartsOn }));
  } else {
    from = formatToString(currentDate);
    to = from;
  }

  const { data: tasks } = useTasks({
    due_date_from: from,
    due_date_to: to,
    include_children: showSubtasks,
  });

  const events = useMemo(() => {
    const parentMap = new Map<string, Task>();
    for (const t of recurringTasks ?? []) {
      if (!t.parent_task_id) parentMap.set(t.id, t);
    }
    for (const t of tasks || []) {
      if (!t.parent_task_id) parentMap.set(t.id, t);
    }

    return (tasks || [])
      .filter((t) => {
        if (!t.due_date || t.is_abandoned) return false;
        if (t.parent_task_id && !showSubtasks) return false;
        const d = t.due_date.slice(0, 10);
        if (d < from || d > to) return false;
        if (hideCompleted && t.is_completed) return false;
        if (tagFilterId) {
          const ownMatch = t.tag_ids.includes(tagFilterId);
          const parentMatch = t.parent_task_id
            ? parentMap.get(t.parent_task_id)?.tag_ids.includes(tagFilterId)
            : false;
          if (!ownMatch && !parentMatch) return false;
        }
        return true;
      })
      .map((t) => ({
        title: t.title,
        date: t.due_date!.slice(0, 10),
        task: t,
      }));
  }, [tasks, recurringTasks, showSubtasks, from, to, hideCompleted, tagFilterId]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, CalendarEvent[]> = {};
    for (const ev of events) {
      if (!map[ev.date]) map[ev.date] = [];
      map[ev.date].push(ev);
    }
    for (const key of Object.keys(map)) {
      map[key] = sortCalendarEvents(map[key]);
    }
    return map;
  }, [events]);

  const ghostsByDate = useMemo(() => {
    if (!showGhosts) return {};
    const source = (recurringTasks ?? tasks ?? []).filter((t) => {
      if (!t.recurrence || t.is_completed || t.is_abandoned) return false;
      if (tagFilterId && !t.tag_ids.includes(tagFilterId)) return false;
      return true;
    });
    return expandRecurringGhosts(source, from, to, todayISO());
  }, [showGhosts, recurringTasks, tasks, tagFilterId, from, to]);

  return { events, eventsByDate, ghostsByDate, rangeFrom: from, rangeTo: to };
}

function formatToString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
