import { describe, expect, it } from 'vitest';
import { buildTask } from '../test-utils';
import {
  buildDrawerTicks,
  buildWidgetTabFilters,
  countWidgetOverdue,
  countWidgetPending,
  filterWidgetVisibleTasks,
  formatWidgetDueLabel,
  getBadgeSummaryText,
  getLocalDatePair,
  msUntilNextMidnight,
  pickFocusTickerTask,
  sortWidgetTasks,
} from '../../lib/widgetTasks';

describe('widgetTasks helpers', () => {
  it('computes local today and yesterday without UTC midnight drift', () => {
    // 凌晨 00:30（本地时间），旧版 toISOString() 在 UTC+8 会退回前一天
    const earlyMorning = new Date(2026, 11, 2, 0, 30, 0);
    expect(getLocalDatePair(earlyMorning)).toEqual({
      today: '2026-12-02',
      yesterday: '2026-12-01',
    });
  });

  it('calculates positive delay until next local midnight', () => {
    const lateNight = new Date(2026, 11, 2, 23, 59, 50);
    const ms = msUntilNextMidnight(lateNight);
    expect(ms).toBe(15_000);
  });

  it('builds overdue filter with is_completed: false so historical completed tasks never leak', () => {
    expect(buildWidgetTabFilters('overdue', '2026-12-02', '2026-12-01')).toEqual({
      due_date_to: '2026-12-01',
      is_completed: false,
    });
    expect(buildWidgetTabFilters('myday', '2026-12-02', '2026-12-01')).toEqual({
      my_day_date: '2026-12-02',
    });
    expect(buildWidgetTabFilters('today', '2026-12-02', '2026-12-01')).toEqual({
      due_date_from: '2026-12-02',
      due_date_to: '2026-12-02',
    });
    expect(buildWidgetTabFilters('all', '2026-12-02', '2026-12-01')).toEqual({
      is_completed: false,
    });
  });

  it('excludes suspended and abandoned tasks from visibility, pending, and overdue counts', () => {
    const tasks = [
      buildTask({ id: 'a', due_date: '2020-01-01', is_completed: false }),
      buildTask({ id: 'b', due_date: '2020-01-01', is_suspended: true }),
      buildTask({ id: 'c', due_date: '2020-01-01', is_abandoned: true }),
      buildTask({ id: 'd', due_date: '2020-01-01', is_completed: true }),
    ];
    expect(filterWidgetVisibleTasks(tasks).map((t) => t.id)).toEqual(['a', 'd']);
    expect(countWidgetPending(tasks)).toBe(1);
    expect(countWidgetOverdue(tasks)).toBe(1);
    expect(sortWidgetTasks(filterWidgetVisibleTasks(tasks)).map((t) => t.id)).toEqual(['a', 'd']);
  });

  it('picks overdue then highest-priority task for Focus Ticker', () => {
    const tasks = [
      buildTask({ id: 'normal', priority: 1, sort_order: 0, due_date: '2099-01-01' }),
      buildTask({ id: 'urgent-future', priority: 4, sort_order: 1, due_date: '2099-01-01' }),
      buildTask({ id: 'overdue-low', priority: 1, sort_order: 2, due_date: '2020-01-01' }),
      buildTask({ id: 'done-overdue', priority: 4, is_completed: true, due_date: '2020-01-01' }),
    ];
    expect(pickFocusTickerTask(tasks)?.id).toBe('overdue-low');

    const nonOverdue = tasks.filter((t) => t.id !== 'overdue-low');
    expect(pickFocusTickerTask(nonOverdue)?.id).toBe('urgent-future');
  });

  it('builds compact vernier drawer ticks preserving done/overdue signals', () => {
    const tasks = [
      buildTask({ id: '1', is_completed: true }),
      buildTask({ id: '2', due_date: '2020-01-01' }),
      buildTask({ id: '3', due_date: '2099-01-01' }),
      buildTask({ id: '4', is_suspended: true }),
    ];
    expect(buildDrawerTicks(tasks, 5)).toEqual(['done', 'overdue', 'pending']);
  });

  it('formats compact due labels and badge summary text', () => {
    expect(formatWidgetDueLabel('2026-11-30', '2026-12-02')).toEqual({
      text: '逾期 2天',
      overdue: true,
    });
    expect(formatWidgetDueLabel('2026-12-02 16:30', '2026-12-02')?.text).toBe('16:30');
    expect(formatWidgetDueLabel('2026-12-03', '2026-12-02')).toEqual({
      text: '明天',
      overdue: false,
    });
    expect(getBadgeSummaryText('myday', 4, 1)).toBe('我的一天 · 剩 4 项（1 逾期）');
    expect(getBadgeSummaryText('myday', 0, 0)).toBe('我的一天 · 全部清空');
  });
});
