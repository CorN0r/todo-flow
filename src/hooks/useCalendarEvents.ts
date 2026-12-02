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
    include_children: false,
  });

  const events = useMemo(() => {
    return (tasks || [])
      .filter((t) => {
        if (!t.due_date || t.parent_task_id || t.is_abandoned) return false;
        if (hideCompleted && t.is_completed) return false;
        if (tagFilterId && !t.tag_ids.includes(tagFilterId)) return false;
        return true;
      })
      .map((t) => ({
        title: t.title,
        date: t.due_date!.slice(0, 10),
        task: t,
      }));
  }, [tasks, hideCompleted, tagFilterId]);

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
