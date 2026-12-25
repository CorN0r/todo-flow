import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { MyDayPage } from '../../pages/MyDayPage';
import { buildTask, renderWithProviders } from '../test-utils';
import { useUIStore } from '../../stores/uiStore';
import { format, subDays } from '../../lib/date';

const mockState = {
  data: null as any,
  isLoading: false,
  isError: false,
  suggestions: null as any,
  yesterday: null as any,
};

vi.mock('../../hooks/useTheme', () => ({
  useTheme: () => ({ resolvedTheme: 'light' }),
}));

vi.mock('../../hooks/useTasks', () => ({
  useTasks: (filter?: any) => {
    if (filter?.due_date_to && mockState.suggestions) {
      return { data: mockState.suggestions, isLoading: false, isError: false };
    }
    if (filter?.my_day_date && filter?.is_completed === false && mockState.yesterday) {
      return { data: mockState.yesterday, isLoading: false, isError: false };
    }
    return mockState;
  },
  useCreateTask: () => ({ mutate: vi.fn() }),
  useUpdateTask: () => ({ mutate: vi.fn() }),
  useDeleteTask: () => ({ mutate: vi.fn() }),
  useDuplicateTask: () => ({ mutate: vi.fn() }),
  useReorderTasks: () => ({ mutate: vi.fn() }),
  useToggleMyDay: () => vi.fn(),
}));

vi.mock('../../hooks/useTags', () => ({
  useTags: () => ({ data: [], isLoading: false }),
}));

describe('MyDayPage', () => {
  beforeEach(() => {
    mockState.data = null;
    mockState.isLoading = false;
    mockState.isError = false;
    mockState.suggestions = null;
    mockState.yesterday = null;
    sessionStorage.clear();
    useUIStore.setState({ taskStatusFilter: 'all', taskStatusFilterScope: null, taskStatusFiltersByScope: {}, lastStatusOverrideKey: null, selectedTaskId: null, selectedTaskIds: new Set(), taskViewMode: 'list' });
  });

  it('shows loading skeleton when isLoading', () => {
    mockState.isLoading = true;
    mockState.data = undefined;
    renderWithProviders(<MyDayPage />);
    expect(document.querySelector('.animate-pulse')).toBeTruthy();
  });

  it('renders header with My Day text', () => {
    mockState.data = [];
    renderWithProviders(<MyDayPage />);
    expect(screen.getByText('我的一天')).toBeInTheDocument();
  });

  it('shows empty state when no tasks', () => {
    mockState.data = [];
    renderWithProviders(<MyDayPage />);
    expect(screen.getByText('今天没有任务')).toBeInTheDocument();
  });

  it('shows task count when tasks exist', () => {
    mockState.data = [buildTask({ id: 't1', title: 'T1' })];
    renderWithProviders(<MyDayPage />);
    expect(screen.getByRole('button', { name: '全部 1' })).toBeInTheDocument();
  });

  it('shows suggestion rule text and reason labels', () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    const twoDaysAgo = format(subDays(new Date(), 2), 'yyyy-MM-dd');
    mockState.data = [];
    mockState.suggestions = [
      buildTask({ id: 's1', title: 'Due today', priority: 0, due_date: today }),
      buildTask({ id: 's2', title: 'Overdue', priority: 3, due_date: twoDaysAgo }),
    ];
    renderWithProviders(<MyDayPage />);
    expect(screen.queryByText(/推荐规则/)).toBeNull();
    fireEvent.mouseEnter(document.querySelector('.cursor-help')!);
    expect(screen.getByText(/推荐规则/)).toBeInTheDocument();
    fireEvent.mouseLeave(document.querySelector('.cursor-help')!);
    expect(screen.queryByText(/推荐规则/)).toBeNull();
    expect(screen.getByText('Due today')).toBeInTheDocument();
    expect(screen.getByText('Overdue')).toBeInTheDocument();
    expect(screen.getByText('今天到期')).toBeInTheDocument();
    expect(screen.getByText('已逾期 2 天')).toBeInTheDocument();
  });

  it('includes suggestions without priority', () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    mockState.data = [];
    mockState.suggestions = [buildTask({ id: 's1', title: 'No priority', priority: 0, due_date: today })];
    renderWithProviders(<MyDayPage />);
    expect(screen.getByText('No priority')).toBeInTheDocument();
  });

  it('collapses suggestions beyond 6 and expands on click', () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    mockState.data = [];
    mockState.suggestions = Array.from({ length: 8 }, (_, i) =>
      buildTask({ id: `s${i}`, title: `S${i}`, due_date: today }),
    );
    renderWithProviders(<MyDayPage />);
    expect(screen.getByText('S5')).toBeInTheDocument();
    expect(screen.queryByText('S6')).toBeNull();
    fireEvent.click(screen.getByText('展开其余 2 项'));
    expect(screen.getByText('S7')).toBeInTheDocument();
    fireEvent.click(screen.getByText('收起列表'));
    expect(screen.queryByText('S6')).toBeNull();
  });

  it('collapses the whole suggestion section via the header chevron', () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    mockState.data = [];
    mockState.suggestions = [buildTask({ id: 's1', title: 'S1', due_date: today })];
    renderWithProviders(<MyDayPage />);
    expect(screen.getByText('S1')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '收起建议区块' }));
    expect(screen.queryByText('S1')).toBeNull();
    expect(screen.getByText(/建议 · 1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '展开建议区块' }));
    expect(screen.getByText('S1')).toBeInTheDocument();
  });

  it('dismissed suggestions can be restored via 重新推荐', () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    mockState.data = [];
    mockState.suggestions = [buildTask({ id: 's1', title: 'S1', due_date: today })];
    renderWithProviders(<MyDayPage />);
    fireEvent.click(screen.getByText('暂不'));
    expect(screen.queryByText('S1')).toBeNull();
    fireEvent.click(screen.getByText(/重新推荐/));
    expect(screen.getByText('S1')).toBeInTheDocument();
  });

  function hasAncestorClass(el: Element, cls: string) {
    let node: Element | null = el;
    while (node) {
      if (node.classList.contains(cls)) return true;
      node = node.parentElement;
    }
    return false;
  }

  it('opens planning drawer alongside kanban board without compressing the board vertically', () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    mockState.data = [buildTask({ id: 't1', title: '清单里的事' })];
    mockState.suggestions = [buildTask({ id: 's1', title: '被建议的事', due_date: today })];
    useUIStore.setState({ taskViewMode: 'kanban' });
    renderWithProviders(<MyDayPage />);

    // 已有今日任务时规划区默认折叠，点击顶栏按钮在右侧展开独立「今日规划抽屉」
    expect(screen.getByText(/建议 · 1/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '展开建议区块' }));
    expect(screen.getByLabelText('今日规划抽屉')).toBeInTheDocument();
    expect(screen.getByText('被建议的事')).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '看板分组' })).toBeInTheDocument();
  });

  it('deduplicates yesterday unfinished tasks from rule suggestions and opens detail on title click', () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    const shared = buildTask({ id: 'shared-1', title: '季度总结', due_date: today });
    const other = buildTask({ id: 'other-1', title: '网盘同步', due_date: today });
    mockState.data = [];
    mockState.yesterday = [shared];
    mockState.suggestions = [shared, other];
    renderWithProviders(<MyDayPage />);

    // 默认停在昨日未完成 Tab，规则推荐计数已排除重复项（只剩 1 项）
    expect(screen.getByText('季度总结')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /规则推荐 1/ })).toBeInTheDocument();

    // 点击候选标题可直接打开详情侧栏
    fireEvent.click(screen.getByText('季度总结'));
    expect(useUIStore.getState().selectedTaskId).toBe('shared-1');

    // 切到规则推荐 Tab 后不再重复出现季度总结
    fireEvent.click(screen.getByRole('button', { name: /规则推荐 1/ }));
    expect(screen.queryByText('季度总结')).toBeNull();
    expect(screen.getByText('网盘同步')).toBeInTheDocument();
  });

  it('collapses planning bar by default when today has tasks and hides redundant MyDay sun badge', () => {
    const today = format(new Date(), 'yyyy-MM-dd');
    mockState.data = [buildTask({ id: 't1', title: '今日任务', my_day_date: today })];
    mockState.suggestions = [buildTask({ id: 's1', title: '待挑选任务', due_date: today })];
    renderWithProviders(<MyDayPage />);

    expect(screen.queryByText('待挑选任务')).toBeNull();
    expect(screen.queryByRole('button', { name: /规则推荐/ })).toBeNull();
    expect(screen.queryByTitle('我的一天')).toBeNull();
    expect(screen.getByText('今日任务')).toBeInTheDocument();
  });

  it('list view has no minimum height on the task area', () => {
    mockState.data = [buildTask({ id: 't1', title: '清单里的事' })];
    renderWithProviders(<MyDayPage />);

    expect(screen.queryByRole('group', { name: '看板分组' })).not.toBeInTheDocument();
    expect(hasAncestorClass(screen.getByText('清单里的事'), 'min-h-[480px]')).toBe(false);
  });
});
