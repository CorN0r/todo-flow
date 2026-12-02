import { beforeEach, describe, it, expect, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { DashboardPage } from '../../pages/DashboardPage';
import { renderWithProviders } from '../test-utils';
import { todayISO } from '../../lib/date';
import { usePomodoroStore } from '../../stores/pomodoroStore';

const { mockStats, mockHabits, mockToggleHabit } = vi.hoisted(() => ({
  mockStats: {
    total_tasks: 10,
    completed_tasks: 4,
    incomplete_tasks: 5,
    overdue_tasks: 2,
    suspended_tasks: 1,
    abandoned_tasks: 1,
    today_completed: 1,
    today_total: 3,
    untagged_tasks: 1,
    untagged_completed: 0,
    completion_by_date: [
      { date: '2026-12-01', completed: 1 },
      { date: '2026-11-30', completed: 2 },
    ],
    daily_activity: [
      { date: '2026-12-01', completed: 1, created: 2, habit_logs: 1 },
      { date: '2026-11-30', completed: 2, created: 1, habit_logs: 1 },
    ],
    tasks_by_tag: [
      { tag_id: 't1', tag_name: 'Work', tag_color: '#ff0000', count: 6, completed_count: 3, incomplete_count: 3 },
      { tag_id: 't2', tag_name: 'Home', tag_color: '#00ff00', count: 3, completed_count: 1, incomplete_count: 2 },
    ],
    habit_logs_recent: [
      { habit_id: 'h1', log_date: '2026-12-01' },
    ],
  },
  mockHabits: [
    {
      id: 'h1',
      name: '晨间规划',
      color: '#465670',
      icon: 'target',
      frequency: 'daily',
      target_count: 1,
      sort_order: 0,
      created_at: '',
      updated_at: '',
      current_streak: 5,
      best_streak: 8,
      completion_rate: 0.85,
      is_done_today: true,
    },
  ],
  mockToggleHabit: vi.fn(),
}));

vi.mock('../../lib/db', () => ({
  getDashboardStats: vi.fn(() => Promise.resolve(mockStats)),
  getHabits: vi.fn(() => Promise.resolve(mockHabits)),
  toggleHabitLog: vi.fn(() => Promise.resolve({})),
  getSetting: vi.fn(() => Promise.resolve(null)),
  setSetting: vi.fn(),
}));

vi.mock('../../hooks/useHabits', () => ({
  useHabits: () => ({ data: mockHabits, isLoading: false }),
  useToggleHabitLog: () => ({ mutate: mockToggleHabit }),
}));

describe('DashboardPage', () => {
  beforeEach(() => {
    mockToggleHabit.mockReset();
    usePomodoroStore.setState({
      dailyFocusMinutes: {},
      taskFocusMinutes: {},
    });
  });

  it('renders unified dashboard header 数据面板 and period switcher', async () => {
    renderWithProviders(<DashboardPage />);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: '数据面板' })).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: '本周' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '近30天' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '全部' })).toBeInTheDocument();
  });

  it('shows accurate KPIs, suspended/abandoned health breakdown, and overdue action link', async () => {
    renderWithProviders(<DashboardPage />);
    await waitFor(() => {
      expect(screen.getByText('未完成')).toBeInTheDocument();
    });
    expect(screen.getByText('逾期')).toBeInTheDocument();
    expect(screen.getByText('10 总任务 · 放弃不计入完成')).toBeInTheDocument();
    expect(screen.getAllByText('今日完成 1').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('button', { name: /去计划中清理/ })).toBeInTheDocument();

    // 切换到「全部」周期后，已完成 KPI 显示全量真实完成数 4
    fireEvent.click(screen.getByRole('button', { name: '全部' }));
    expect(screen.getByText('已完成')).toBeInTheDocument();
    expect(screen.getAllByText('4').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('5').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('2').length).toBeGreaterThanOrEqual(1);
  });

  it('shows interactive habits tab and focus empty CTA', async () => {
    renderWithProviders(<DashboardPage />);
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: '专注' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('tab', { name: '专注' }));
    expect(screen.getByRole('button', { name: /立即开始 .* 分钟专注/ })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: '习惯' }));
    expect(screen.getByText('最近 7 天习惯打卡矩阵')).toBeInTheDocument();
    expect(screen.getByText('晨间规划')).toBeInTheDocument();

    const todayBtn = screen.getByRole('button', { name: new RegExp(`晨间规划 ${todayISO()}`) });
    fireEvent.click(todayBtn);
    expect(mockToggleHabit).toHaveBeenCalledWith({ habitId: 'h1', date: todayISO() });
  });
});
