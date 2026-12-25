import type { ReorderItem, Task } from '../types/task';
import type { TagWithCount } from '../types/tag';

export type OrganizeScope = 'all' | 'untagged' | 'loose';
export type OrganizeTagDropMode = 'replace' | 'add';

export interface OrganizeFilterState {
  scope: OrganizeScope;
  tagFilter: string | null; // tagId | 'untagged' | null
  query: string;
}

/** 构造父标签 -> [自身及所有后代标签 ID] 映射，用于点击父标签筛选时包含子标签任务 */
export function buildTagDescendantMap(tags: TagWithCount[] | undefined): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  if (!tags) return map;

  const collect = (node: TagWithCount): Set<string> => {
    const ids = new Set<string>([node.id]);
    if (node.children) {
      for (const child of node.children) {
        const sub = collect(child);
        sub.forEach((id) => ids.add(id));
      }
    }
    map.set(node.id, ids);
    return ids;
  };

  for (const root of tags) {
    collect(root);
  }
  return map;
}

/** 严格按全量任务列表判断该任务是否已有子任务（与后端 2 层嵌套校验保持一致） */
export function hasAnySubtasks(allTasks: Task[], taskId: string): boolean {
  return allTasks.some((t) => t.parent_task_id === taskId);
}

/**
 * 校验是否允许将 taskId 移动到 targetParentId 下。
 * - targetParentId === null：提升为独立任务（仅当当前是子任务时有意义）
 * - targetParentId !== null：不能移到自己下、目标不能本身是子任务、被移动任务自身不能有子任务
 */
export function canMoveTaskToParent(
  allTasks: Task[],
  taskId: string,
  targetParentId: string | null,
): boolean {
  const task = allTasks.find((t) => t.id === taskId);
  if (!task) return false;
  if (targetParentId === null) {
    return task.parent_task_id !== null;
  }
  if (targetParentId === taskId) return false;
  const targetParent = allTasks.find((t) => t.id === targetParentId);
  if (!targetParent || targetParent.parent_task_id !== null) return false;
  if (hasAnySubtasks(allTasks, taskId)) return false;
  return true;
}

/** 判断是否允许把任务拖入“新建父任务收纳盒” */
export function canWrapInNewParent(allTasks: Task[], taskId: string): boolean {
  const task = allTasks.find((t) => t.id === taskId);
  if (!task) return false;
  return !hasAnySubtasks(allTasks, taskId);
}

/** 批量校验：所有选中任务是否都能安全移动到目标父任务下 */
export function canBatchMoveToParent(
  allTasks: Task[],
  taskIds: string[],
  targetParentId: string | null,
): boolean {
  if (taskIds.length === 0) return false;
  if (targetParentId === null) {
    return taskIds.some((id) => {
      const t = allTasks.find((item) => item.id === id);
      return !!t && t.parent_task_id !== null;
    });
  }
  return taskIds.every((id) => canMoveTaskToParent(allTasks, id, targetParentId));
}

/** 批量校验：所有选中任务是否都能打包进新建父分组 */
export function canBatchWrapInNewParent(allTasks: Task[], taskIds: string[]): boolean {
  return taskIds.length > 0 && taskIds.every((id) => canWrapInNewParent(allTasks, id));
}

export interface ReparentPlan {
  redoItems: ReorderItem[];
  undoItems: ReorderItem[];
  oldParentId: string | null;
  targetParentId: string | null;
}

/**
 * 计算一次（单条或批量）跨父任务移动 / 精确插入排序所需的 ReorderItem[]，同时返回可一键还原的 undoItems。
 * 以完整的 allTasks 为基准重排目标父级与所有受影响的原父级，避免隐藏/已完成子任务造成 sort_order 碰撞。
 */
export function buildBatchReparentReorderItems(
  allTasks: Task[],
  taskIds: string[],
  targetParentId: string | null,
  insertRefId?: string | null,
  insertAfter = false,
): ReparentPlan | null {
  const uniqueIds = Array.from(new Set(taskIds));
  if (uniqueIds.length === 0) return null;

  const taskMap = new Map(allTasks.map((t) => [t.id, t]));
  const rawMoving = uniqueIds
    .map((id) => taskMap.get(id))
    .filter((t): t is Task => Boolean(t));
  if (rawMoving.length === 0) return null;

  // 若是批量转为独立任务，自动跳过本来就已经是独立任务的项
  const movingTasks =
    targetParentId === null && !insertRefId
      ? rawMoving.filter((t) => t.parent_task_id !== null)
      : rawMoving;
  if (movingTasks.length === 0) return null;

  if (targetParentId !== null) {
    for (const t of movingTasks) {
      if (t.parent_task_id !== targetParentId && !canMoveTaskToParent(allTasks, t.id, targetParentId)) {
        return null;
      }
    }
  }

  // 保持稳定的相对顺序（按原 sort_order 排序）
  const orderedMoving = [...movingTasks].sort((a, b) => a.sort_order - b.sort_order);
  const movingSet = new Set(orderedMoving.map((t) => t.id));
  const allSameAsTarget = orderedMoving.every((t) => t.parent_task_id === targetParentId);
  if (allSameAsTarget && !insertRefId) return null;

  const targetSiblingsBefore = allTasks
    .filter((t) => t.parent_task_id === targetParentId)
    .sort((a, b) => a.sort_order - b.sort_order);
  const targetWithoutMoved = targetSiblingsBefore.filter((t) => !movingSet.has(t.id));

  let insertIndex = targetWithoutMoved.length;
  if (insertRefId && !movingSet.has(insertRefId)) {
    const refIdx = targetWithoutMoved.findIndex((t) => t.id === insertRefId);
    if (refIdx !== -1) {
      insertIndex = insertAfter ? refIdx + 1 : refIdx;
    }
  }

  const nextTargetList = [...targetWithoutMoved];
  nextTargetList.splice(insertIndex, 0, ...orderedMoving);

  if (
    allSameAsTarget &&
    nextTargetList.length === targetSiblingsBefore.length &&
    nextTargetList.every((t, idx) => t.id === targetSiblingsBefore[idx].id)
  ) {
    return null;
  }

  const redoMap = new Map<string, ReorderItem>();
  const undoMap = new Map<string, ReorderItem>();

  for (const t of targetSiblingsBefore) {
    undoMap.set(t.id, {
      id: t.id,
      sort_order: t.sort_order,
      parent_task_id: t.parent_task_id,
    });
  }
  nextTargetList.forEach((t, idx) => {
    redoMap.set(t.id, {
      id: t.id,
      sort_order: idx,
      parent_task_id: targetParentId,
    });
  });

  // 收集所有受影响的旧父级（排除目标父级本身），分别紧凑重排剩余项
  const affectedOldParents = new Set<string | null>();
  for (const t of orderedMoving) {
    if (t.parent_task_id !== targetParentId) {
      affectedOldParents.add(t.parent_task_id);
    }
  }

  for (const oldPid of affectedOldParents) {
    const oldSiblings = allTasks
      .filter((t) => t.parent_task_id === oldPid)
      .sort((a, b) => a.sort_order - b.sort_order);
    for (const t of oldSiblings) {
      undoMap.set(t.id, {
        id: t.id,
        sort_order: t.sort_order,
        parent_task_id: t.parent_task_id,
      });
    }
    const remaining = oldSiblings.filter((t) => !movingSet.has(t.id));
    remaining.forEach((t, idx) => {
      redoMap.set(t.id, {
        id: t.id,
        sort_order: idx,
        parent_task_id: oldPid,
      });
    });
  }

  const firstOldParent = orderedMoving[0].parent_task_id;
  return {
    redoItems: Array.from(redoMap.values()),
    undoItems: Array.from(undoMap.values()),
    oldParentId: allSameAsTarget ? targetParentId : firstOldParent,
    targetParentId,
  };
}

/** 单条移动便捷封装（复用批量逻辑） */
export function buildReparentReorderItems(
  allTasks: Task[],
  taskId: string,
  targetParentId: string | null,
  insertRefId?: string | null,
  insertAfter = false,
): ReparentPlan | null {
  return buildBatchReparentReorderItems(allTasks, [taskId], targetParentId, insertRefId, insertAfter);
}

/** 计算拖拽到标签桶后的新 tag_ids；若无实际变化返回 null */
export function computeOrganizeTagIds(
  currentTagIds: string[],
  targetTagId: string,
  mode: OrganizeTagDropMode,
): string[] | null {
  if (mode === 'replace') {
    if (currentTagIds.length === 1 && currentTagIds[0] === targetTagId) {
      return null;
    }
    return [targetTagId];
  }
  if (currentTagIds.includes(targetTagId)) {
    return null;
  }
  return [...currentTagIds, targetTagId];
}

/** 整理画布内筛选判定（用于任务本身或子任务匹配） */
export function matchesOrganizeFilter(
  task: Task,
  filter: OrganizeFilterState,
  tagDescendantMap: Map<string, Set<string>>,
): boolean {
  const q = filter.query.trim().toLowerCase();
  if (q && !task.title.toLowerCase().includes(q)) {
    return false;
  }
  if (filter.scope === 'untagged' && task.tag_ids.length > 0) {
    return false;
  }
  if (filter.tagFilter === 'untagged' && task.tag_ids.length > 0) {
    return false;
  }
  if (filter.tagFilter && filter.tagFilter !== 'untagged') {
    const matchSet = tagDescendantMap.get(filter.tagFilter) ?? new Set([filter.tagFilter]);
    if (!task.tag_ids.some((id) => matchSet.has(id))) {
      return false;
    }
  }
  return true;
}

/** 任务是否在整理模式中展示（聚焦活跃未完成任务：排除已完成、已归档、已放弃） */
export function isActiveOrganizeTask(task: Task): boolean {
  return !task.is_completed && !task.is_archived && !task.is_abandoned;
}

/** 找出本次批量完成/放弃后，所属父任务已被处置但自身仍处于活跃态的剩余子任务 */
export function getRemainingActiveSubtasksForBatch(
  activeTasks: Task[],
  actedTaskIds: string[],
): Task[] {
  const actedSet = new Set(actedTaskIds);
  return activeTasks.filter(
    (t) => t.parent_task_id !== null && actedSet.has(t.parent_task_id) && !actedSet.has(t.id),
  );
}
