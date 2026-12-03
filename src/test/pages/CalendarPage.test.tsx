import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { CalendarPage } from '../../pages/CalendarPage';
import { renderWithProviders, buildTask } from '../test-utils';
import { useCalendarStore } from '../../stores/calendarStore';
import { useUIStore } from '../../stores/uiStore';

const mockUpdateMutate = vi.fn();
const mockCreateMutate = vi.fn();
const mockTasksData: ReturnType<typeof buildTask>[] = [];

vi.mock('../../hooks/useTasks', () => ({
  useTasks: () => ({ data: mockTasksData, isLoading: false }),
  useCreateTask: () => ({ mutate: mockCreateMutate }),
  useUpdateTask: () => ({ mutate: mockUpdateMutate }),
  useReorderTasks: () => ({ mutate: vi.fn() }),
  useToggleMyDay: () => vi.fn(),
}));

vi.mock('../../hooks/useTags', () => ({
  useTags: () => ({
    data: [
      {
        id: 'parent-tag',
        name: '产品设计',
        color: '#2D5E8F',
        icon: 'tag',
        sort_order: 0,
        parent_tag_id: null,
        task_count: 1,
        incomplete_count: 1,
        created_at: '',
        updated_at: '',
        children: [
          {
            id: 'child-tag',
            name: '日历改版',
            color: '#6A588C',
            icon: 'tag',
            sort_order: 0,
            parent_tag_id: 'parent-tag',
            task_count: 1,
            incomplete_count: 1,
            created_at: '',
            updated_at: '',
            children: [],
          },
        ],
      },
    ],
    isLoading: false,
  }),
}));

vi.mock('../../components/tasks/TaskQuickAdd', () => ({
  TaskQuickAdd: ({ defaultDueDate }: { defaultDueDate?: string }) => (
    <div data-testid="calendar-quick-add">{defaultDueDate}</div>
  ),
}));

describe('CalendarPage', () => {
  beforeEach(() => {
    mockTasksData.length = 0;
    mockUpdateMutate.mockReset();
    mockCreateMutate.mockReset();
    useCalendarStore.setState({
      currentDate: new Date(2026, 11, 1), // 2026-12-01 (周二)
      viewMode: 'month',
      weekStartsOn: 1,
      hideCompleted: false,
      showGhosts: true,
      backlogOpen: false,
      tagFilterId: null,
      currentMonthKey: '2026-12',
    });
    useUIStore.setState({ showQuickAdd: false, selectedTaskId: null });
  });

  it('月视图支持新建任务、溢出就地 Popover 与待排期抽屉', () => {
    mockTasksData.push(
      buildTask({ id: 't1', title: '任务1', due_date: '2026-12-01 09:00', tag_ids: ['child-tag'] }),
      buildTask({ id: 't2', title: '任务2', due_date: '2026-12-01 11:00' }),
      buildTask({ id: 't3', title: '任务3', due_date: '2026-12-01 14:00' }),
      buildTask({ id: 't4', title: '任务4溢出', due_date: '2026-12-01 16:00' }),
      buildTask({ id: 'unsched', title: '未排期需求', due_date: null }),
    );

    renderWithProviders(
      <Routes>
        <Route path="/calendar/*" element={<CalendarPage />} />
      </Routes>,
      { initialEntries: ['/calendar/month'] },
    );

    expect(screen.getByRole('heading', { name: '2026年12月' })).toBeInTheDocument();
    expect(screen.getByLabelText('上一月')).toBeInTheDocument();

    // 点击「新建任务」呼出快速新建栏
    fireEvent.click(screen.getByRole('button', { name: '新建任务' }));
    expect(screen.getByTestId('calendar-quick-add')).toHaveTextContent('2026-12-01');

    // 点击 +1 项在原地弹出 Popover 展示溢出任务
    fireEvent.click(screen.getByRole('button', { name: '+1 项' }));
    expect(screen.getByRole('dialog', { name: '2026-12-01 全部任务' })).toBeInTheDocument();
    expect(screen.getByText('任务4溢出')).toBeInTheDocument();

    // 展开待排期抽屉
    fireEvent.click(screen.getByRole('button', { name: /待排期/ }));
    expect(screen.getByLabelText('待排期抽屉')).toBeInTheDocument();
    expect(screen.getByText('未排期需求')).toBeInTheDocument();
  });

  it('日视图展示动态标题、正确翻页标签、子标签名称且复选框可直接勾选完成', () => {
    mockTasksData.push(
      buildTask({ id: 'day-t1', title: '定稿日历交互', due_date: '2026-12-01 11:00', tag_ids: ['child-tag'] }),
    );

    renderWithProviders(
      <Routes>
        <Route path="/calendar/*" element={<CalendarPage />} />
      </Routes>,
      { initialEntries: ['/calendar/day'] },
    );

    expect(screen.getByRole('heading', { name: '2026年12月1日 · 周二' })).toBeInTheDocument();
    expect(screen.getByLabelText('上一天')).toBeInTheDocument();
    expect(screen.getByText('日历改版')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '标记完成' }));
    expect(mockUpdateMutate).toHaveBeenCalledWith({
      id: 'day-t1',
      is_completed: true,
    });

    // 日视图行内快录支持自然语言时间附着到当前日期 2026-12-01
    const quickInput = screen.getByPlaceholderText(/为 12月1日 添加一条任务/);
    fireEvent.change(quickInput, { target: { value: '下午3点 评审方案' } });
    fireEvent.submit(quickInput.closest('form')!);
    expect(mockCreateMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '评审方案',
        due_date: '2026-12-01 15:00',
        reminder: '0m',
      }),
      expect.any(Object),
    );
  });
});
