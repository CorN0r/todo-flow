import type { CreateTaskInput, Task, UpdateTaskInput } from '../types/task';
import { isOverdue, todayISO } from './date';

export interface SubtaskProgress {
  /** 已完成的活跃子任务数（不含已放弃） */
  done: number;
  /** 活跃子任务总数（不含已放弃），作为进度分母 */
  total: number;
  /** 子任务总条数（含已放弃） */
  rawTotal: number;
  /** 已放弃子任务数 */
  abandonedCount: number;
  /** 存在活跃子任务且全部完成 */
  allDone: boolean;
  /** 活跃未完成且已逾期的子任务数 */
  overdueCount: number;
  /** 活跃未完成且今日到期的子任务数 */
  dueTodayCount: number;
  /** 展示文案（如 "2/3"；无明细但有 fallbackTotal 时为 "3"） */
  label: string;
}

/**
 * 统一子任务进度计算口径：
 * - 已放弃（is_abandoned）的子任务不计入分母，避免任务永远无法 100% 完成；
 * - 同时统计未完成子任务的逾期 / 今日到期数量，供父级卡片透出预警。
 */
export function getSubtaskProgress(
  children?: Task[],
  fallbackTotal?: number,
  today = todayISO(),
): SubtaskProgress {
  if (children && children.length > 0) {
    const active = children.filter((c) => !c.is_abandoned);
    const done = active.filter((c) => c.is_completed).length;
    const total = active.length;
    const abandonedCount = children.length - total;
    const allDone = total > 0 && done === total;

    let overdueCount = 0;
    let dueTodayCount = 0;
    for (const c of active) {
      if (c.is_completed || c.is_suspended || !c.due_date) continue;
      if (isOverdue(c.due_date)) {
        overdueCount += 1;
      } else if (c.due_date.slice(0, 10) === today) {
        dueTodayCount += 1;
      }
    }

    return {
      done,
      total,
      rawTotal: children.length,
      abandonedCount,
      allDone,
      overdueCount,
      dueTodayCount,
      label: `${done}/${total}`,
    };
  }

  const count = fallbackTotal ?? 0;
  return {
    done: 0,
    total: count,
    rawTotal: count,
    abandonedCount: 0,
    allDone: false,
    overdueCount: 0,
    dueTodayCount: 0,
    label: count > 0 ? String(count) : '',
  };
}

/** 构造删除撤销重建子任务时的完整入参（保留描述、日期、优先级、来源等）。 */
export function buildSubtaskRestoreInput(child: Task, parentId?: string): CreateTaskInput {
  const input: CreateTaskInput = {
    title: child.title,
    description: child.description,
    parent_task_id: parentId ?? child.parent_task_id ?? undefined,
  };
  if (child.due_date) input.due_date = child.due_date;
  if (child.priority > 0) input.priority = child.priority;
  if (child.tag_ids && child.tag_ids.length > 0) input.tag_ids = child.tag_ids;
  if (child.reminder) input.reminder = child.reminder;
  if (child.recurrence) input.recurrence = child.recurrence;
  if (child.my_day_date) input.my_day_date = child.my_day_date;
  if (child.source) input.source = child.source;
  return input;
}

/** 若被删子任务原处于完成 / 挂起 / 放弃态，返回重建后需补回的状态补丁。 */
export function getSubtaskStatusRestorePatch(
  child: Task,
  rebuiltId: string,
): UpdateTaskInput | null {
  if (!child.is_completed && !child.is_suspended && !child.is_abandoned) {
    return null;
  }
  const patch: UpdateTaskInput = { id: rebuiltId };
  if (child.is_completed) patch.is_completed = true;
  if (child.is_suspended) patch.is_suspended = true;
  if (child.is_abandoned) patch.is_abandoned = true;
  return patch;
}

/** 判断勾选某条子任务完成后，是否已达成「全部活跃子任务完成且主任务尚未完成」。 */
export function shouldPromptCompleteParent(
  parent: Pick<Task, 'is_completed' | 'is_abandoned'>,
  children: Task[],
  toggledChildId: string,
  nextCompleted: boolean,
): boolean {
  if (!nextCompleted || parent.is_completed || parent.is_abandoned) return false;
  const active = children.filter((c) => !c.is_abandoned);
  if (active.length === 0) return false;
  return active.every((c) => (c.id === toggledChildId ? nextCompleted : c.is_completed));
}

/** 返回尚未完成且未放弃的子任务列表。 */
export function getIncompleteActiveSubtasks(children?: Task[]): Task[] {
  return (children || []).filter((c) => !c.is_completed && !c.is_abandoned);
}
