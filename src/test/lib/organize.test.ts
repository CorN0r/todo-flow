import { describe, expect, it } from 'vitest';
import type { Task } from '../../types/task';
import type { TagWithCount } from '../../types/tag';
import {
  buildBatchReparentReorderItems,
  buildReparentReorderItems,
  buildTagDescendantMap,
  canBatchMoveToParent,
  canBatchWrapInNewParent,
  canMoveTaskToParent,
  canWrapInNewParent,
  computeOrganizeTagIds,
  getRemainingActiveSubtasksForBatch,
  hasAnySubtasks,
  isActiveOrganizeTask,
  matchesOrganizeFilter,
} from '../../lib/organize';

function makeTask(overrides: Partial<Task> & { id: string; title: string }): Task {
  return {
    description: '',
    is_completed: false,
    is_archived: false,
    is_suspended: false,
    is_abandoned: false,
    is_pinned: false,
    priority: 0,
    due_date: null,
    reminder: null,
    tag_ids: [],
    parent_task_id: null,
    sort_order: 0,
    recurrence: null,
    my_day_date: null,
    created_at: '2026-12-21 09:00:00',
    updated_at: '2026-12-21 09:00:00',
    ...overrides,
  };
}

describe('organize helpers', () => {
  const sampleTasks: Task[] = [
    makeTask({ id: 'p1', title: '父任务 A', sort_order: 0, tag_ids: ['t1'] }),
    makeTask({ id: 'c1', title: 'A-子1', parent_task_id: 'p1', sort_order: 0, tag_ids: ['t1-sub'] }),
    makeTask({ id: 'c2', title: 'A-子2', parent_task_id: 'p1', sort_order: 1 }),
    makeTask({ id: 'p2', title: '父任务 B', sort_order: 1, tag_ids: ['t2'] }),
    makeTask({ id: 'c3', title: 'B-子1', parent_task_id: 'p2', sort_order: 0 }),
    makeTask({ id: 'l1', title: '零散任务', sort_order: 2 }),
  ];

  it('enforces 2-level nesting guard accurately', () => {
    expect(hasAnySubtasks(sampleTasks, 'p1')).toBe(true);
    expect(hasAnySubtasks(sampleTasks, 'l1')).toBe(false);

    // 已有子任务的父任务不能挂到其他任务下
    expect(canMoveTaskToParent(sampleTasks, 'p1', 'p2')).toBe(false);
    expect(canWrapInNewParent(sampleTasks, 'p1')).toBe(false);

    // 不能挂到子任务下或自己下
    expect(canMoveTaskToParent(sampleTasks, 'l1', 'c1')).toBe(false);
    expect(canMoveTaskToParent(sampleTasks, 'l1', 'l1')).toBe(false);

    // 跨父任务移动与零散归入均合法
    expect(canMoveTaskToParent(sampleTasks, 'c1', 'p2')).toBe(true);
    expect(canMoveTaskToParent(sampleTasks, 'l1', 'p2')).toBe(true);
    expect(canWrapInNewParent(sampleTasks, 'l1')).toBe(true);

    // 提升为独立任务
    expect(canMoveTaskToParent(sampleTasks, 'c1', null)).toBe(true);
    expect(canMoveTaskToParent(sampleTasks, 'l1', null)).toBe(false);
  });

  it('builds atomic reorder + undo plan when moving child across parents to a specific slot', () => {
    const plan = buildReparentReorderItems(sampleTasks, 'c2', 'p2', 'c3', false);
    expect(plan).not.toBeNull();
    expect(plan!.redoItems).toEqual([
      { id: 'c2', sort_order: 0, parent_task_id: 'p2' },
      { id: 'c3', sort_order: 1, parent_task_id: 'p2' },
      { id: 'c1', sort_order: 0, parent_task_id: 'p1' },
    ]);
    // 撤销数据能完整恢复原父级与顺序
    const undoById = new Map(plan!.undoItems.map((i) => [i.id, i]));
    expect(undoById.get('c2')).toEqual({ id: 'c2', sort_order: 1, parent_task_id: 'p1' });
    expect(undoById.get('c3')).toEqual({ id: 'c3', sort_order: 0, parent_task_id: 'p2' });
  });

  it('builds reorder plan for promoting subtask to independent task', () => {
    const plan = buildReparentReorderItems(sampleTasks, 'c1', null);
    expect(plan).not.toBeNull();
    const moved = plan!.redoItems.find((i) => i.id === 'c1');
    expect(moved).toEqual({ id: 'c1', sort_order: 3, parent_task_id: null });
    const remainingChild = plan!.redoItems.find((i) => i.id === 'c2');
    expect(remainingChild).toEqual({ id: 'c2', sort_order: 0, parent_task_id: 'p1' });
  });

  it('computes tag replacement and addition modes', () => {
    expect(computeOrganizeTagIds(['t1', 't2'], 't3', 'replace')).toEqual(['t3']);
    expect(computeOrganizeTagIds(['t3'], 't3', 'replace')).toBeNull();
    expect(computeOrganizeTagIds(['t1'], 't2', 'add')).toEqual(['t1', 't2']);
    expect(computeOrganizeTagIds(['t1', 't2'], 't2', 'add')).toBeNull();
  });

  it('filters tasks by parent tag including child tags, untagged, and search query', () => {
    const tags: TagWithCount[] = [
      {
        id: 't1',
        name: '工作',
        color: '#2D5480',
        icon: 'tag',
        sort_order: 0,
        parent_tag_id: null,
        created_at: '',
        updated_at: '',
        task_count: 1,
        incomplete_count: 1,
        children: [
          {
            id: 't1-sub',
            name: '前端',
            color: '#3E638A',
            icon: 'tag',
            sort_order: 0,
            parent_tag_id: 't1',
            created_at: '',
            updated_at: '',
            task_count: 1,
            incomplete_count: 1,
            children: [],
          },
        ],
      },
    ];
    const descendantMap = buildTagDescendantMap(tags);

    expect(
      matchesOrganizeFilter(sampleTasks[1], { scope: 'all', tagFilter: 't1', query: '' }, descendantMap),
    ).toBe(true);
    expect(
      matchesOrganizeFilter(sampleTasks[5], { scope: 'untagged', tagFilter: null, query: '零散' }, descendantMap),
    ).toBe(true);
    expect(
      matchesOrganizeFilter(sampleTasks[0], { scope: 'untagged', tagFilter: null, query: '' }, descendantMap),
    ).toBe(false);
  });

  it('excludes completed, archived, and abandoned tasks from active organize canvas', () => {
    expect(isActiveOrganizeTask(makeTask({ id: 'a', title: '正常' }))).toBe(true);
    expect(isActiveOrganizeTask(makeTask({ id: 'b', title: '完成', is_completed: true }))).toBe(false);
    expect(isActiveOrganizeTask(makeTask({ id: 'c', title: '放弃', is_abandoned: true }))).toBe(false);
    expect(isActiveOrganizeTask(makeTask({ id: 'd', title: '归档', is_archived: true }))).toBe(false);
  });

  it('builds atomic batch reparent plan + undo items and blocks batches containing a parent with children', () => {
    expect(canBatchMoveToParent(sampleTasks, ['c1', 'l1'], 'p2')).toBe(true);
    expect(canBatchMoveToParent(sampleTasks, ['p1', 'l1'], 'p2')).toBe(false);
    expect(canBatchWrapInNewParent(sampleTasks, ['c1', 'l1'])).toBe(true);
    expect(canBatchWrapInNewParent(sampleTasks, ['p1', 'l1'])).toBe(false);

    // 批量把 c1（父1下）和 l1（零散）一起插到 p2 首位（c3 之前）
    const plan = buildBatchReparentReorderItems(sampleTasks, ['c1', 'l1'], 'p2', 'c3', false);
    expect(plan).not.toBeNull();
    const redoMap = new Map(plan!.redoItems.map((i) => [i.id, i]));
    expect(redoMap.get('c1')).toEqual({ id: 'c1', sort_order: 0, parent_task_id: 'p2' });
    expect(redoMap.get('l1')).toEqual({ id: 'l1', sort_order: 1, parent_task_id: 'p2' });
    expect(redoMap.get('c3')).toEqual({ id: 'c3', sort_order: 2, parent_task_id: 'p2' });
    // 原父任务 p1 剩余的 c2 被紧凑重排到 0
    expect(redoMap.get('c2')).toEqual({ id: 'c2', sort_order: 0, parent_task_id: 'p1' });

    // undoItems 能完整恢复原父级和原顺序
    const undoMap = new Map(plan!.undoItems.map((i) => [i.id, i]));
    expect(undoMap.get('c1')).toEqual({ id: 'c1', sort_order: 0, parent_task_id: 'p1' });
    expect(undoMap.get('l1')).toEqual({ id: 'l1', sort_order: 2, parent_task_id: null });
    expect(undoMap.get('c3')).toEqual({ id: 'c3', sort_order: 0, parent_task_id: 'p2' });
  });

  it('finds remaining active subtasks whose parent was acted on in batch complete/abandon', () => {
    const active = sampleTasks.filter(isActiveOrganizeTask);
    // 仅处置父任务 p1 时，c1 与 c2 均为剩余未处置子任务
    expect(getRemainingActiveSubtasksForBatch(active, ['p1']).map((t) => t.id)).toEqual(['c1', 'c2']);
    // 若同时选中 p1 与 c1，只剩下 c2
    expect(getRemainingActiveSubtasksForBatch(active, ['p1', 'c1']).map((t) => t.id)).toEqual(['c2']);
    // 处置零散任务无剩余子任务
    expect(getRemainingActiveSubtasksForBatch(active, ['l1'])).toEqual([]);
  });
});
