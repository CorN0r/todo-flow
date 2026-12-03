import { create } from 'zustand';
import { addMonths, addWeeks, addDays, startOfMonth, format } from '../lib/date';

export type ViewMode = 'month' | 'week' | 'day';
export type WeekStartsOn = 0 | 1;

const WEEK_START_KEY = 'calendarWeekStartsOn';
const HIDE_COMPLETED_KEY = 'calendarHideCompleted';
const SHOW_GHOSTS_KEY = 'calendarShowGhosts';
const SHOW_SUBTASKS_KEY = 'calendarShowSubtasks';
const BACKLOG_OPEN_KEY = 'calendarBacklogOpen';

function readWeekStartsOn(): WeekStartsOn {
  try {
    const raw = localStorage.getItem(WEEK_START_KEY);
    if (raw === '0') return 0;
  } catch { /* ignore */ }
  return 1; // 默认周一为始，对齐回顾页与中文桌面使用习惯
}

function readBool(key: string, fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(key);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch { /* ignore */ }
  return fallback;
}

function writeStorage(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch { /* ignore */ }
}

interface CalendarState {
  currentDate: Date;
  viewMode: ViewMode;
  weekStartsOn: WeekStartsOn;
  hideCompleted: boolean;
  showGhosts: boolean;
  showSubtasks: boolean;
  backlogOpen: boolean;
  tagFilterId: string | null;
  setCurrentDate: (date: Date) => void;
  setViewMode: (mode: ViewMode) => void;
  setWeekStartsOn: (day: WeekStartsOn) => void;
  toggleWeekStartsOn: () => void;
  toggleHideCompleted: () => void;
  toggleShowGhosts: () => void;
  toggleShowSubtasks: () => void;
  toggleBacklogOpen: () => void;
  setTagFilterId: (tagId: string | null) => void;
  goNext: (modeOverride?: ViewMode) => void;
  goPrev: (modeOverride?: ViewMode) => void;
  goToday: () => void;
  currentMonthKey: string; // YYYY-MM format for query cache
}

export const useCalendarStore = create<CalendarState>((set, get) => ({
  currentDate: new Date(),
  viewMode: 'month',
  weekStartsOn: readWeekStartsOn(),
  hideCompleted: readBool(HIDE_COMPLETED_KEY, false),
  showGhosts: readBool(SHOW_GHOSTS_KEY, true),
  showSubtasks: readBool(SHOW_SUBTASKS_KEY, true),
  backlogOpen: readBool(BACKLOG_OPEN_KEY, false),
  tagFilterId: null,

  setCurrentDate: (date) =>
    set({ currentDate: date, currentMonthKey: format(startOfMonth(date), 'yyyy-MM') }),
  setViewMode: (mode) => set({ viewMode: mode }),

  setWeekStartsOn: (weekStartsOn) => {
    writeStorage(WEEK_START_KEY, String(weekStartsOn));
    set({ weekStartsOn });
  },
  toggleWeekStartsOn: () => {
    const next: WeekStartsOn = get().weekStartsOn === 1 ? 0 : 1;
    writeStorage(WEEK_START_KEY, String(next));
    set({ weekStartsOn: next });
  },

  toggleHideCompleted: () => {
    const next = !get().hideCompleted;
    writeStorage(HIDE_COMPLETED_KEY, next ? '1' : '0');
    set({ hideCompleted: next });
  },

  toggleShowGhosts: () => {
    const next = !get().showGhosts;
    writeStorage(SHOW_GHOSTS_KEY, next ? '1' : '0');
    set({ showGhosts: next });
  },

  toggleShowSubtasks: () => {
    const next = !get().showSubtasks;
    writeStorage(SHOW_SUBTASKS_KEY, next ? '1' : '0');
    set({ showSubtasks: next });
  },

  toggleBacklogOpen: () => {
    const next = !get().backlogOpen;
    writeStorage(BACKLOG_OPEN_KEY, next ? '1' : '0');
    set({ backlogOpen: next });
  },

  setTagFilterId: (tagFilterId) => set({ tagFilterId }),

  goNext: (modeOverride) => {
    const { currentDate, viewMode } = get();
    const activeMode = modeOverride ?? viewMode;
    const next =
      activeMode === 'month'
        ? addMonths(currentDate, 1)
        : activeMode === 'week'
          ? addWeeks(currentDate, 1)
          : addDays(currentDate, 1);
    set({
      currentDate: next,
      viewMode: activeMode,
      currentMonthKey: format(startOfMonth(next), 'yyyy-MM'),
    });
  },

  goPrev: (modeOverride) => {
    const { currentDate, viewMode } = get();
    const activeMode = modeOverride ?? viewMode;
    const prev =
      activeMode === 'month'
        ? addMonths(currentDate, -1)
        : activeMode === 'week'
          ? addWeeks(currentDate, -1)
          : addDays(currentDate, -1);
    set({
      currentDate: prev,
      viewMode: activeMode,
      currentMonthKey: format(startOfMonth(prev), 'yyyy-MM'),
    });
  },

  goToday: () => {
    const today = new Date();
    set({ currentDate: today, currentMonthKey: format(startOfMonth(today), 'yyyy-MM') });
  },

  currentMonthKey: format(startOfMonth(new Date()), 'yyyy-MM'),
}));
