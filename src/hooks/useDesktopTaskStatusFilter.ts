import { useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import type { Task } from '../types/task';
import { todayISO } from '../lib/date';
import {
  DEFAULT_TASK_STATUS_FILTER,
  filterTasksByStatus,
  getTaskStatusCounts,
  type TaskStatusFilter,
} from '../lib/taskStatusFilter';
import { useUIStore } from '../stores/uiStore';

export interface DesktopTaskStatusFilterOptions {
  today?: string;
  scope?: string;
  overrideFilter?: TaskStatusFilter;
  overrideKey?: string;
  extraDetailTaskIds?: ReadonlySet<string>;
}

export function useDesktopTaskStatusFilter(
  tasks: Task[],
  todayOrOptions?: string | DesktopTaskStatusFilterOptions,
  legacyExtraDetailTaskIds?: ReadonlySet<string>,
) {
  const options: DesktopTaskStatusFilterOptions =
    typeof todayOrOptions === 'string' || todayOrOptions === undefined
      ? { today: todayOrOptions ?? todayISO(), extraDetailTaskIds: legacyExtraDetailTaskIds }
      : todayOrOptions;

  const today = options.today ?? todayISO();
  const scope = options.scope;
  const overrideFilter = options.overrideFilter;
  const overrideKey = options.overrideKey;
  const extraDetailTaskIds = options.extraDetailTaskIds;

  const globalFilter = useUIStore((state) => state.taskStatusFilter);
  const activeScope = useUIStore((state) => state.taskStatusFilterScope);
  const scopedFilters = useUIStore((state) => state.taskStatusFiltersByScope);
  const lastOverrideKey = useUIStore((state) => state.lastStatusOverrideKey);
  const setGlobalFilter = useUIStore((state) => state.setTaskStatusFilter);
  const activateScope = useUIStore((state) => state.activateTaskStatusFilterScope);
  const setSelectableIds = useUIStore((state) => state.setSelectableIds);
  const selectedTaskId = useUIStore((state) => state.selectedTaskId);
  const setSelectedTaskId = useUIStore((state) => state.setSelectedTaskId);

  const hasPendingOverride = Boolean(
    overrideFilter && (!overrideKey || overrideKey !== lastOverrideKey),
  );

  // 同步派生当前页面作用域的有效筛选值，避免跨页切换时首帧闪现旧页面筛选或误清空详情面板
  const statusFilter: TaskStatusFilter = scope
    ? hasPendingOverride
      ? overrideFilter!
      : activeScope === scope || activeScope == null
        ? (globalFilter ?? DEFAULT_TASK_STATUS_FILTER)
        : (scopedFilters?.[scope] ?? DEFAULT_TASK_STATUS_FILTER)
    : (globalFilter ?? DEFAULT_TASK_STATUS_FILTER);

  useLayoutEffect(() => {
    if (!scope || typeof activateScope !== 'function') return;
    activateScope(
      scope,
      hasPendingOverride ? overrideFilter : undefined,
      hasPendingOverride ? overrideKey : undefined,
    );
  }, [scope, hasPendingOverride, overrideFilter, overrideKey, activateScope]);

  const setStatusFilter = useCallback(
    (nextFilter: TaskStatusFilter) => {
      if (scope && typeof activateScope === 'function') {
        activateScope(scope, nextFilter);
      } else {
        setGlobalFilter?.(nextFilter);
      }
    },
    [scope, activateScope, setGlobalFilter],
  );

  const statusCounts = useMemo(() => getTaskStatusCounts(tasks, today), [tasks, today]);
  const filteredTasks = useMemo(
    () => filterTasksByStatus(tasks, statusFilter, today),
    [tasks, statusFilter, today],
  );

  useEffect(() => {
    setSelectableIds(filteredTasks.map((task) => task.id));
  }, [filteredTasks, setSelectableIds]);

  useEffect(() => {
    if (
      selectedTaskId
      && !filteredTasks.some(
        (task) => task.id === selectedTaskId || (task.children || []).some((child) => child.id === selectedTaskId),
      )
      && !extraDetailTaskIds?.has(selectedTaskId)
    ) {
      setSelectedTaskId(null);
    }
  }, [filteredTasks, extraDetailTaskIds, selectedTaskId, setSelectedTaskId]);

  return { filteredTasks, statusCounts, statusFilter, setStatusFilter };
}
