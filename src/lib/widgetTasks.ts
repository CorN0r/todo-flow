import type { Task, TaskFilters } from '../domain/models/task';
import type { WidgetBadgeSource } from './bubble';
import { diffCalendarDays, format, isOverdue, subDays } from './date';

export type WidgetTabKey = WidgetBadgeSource;

export const WIDGET_TABS: { key: WidgetTabKey; label: string }[] = [
  { key: 'myday', label: '我的一天' },
  { key: 'overdue', label: '逾期' },
  { key: 'today', label: '今天' },
  { key: 'all', label: '未完成' },
];

/**
 * 计算本地时区的今天与昨天 ISO 日期（YYYY-MM-DD）。
 * 避免使用 toISOString()，防止 UTC+8 凌晨 00:00–08:00 偏移到前天。
 */
export function getLocalDatePair(now = new Date()): { today: string; yesterday: string } {
  return {
    today: format(now, 'yyyy-MM-dd'),
    yesterday: format(subDays(now, 1), 'yyyy-MM-dd'),
  };
}

/**
 * 距离下一个本地午夜 00:00:05 的毫秒数，供常驻悬浮窗跨日自动刷新日期过滤。
 */
export function msUntilNextMidnight(now = new Date()): number {
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5, 0);
  return Math.max(1_000, next.getTime() - now.getTime());
}

/**
 * 构造指定 Tab / 计数口径对应的任务查询过滤条件。
 * - 「逾期」强制附带 is_completed: false，避免拉出历史所有已完成任务。
 * - 「我的一天 / 今天」拉取全量，展示时把已完成项划线置底。
 */
export function buildWidgetTabFilters(
  tab: WidgetTabKey,
  today: string,
  yesterday: string,
): TaskFilters {
  switch (tab) {
    case 'myday':
      return { my_day_date: today };
    case 'overdue':
      return { due_date_to: yesterday, is_completed: false };
    case 'today':
      return { due_date_from: today, due_date_to: today };
    case 'all':
      return { is_completed: false };
  }
}

/**
 * 悬浮窗排除挂起（is_suspended）与放弃（is_abandoned）任务，保持清单干净聚焦。
 */
export function filterWidgetVisibleTasks(tasks: Task[]): Task[] {
  return tasks.filter((t) => !t.is_suspended && !t.is_abandoned);
}

/**
 * 未完成在前、已完成划线置底，组内保持原有 sort_order。
 */
export function sortWidgetTasks(tasks: Task[]): Task[] {
  return [...tasks].sort((a, b) => Number(a.is_completed) - Number(b.is_completed));
}

export function countWidgetPending(tasks: Task[]): number {
  return filterWidgetVisibleTasks(tasks).filter((t) => !t.is_completed).length;
}

export function countWidgetOverdue(tasks: Task[]): number {
  return filterWidgetVisibleTasks(tasks).filter((t) => !t.is_completed && isOverdue(t.due_date)).length;
}

/**
 * 为「当前聚焦浮动条」选出下一条最需要推进的未完成任务：
 * 优先级：逾期任务优先 → 优先级高优先 → 原始排序靠前优先。
 */
export function pickFocusTickerTask(tasks: Task[]): Task | null {
  const pending = filterWidgetVisibleTasks(tasks).filter((t) => !t.is_completed);
  if (pending.length === 0) return null;
  const ranked = [...pending].sort((a, b) => {
    const ao = isOverdue(a.due_date) ? 1 : 0;
    const bo = isOverdue(b.due_date) ? 1 : 0;
    if (ao !== bo) return bo - ao;
    if (a.priority !== b.priority) return b.priority - a.priority;
    return a.sort_order - b.sort_order;
  });
  return ranked[0] ?? null;
}

export type DrawerTickState = 'done' | 'overdue' | 'pending';

/**
 * 为 B+F 融合连弧索引签生成今日进度微刻度（最多 maxTicks 道）：
 * 已完成在前、逾期次之、待办在后，一眼可感知今日推进节奏。
 */
export function buildDrawerTicks(tasks: Task[], maxTicks = 6): DrawerTickState[] {
  const visible = filterWidgetVisibleTasks(tasks);
  if (visible.length === 0) return [];

  const doneCount = visible.filter((t) => t.is_completed).length;
  const overdueCount = visible.filter((t) => !t.is_completed && isOverdue(t.due_date)).length;
  const pendingCount = visible.length - doneCount - overdueCount;

  if (visible.length <= maxTicks) {
    return [
      ...Array<DrawerTickState>(doneCount).fill('done'),
      ...Array<DrawerTickState>(overdueCount).fill('overdue'),
      ...Array<DrawerTickState>(pendingCount).fill('pending'),
    ];
  }

  // 超过上限时按比例压缩为 maxTicks 道，保证有逾期或已完成时至少占 1 道
  let d = Math.round((doneCount / visible.length) * maxTicks);
  let o = Math.round((overdueCount / visible.length) * maxTicks);
  if (doneCount > 0 && d === 0) d = 1;
  if (overdueCount > 0 && o === 0) o = 1;
  while (d + o > maxTicks) {
    if (d >= o && d > 1) d--;
    else if (o > 1) o--;
    else break;
  }
  const p = Math.max(0, maxTicks - d - o);
  return [
    ...Array<DrawerTickState>(d).fill('done'),
    ...Array<DrawerTickState>(o).fill('overdue'),
    ...Array<DrawerTickState>(p).fill('pending'),
  ];
}

/**
 * 格式化悬浮窗右侧紧凑截止日期/时间短标签。
 */
export function formatWidgetDueLabel(
  dueDate: string | null | undefined,
  today: string,
): { text: string; overdue: boolean } | null {
  if (!dueDate) return null;
  const diff = diffCalendarDays(dueDate, today);
  if (diff === null) return null;
  const timePart = dueDate.length > 10 ? dueDate.slice(11, 16) : null;
  const overdue = isOverdue(dueDate);

  if (diff < 0) {
    return { text: `逾期 ${Math.abs(diff)}天`, overdue: true };
  }
  if (diff === 0) {
    if (timePart) return { text: timePart, overdue };
    return { text: '今天', overdue: false };
  }
  if (diff === 1) {
    return { text: timePart ? `明 ${timePart}` : '明天', overdue: false };
  }
  return { text: `${dueDate.slice(5, 10)}`, overdue: false };
}

export function getBadgeSummaryText(
  source: WidgetBadgeSource,
  pendingCount: number,
  overdueCount: number,
): string {
  const label = WIDGET_TABS.find((t) => t.key === source)?.label ?? '我的一天';
  if (pendingCount === 0) return `${label} · 全部清空`;
  return overdueCount > 0
    ? `${label} · 剩 ${pendingCount} 项（${overdueCount} 逾期）`
    : `${label} · 剩 ${pendingCount} 项`;
}
