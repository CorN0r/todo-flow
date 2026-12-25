import { create } from 'zustand';
import type { SortMode } from '../components/shared/PageTitle';
import type { PlannedRange } from '../lib/dateRanges';
import { DEFAULT_TASK_STATUS_FILTER, type TaskStatusFilter } from '../lib/taskStatusFilter';

type Theme = 'light' | 'dark' | 'system' | 'glass' | 'warm' | 'lumina';

// 地址只表达“看哪一批任务”,视图是这一份全局状态:选了看板,换到别的范围也还是看板
export type TaskViewMode = 'list' | 'wall' | 'unified' | 'kanban' | 'matrix';
const TASK_VIEW_MODES: readonly TaskViewMode[] = ['list', 'wall', 'unified', 'kanban', 'matrix'];

export function parseTaskViewMode(value: string | null): TaskViewMode {
  return TASK_VIEW_MODES.includes(value as TaskViewMode) ? (value as TaskViewMode) : 'list';
}

export type KanbanGroupBy = 'date' | 'status' | 'priority' | 'tag';
const KANBAN_GROUPS: readonly KanbanGroupBy[] = ['date', 'status', 'priority', 'tag'];

export function parseKanbanGroupBy(value: string | null): KanbanGroupBy {
  return KANBAN_GROUPS.includes(value as KanbanGroupBy) ? (value as KanbanGroupBy) : 'date';
}

export type MatrixUrgentDays = 0 | 3 | 7;
const MATRIX_URGENT_DAYS: readonly MatrixUrgentDays[] = [0, 3, 7];

export function parseMatrixUrgentDays(value: string | null): MatrixUrgentDays {
  if (value === null) return 3;
  const parsed = Number(value);
  return MATRIX_URGENT_DAYS.includes(parsed as MatrixUrgentDays) ? (parsed as MatrixUrgentDays) : 3;
}

interface UIState {
  sidebarOpen: boolean;
  toggleSidebar: () => void;
  setSidebarOpen: (open: boolean) => void;

  selectedTaskId: string | null;
  setSelectedTaskId: (id: string | null) => void;

  isDetailDirty: boolean;
  setIsDetailDirty: (dirty: boolean) => void;
  detailSaveStatus: 'idle' | 'saving' | 'saved';
  setDetailSaveStatus: (status: 'idle' | 'saving' | 'saved') => void;

  commandPaletteOpen: boolean;
  setCommandPaletteOpen: (open: boolean) => void;

  aiIntakeOpen: boolean;
  openAiIntake: (initialText?: string) => void;
  closeAiIntake: () => void;

  theme: Theme;
  setTheme: (theme: Theme) => void;
  resolvedTheme: 'light' | 'dark';

  sortMode: SortMode;
  setSortMode: (mode: SortMode) => void;

  taskStatusFilter: TaskStatusFilter;
  taskStatusFilterScope: string | null;
  taskStatusFiltersByScope: Record<string, TaskStatusFilter>;
  lastStatusOverrideKey: string | null;
  setTaskStatusFilter: (filter: TaskStatusFilter) => void;
  activateTaskStatusFilterScope: (
    scope: string,
    overrideFilter?: TaskStatusFilter,
    overrideKey?: string,
  ) => void;

  // 侧边栏“计划”指向的范围:只在本次会话内记住,重启后回到默认
  lastPlannedRange: PlannedRange;
  setLastPlannedRange: (range: PlannedRange) => void;

  taskViewMode: TaskViewMode;
  setTaskViewMode: (mode: TaskViewMode) => void;

  kanbanGroupBy: KanbanGroupBy;
  setKanbanGroupBy: (groupBy: KanbanGroupBy) => void;

  matrixUrgentDays: MatrixUrgentDays;
  setMatrixUrgentDays: (days: MatrixUrgentDays) => void;

  globalSubtasksExpanded: boolean;
  toggleGlobalSubtasksExpanded: () => void;

  showQuickAdd: boolean;
  setShowQuickAdd: (show: boolean) => void;

  selectionMode: boolean;
  selectedTaskIds: Set<string>;
  selectableIds: string[];
  setSelectableIds: (ids: string[]) => void;
  enterSelectionMode: (taskId?: string) => void;
  exitSelectionMode: () => void;
  toggleTaskSelection: (id: string) => void;
  selectAllTasks: (ids: string[]) => void;

  // 可视化整理模式：临时专注态，不持久化，退出或切路由自动归位
  organizeMode: boolean;
  sidebarOpenBeforeOrganize: boolean | null;
  enterOrganizeMode: () => void;
  exitOrganizeMode: () => void;
}

function getResolvedTheme(theme: Theme): 'light' | 'dark' {
  if (theme === 'system') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  if (theme === 'glass' || theme === 'warm') return 'dark';
  if (theme === 'lumina') return 'light';
  return theme;
}

export const useUIStore = create<UIState>((set, get) => ({
  sidebarOpen: true,
  toggleSidebar: () => set((s) => ({
    sidebarOpen: !s.sidebarOpen,
    ...(s.organizeMode ? { sidebarOpenBeforeOrganize: null } : {}),
  })),
  setSidebarOpen: (open) => set((s) => ({
    sidebarOpen: open,
    ...(s.organizeMode ? { sidebarOpenBeforeOrganize: null } : {}),
  })),

  selectedTaskId: null,
  setSelectedTaskId: (id) => set({ selectedTaskId: id }),

  isDetailDirty: false,
  setIsDetailDirty: (dirty) => set({ isDetailDirty: dirty }),

  detailSaveStatus: 'idle',
  setDetailSaveStatus: (status) => set({ detailSaveStatus: status }),

  commandPaletteOpen: false,
  setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),

  aiIntakeOpen: false,
  openAiIntake: (initialText) => {
    if (initialText && initialText.trim()) {
      void import('./intakeStore').then(({ useIntakeStore }) => {
        const cur = useIntakeStore.getState().rawText;
        const next = cur.trim() ? `${cur.trim()}\n\n${initialText.trim()}` : initialText.trim();
        useIntakeStore.getState().setRawText(next);
      });
    }
    set({ aiIntakeOpen: true, commandPaletteOpen: false });
  },
  closeAiIntake: () => set({ aiIntakeOpen: false }),

  theme: (localStorage.getItem('theme') as Theme) || 'system',
  setTheme: (theme) => { localStorage.setItem('theme', theme); set({ theme, resolvedTheme: getResolvedTheme(theme) }); },
  resolvedTheme: getResolvedTheme((localStorage.getItem('theme') as Theme) || 'system'),

  sortMode: 'manual',
  setSortMode: (sortMode) => set({ sortMode }),

  taskStatusFilter: DEFAULT_TASK_STATUS_FILTER,
  taskStatusFilterScope: null,
  taskStatusFiltersByScope: {},
  lastStatusOverrideKey: null,
  setTaskStatusFilter: (taskStatusFilter) => set((s) => ({
    taskStatusFilter,
    ...(s.taskStatusFilterScope
      ? {
          taskStatusFiltersByScope: {
            ...s.taskStatusFiltersByScope,
            [s.taskStatusFilterScope]: taskStatusFilter,
          },
        }
      : {}),
  })),
  activateTaskStatusFilterScope: (scope, overrideFilter, overrideKey) => set((s) => {
    const nextOverrideKey = overrideKey ?? s.lastStatusOverrideKey;
    if (overrideFilter) {
      return {
        taskStatusFilterScope: scope,
        taskStatusFilter: overrideFilter,
        taskStatusFiltersByScope: {
          ...s.taskStatusFiltersByScope,
          [scope]: overrideFilter,
        },
        lastStatusOverrideKey: nextOverrideKey,
      };
    }
    if (s.taskStatusFilterScope === scope) {
      if (s.taskStatusFiltersByScope[scope] === s.taskStatusFilter) return {};
      return {
        taskStatusFiltersByScope: {
          ...s.taskStatusFiltersByScope,
          [scope]: s.taskStatusFilter,
        },
      };
    }
    const nextFilter = s.taskStatusFilterScope === null
      ? s.taskStatusFilter
      : (s.taskStatusFiltersByScope[scope] ?? DEFAULT_TASK_STATUS_FILTER);
    return {
      taskStatusFilterScope: scope,
      taskStatusFilter: nextFilter,
      taskStatusFiltersByScope: {
        ...s.taskStatusFiltersByScope,
        [scope]: nextFilter,
      },
      lastStatusOverrideKey: nextOverrideKey,
    };
  }),

  lastPlannedRange: 'this-week',
  setLastPlannedRange: (lastPlannedRange) => set({ lastPlannedRange }),

  taskViewMode: parseTaskViewMode(localStorage.getItem('taskViewMode')),
  setTaskViewMode: (taskViewMode) => {
    // 一体式在右侧分栏里显示任务,不开侧边详情;离开时清掉选中,免得详情面板突然弹出
    if (get().taskViewMode === 'unified' && taskViewMode !== 'unified') get().setSelectedTaskId(null);
    // 看板与四象限没有批量选择
    if (taskViewMode === 'kanban' || taskViewMode === 'matrix') get().exitSelectionMode();
    if (get().organizeMode) get().exitOrganizeMode();
    localStorage.setItem('taskViewMode', taskViewMode);
    set({ taskViewMode });
  },

  kanbanGroupBy: parseKanbanGroupBy(localStorage.getItem('kanbanGroupBy')),
  setKanbanGroupBy: (kanbanGroupBy) => {
    localStorage.setItem('kanbanGroupBy', kanbanGroupBy);
    set({ kanbanGroupBy });
  },

  matrixUrgentDays: parseMatrixUrgentDays(localStorage.getItem('matrixUrgentDays')),
  setMatrixUrgentDays: (matrixUrgentDays) => {
    localStorage.setItem('matrixUrgentDays', String(matrixUrgentDays));
    set({ matrixUrgentDays });
  },

  globalSubtasksExpanded: false,
  toggleGlobalSubtasksExpanded: () => set((s) => ({ globalSubtasksExpanded: !s.globalSubtasksExpanded })),

  showQuickAdd: false,
  setShowQuickAdd: (show) => set({ showQuickAdd: show }),

  selectionMode: false,
  selectedTaskIds: new Set<string>(),
  selectableIds: [] as string[],
  setSelectableIds: (selectableIds) => set((state) => {
    const visibleIds = new Set(selectableIds);
    const selectedTaskIds = new Set([...state.selectedTaskIds].filter((id) => visibleIds.has(id)));
    return { selectableIds, selectedTaskIds };
  }),
  enterSelectionMode: (taskId) => set((s) => {
    const next = new Set(s.selectedTaskIds);
    if (taskId) next.add(taskId);
    const restoredSidebar = s.organizeMode && s.sidebarOpenBeforeOrganize !== null
      ? s.sidebarOpenBeforeOrganize
      : s.sidebarOpen;
    return {
      selectionMode: true,
      organizeMode: false,
      sidebarOpen: restoredSidebar,
      sidebarOpenBeforeOrganize: null,
      selectedTaskIds: next,
    };
  }),
  exitSelectionMode: () => set({ selectionMode: false, selectedTaskIds: new Set() }),
  toggleTaskSelection: (id) => set((s) => {
    const next = new Set(s.selectedTaskIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    return { selectedTaskIds: next };
  }),
  selectAllTasks: (ids) => set((s) => {
    const next = new Set(s.selectedTaskIds);
    const allSelected = ids.every((id) => next.has(id));
    if (allSelected) {
      ids.forEach((id) => next.delete(id));
    } else {
      ids.forEach((id) => next.add(id));
    }
    return { selectedTaskIds: next };
  }),

  organizeMode: false,
  sidebarOpenBeforeOrganize: null,
  enterOrganizeMode: () => set((s) => ({
    organizeMode: true,
    sidebarOpenBeforeOrganize: s.organizeMode ? s.sidebarOpenBeforeOrganize : s.sidebarOpen,
    sidebarOpen: false,
    selectionMode: false,
    selectedTaskIds: new Set(),
    showQuickAdd: false,
    selectedTaskId: null,
  })),
  exitOrganizeMode: () => set((s) => ({
    organizeMode: false,
    sidebarOpen: s.sidebarOpenBeforeOrganize ?? s.sidebarOpen,
    sidebarOpenBeforeOrganize: null,
  })),
}));
