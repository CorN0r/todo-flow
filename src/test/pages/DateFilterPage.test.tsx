import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { DateFilterPage } from '../../pages/DateFilterPage';
import { renderWithProviders, buildTask } from '../test-utils';
import { useUIStore } from '../../stores/uiStore';
import { addDays, format } from '../../lib/date';

const mockTasks = { data: null as any, isLoading: false, isError: false };
const mockUpdateMutate = vi.fn();
const mockToggleMyDay = vi.fn();
// 每个用例自己决定路由参数;navigate 记录调用,不真的跳转
const mockRouter = { params: { filter: 'all' }, navigate: vi.fn() };

vi.mock('../../hooks/useTasks', () => ({
  useTasks: () => mockTasks,
  useCreateTask: () => ({ mutate: vi.fn() }),
  useUpdateTask: () => ({ mutate: mockUpdateMutate }),
  useDeleteTask: () => ({ mutate: vi.fn() }),
  useDuplicateTask: () => ({ mutate: vi.fn() }),
  useReorderTasks: () => ({ mutate: vi.fn() }),
  useToggleMyDay: () => mockToggleMyDay,
}));

vi.mock('../../hooks/useTags', () => ({
  useTags: () => ({ data: [], isLoading: false }),
}));

// 快速新建只关心它拿到的默认截止日期
vi.mock('../../components/tasks/TaskQuickAdd', () => ({
  TaskQuickAdd: ({ defaultDueDate }: { defaultDueDate?: string }) => (
    <div data-testid="quick-add-due">{defaultDueDate ?? 'none'}</div>
  ),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom');
  return {
    ...actual,
    useParams: () => mockRouter.params,
    useNavigate: () => mockRouter.navigate,
  };
});

describe('DateFilterPage', () => {
  beforeEach(() => {
    mockTasks.data = null;
    mockTasks.isLoading = false;
    mockTasks.isError = false;
    mockRouter.params = { filter: 'all' };
    mockRouter.navigate.mockReset();
    mockUpdateMutate.mockReset();
    mockToggleMyDay.mockReset();
    useUIStore.setState({ taskStatusFilter: 'all', taskStatusFilterScope: null, taskStatusFiltersByScope: {}, lastStatusOverrideKey: null, selectedTaskId: null, selectedTaskIds: new Set(), lastPlannedRange: 'this-week', showQuickAdd: false, taskViewMode: 'list' });
  });

  it('shows loading skeleton', () => {
    mockTasks.isLoading = true;
    mockTasks.data = undefined;
    renderWithProviders(<DateFilterPage />);
    expect(document.querySelector('.animate-pulse')).toBeTruthy();
  });

  it('renders All Tasks for all filter', () => {
    mockTasks.data = [];
    renderWithProviders(<DateFilterPage />);
    expect(screen.getByText('全部任务')).toBeInTheDocument();
  });

  it('全部任务没有日期范围切换', () => {
    mockTasks.data = [];
    renderWithProviders(<DateFilterPage />);
    expect(screen.queryByTestId('planned-range-today')).not.toBeInTheDocument();
    expect(screen.queryByText('计划')).not.toBeInTheDocument();
  });

  it('计划范围下标题是计划,四个范围都在,当前范围标出', () => {
    mockTasks.data = [];
    mockRouter.params = { filter: 'this-week' };
    renderWithProviders(<DateFilterPage />);
    expect(screen.getByRole('heading', { name: '计划' })).toBeInTheDocument();
    for (const [range, label] of [['today', '今天'], ['tomorrow', '明天'], ['this-week', '未来7天'], ['this-month', '未来30天']] as const) {
      expect(screen.getByTestId(`planned-range-${range}`)).toHaveTextContent(label);
    }
    expect(screen.getByTestId('planned-range-this-week')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('planned-range-tomorrow')).toHaveAttribute('aria-pressed', 'false');
  });

  it('点击范围后导航到对应的地址', () => {
    mockTasks.data = [];
    mockRouter.params = { filter: 'this-week' };
    renderWithProviders(<DateFilterPage />);
    fireEvent.click(screen.getByTestId('planned-range-tomorrow'));
    expect(mockRouter.navigate).toHaveBeenCalledWith('/date/tomorrow');
  });

  it('进入计划范围后记住该范围,全部任务不改它', () => {
    mockTasks.data = [];
    mockRouter.params = { filter: 'tomorrow' };
    const { unmount } = renderWithProviders(<DateFilterPage />);
    expect(useUIStore.getState().lastPlannedRange).toBe('tomorrow');
    unmount();

    useUIStore.setState({ lastPlannedRange: 'this-month' });
    mockRouter.params = { filter: 'all' };
    renderWithProviders(<DateFilterPage />);
    expect(useUIStore.getState().lastPlannedRange).toBe('this-month');
  });

  it('范围内新建任务的默认截止日期是该范围的起始日期', () => {
    mockTasks.data = [];
    mockRouter.params = { filter: 'tomorrow' };
    renderWithProviders(<DateFilterPage />);
    fireEvent.click(screen.getByRole('button', { name: '新建任务' }));
    expect(screen.getByTestId('quick-add-due')).toHaveTextContent(format(addDays(new Date(), 1), 'yyyy-MM-dd'));
  });

  it('shows empty state when no tasks', () => {
    mockTasks.data = [];
    renderWithProviders(<DateFilterPage />);
    expect(screen.getByText('此时间段暂无任务')).toBeInTheDocument();
  });

  it('shows task count', () => {
    mockTasks.data = [{
      id: 't1', title: 'T1', is_completed: false, is_archived: false,
      is_suspended: false, is_abandoned: false, is_pinned: false,
      priority: 0, due_date: null, reminder: null, tag_ids: [],
      parent_task_id: null, sort_order: 0, recurrence: null,
      my_day_date: null, children_count: 0, created_at: '', updated_at: '',
    }];
    renderWithProviders(<DateFilterPage />);
    expect(screen.getByRole('button', { name: '全部 1' })).toBeInTheDocument();
  });

  const openTask = () => buildTask({ id: 'open', title: '还要做的事', priority: 3 });
  const doneTask = () => buildTask({ id: 'done', title: '做完的事', priority: 3, is_completed: true });

  it('在页头的视图菜单里选择看板后,页面以看板显示', () => {
    mockTasks.data = [openTask()];
    renderWithProviders(<DateFilterPage />);
    expect(screen.queryByRole('button', { name: /多选/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '显示' }));
    expect(screen.getByRole('switch', { name: '展开全部子任务' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '看板' }));

    expect(useUIStore.getState().taskViewMode).toBe('kanban');
    expect(screen.getByRole('group', { name: '看板分组' })).toBeInTheDocument();
    expect(screen.getByText('还要做的事')).toBeInTheDocument();
    // 看板没有子任务可展开
    expect(screen.queryByRole('switch', { name: '展开全部子任务' })).not.toBeInTheDocument();
  });

  it('看板和列表受同一个状态筛选约束', () => {
    mockTasks.data = [openTask(), doneTask()];
    useUIStore.setState({ taskViewMode: 'kanban', taskStatusFilter: 'all' });
    const { unmount } = renderWithProviders(<DateFilterPage />);
    expect(screen.getByText('做完的事')).toBeInTheDocument();
    unmount();

    useUIStore.setState({ taskStatusFilter: 'active' });
    renderWithProviders(<DateFilterPage />);
    expect(screen.getByText('还要做的事')).toBeInTheDocument();
    expect(screen.queryByText('做完的事')).not.toBeInTheDocument();
  });

  it('四象限只显示未完成的任务', () => {
    mockTasks.data = [openTask(), doneTask()];
    useUIStore.setState({ taskViewMode: 'matrix', taskStatusFilter: 'all' });
    renderWithProviders(<DateFilterPage />);

    for (const title of ['立即处理', '计划安排', '顺手处理', '稍后考虑']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(screen.getByText('还要做的事')).toBeInTheDocument();
    expect(screen.queryByText('做完的事')).not.toBeInTheDocument();
  });

  it('计划-未来7天精确限定7天窗口，顶部收容逾期并支持一键顺延保留原时间', () => {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const yesterdayStr = format(addDays(new Date(), -1), 'yyyy-MM-dd');
    const day6Str = format(addDays(new Date(), 6), 'yyyy-MM-dd');
    const day7Str = format(addDays(new Date(), 7), 'yyyy-MM-dd');

    mockRouter.params = { filter: 'this-week' };
    mockTasks.data = [
      buildTask({ id: 'od1', title: '昨天滑落的任务', due_date: `${yesterdayStr} 14:30` }),
      buildTask({ id: 'd6', title: '第7天任务', due_date: day6Str }),
      buildTask({ id: 'd7', title: '第8天越界任务', due_date: day7Str }),
    ];

    renderWithProviders(<DateFilterPage />);
    expect(screen.getByTestId('planned-range-later')).toHaveTextContent('更远');
    expect(screen.getByText('昨天滑落的任务')).toBeInTheDocument();
    expect(screen.getByText('第7天任务')).toBeInTheDocument();
    expect(screen.queryByText('第8天越界任务')).not.toBeInTheDocument();

    // 7 天负荷条使用中文星期而非英文 Mon/Tue
    const stripToday = screen.getByTestId(`planned-strip-${todayStr}`);
    expect(stripToday).toHaveTextContent('今天');

    fireEvent.click(screen.getByRole('button', { name: '全部顺延到今天' }));
    expect(mockUpdateMutate).toHaveBeenCalledWith({
      id: 'od1',
      due_date: `${todayStr} 14:30`,
    });
  });

  it('计划-今天提示未加入我的一天的到期活跃任务（排除已挂起）并支持一键同步', () => {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    mockRouter.params = { filter: 'today' };
    mockTasks.data = [
      buildTask({ id: 't-today', title: '今日到期未同步', due_date: todayStr, my_day_date: null }),
      buildTask({ id: 't-suspended', title: '今日已挂起任务', due_date: todayStr, my_day_date: null, is_suspended: true }),
    ];

    renderWithProviders(<DateFilterPage />);
    const syncBtn = screen.getByRole('button', { name: '一键同步到我的一天' });
    expect(syncBtn).toHaveAttribute('title', expect.stringContaining('今日到期未同步'));
    expect(syncBtn.getAttribute('title')).not.toContain('今日已挂起任务');

    fireEvent.click(syncBtn);
    expect(mockToggleMyDay).toHaveBeenCalledTimes(1);
    expect(mockToggleMyDay.mock.calls[0][0].id).toBe('t-today');
    expect(mockToggleMyDay.mock.calls[0][1]).toBe(true);
  });

  it('计划-今天以轻量折叠条提示主任务不在本时段的到期/逾期子任务，不污染主任务计数', () => {
    const todayStr = format(new Date(), 'yyyy-MM-dd');
    const yesterdayStr = format(addDays(new Date(), -1), 'yyyy-MM-dd');
    const laterStr = format(addDays(new Date(), 5), 'yyyy-MM-dd');

    mockRouter.params = { filter: 'today' };
    mockTasks.data = [
      buildTask({ id: 'p-today', title: '今日主任务', due_date: todayStr }),
      buildTask({ id: 'c-same', title: '同日主任务的子步骤', parent_task_id: 'p-today', due_date: todayStr }),
      buildTask({ id: 'p-later', title: '下周大项目', due_date: laterStr }),
      buildTask({ id: 'c-today', title: '今日到期子步骤', parent_task_id: 'p-later', due_date: todayStr }),
      buildTask({ id: 'c-overdue', title: '已逾期子步骤', parent_task_id: 'p-later', due_date: yesterdayStr }),
    ];

    renderWithProviders(<DateFilterPage />);

    // 顶层任务计数不受子任务影响
    expect(screen.getByRole('button', { name: '全部 1' })).toBeInTheDocument();

    // 默认折叠，仅提示 2 项（排除主任务已在今天的 c-same）
    const barToggle = screen.getByRole('button', { name: /另有 2 项今日到期或已逾期子任务/ });
    expect(barToggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('今日到期子步骤')).not.toBeInTheDocument();

    // 展开后可见子任务与所属主任务芯片，支持直接勾选和点击查看详情
    fireEvent.click(barToggle);
    expect(barToggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('今日到期子步骤')).toBeInTheDocument();
    expect(screen.getByText('已逾期子步骤')).toBeInTheDocument();
    expect(screen.getAllByText('下周大项目')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: '标记子任务完成 "今日到期子步骤"' }));
    expect(mockUpdateMutate).toHaveBeenCalledWith({ id: 'c-today', is_completed: true });

    fireEvent.click(screen.getByText('今日到期子步骤'));
    expect(useUIStore.getState().selectedTaskId).toBe('c-today');
  });
});
