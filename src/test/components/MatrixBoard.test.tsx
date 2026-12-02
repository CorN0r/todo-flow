import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { MatrixBoard } from '../../components/tasks/MatrixBoard';
import { buildTask, renderWithProviders } from '../test-utils';
import { useUIStore } from '../../stores/uiStore';
import { addDays, format, todayISO } from '../../lib/date';

const mockUpdateMutate = vi.fn();

const dnd = vi.hoisted(() => ({ contextProps: null as Record<string, unknown> | null }));
vi.mock('@dnd-kit/core', async () => {
  const actual = await vi.importActual<typeof import('@dnd-kit/core')>('@dnd-kit/core');
  return {
    ...actual,
    DndContext: (props: Record<string, unknown>) => {
      dnd.contextProps = props;
      return <actual.DndContext {...(props as React.ComponentProps<typeof actual.DndContext>)} />;
    },
    DragOverlay: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  };
});

vi.mock('../../hooks/useTasks', () => ({
  useUpdateTask: () => ({ mutate: mockUpdateMutate }),
  useDeleteTask: () => ({ mutate: vi.fn() }),
  useDuplicateTask: () => ({ mutate: vi.fn() }),
  useCreateTask: () => ({ mutate: vi.fn(), mutateAsync: vi.fn() }),
  useReorderTasks: () => ({ mutate: vi.fn() }),
  useToggleMyDay: () => vi.fn(),
}));

vi.mock('../../hooks/useTags', () => ({
  useTags: () => ({ data: [], isLoading: false }),
}));

function quadrant(index: number) {
  return screen.getByTestId(`matrix-quadrant-${index}`);
}

describe('MatrixBoard', () => {
  beforeEach(() => {
    mockUpdateMutate.mockReset();
    localStorage.clear();
    useUIStore.setState({
      sortMode: 'manual',
      theme: 'light',
      selectionMode: false,
      selectedTaskIds: new Set(),
      matrixUrgentDays: 3,
      taskStatusFilter: 'all',
    });
  });

  it('四个象限按默认 3 天紧急阈值分桶，使用个人待办文案', () => {
    const today = todayISO();
    const inTwoDays = format(addDays(new Date(), 2), 'yyyy-MM-dd');
    const inSixDays = format(addDays(new Date(), 6), 'yyyy-MM-dd');

    renderWithProviders(
      <MatrixBoard
        tasks={[
          buildTask({ id: 'q1', title: '两天后重要任务', priority: 3, due_date: inTwoDays }),
          buildTask({ id: 'q2', title: '下周重要任务', priority: 3, due_date: inSixDays }),
          buildTask({ id: 'q3', title: '今日琐事', priority: 1, due_date: today }),
          buildTask({ id: 'q4', title: '无期闲事', priority: 0 }),
        ]}
      />,
    );

    for (const title of ['立即处理', '计划安排', '顺手处理', '稍后考虑']) {
      expect(screen.getByText(title)).toBeInTheDocument();
    }
    expect(within(quadrant(0)).getByText('两天后重要任务')).toBeInTheDocument();
    expect(within(quadrant(1)).getByText('下周重要任务')).toBeInTheDocument();
    expect(within(quadrant(2)).getByText('今日琐事')).toBeInTheDocument();
    expect(within(quadrant(3)).getByText('无期闲事')).toBeInTheDocument();
  });

  it('切换紧急阈值实时重分桶并持久化到 uiStore', () => {
    const inTwoDays = format(addDays(new Date(), 2), 'yyyy-MM-dd');
    renderWithProviders(
      <MatrixBoard tasks={[buildTask({ id: 't1', title: '两天后重要任务', priority: 3, due_date: inTwoDays })]} />,
    );

    expect(within(quadrant(0)).getByText('两天后重要任务')).toBeInTheDocument();

    fireEvent.click(within(screen.getByRole('group', { name: '紧急阈值' })).getByRole('button', { name: '今天' }));
    expect(useUIStore.getState().matrixUrgentDays).toBe(0);
    expect(within(quadrant(1)).getByText('两天后重要任务')).toBeInTheDocument();
  });

  it('已完成、已挂起、已放弃的任务自动排除并在顶栏给出计数', () => {
    const today = todayISO();
    renderWithProviders(
      <MatrixBoard
        tasks={[
          buildTask({ id: 'open', title: '还要做', priority: 3, due_date: today }),
          buildTask({ id: 'done', title: '做完的事', priority: 3, due_date: today, is_completed: true }),
          buildTask({ id: 'paused', title: '挂起的事', priority: 3, due_date: today, is_suspended: true }),
          buildTask({ id: 'dropped', title: '放弃的事', priority: 3, due_date: today, is_abandoned: true }),
        ]}
      />,
    );

    expect(screen.getByText('还要做')).toBeInTheDocument();
    expect(screen.queryByText('做完的事')).not.toBeInTheDocument();
    expect(screen.queryByText('挂起的事')).not.toBeInTheDocument();
    expect(screen.queryByText('放弃的事')).not.toBeInTheDocument();
    expect(screen.getByText('已排除：1 已完成 · 1 已挂起 · 1 已放弃')).toBeInTheDocument();
  });

  it('拖拽只改跨界维度，保留高优与时分，同象限松手零副作用', () => {
    const today = todayISO();
    const inSixDays = format(addDays(new Date(), 6), 'yyyy-MM-dd');
    const q1Task = buildTask({ id: 'q1', title: '紧急P4', priority: 4, due_date: `${today} 17:00` });
    const q2Task = buildTask({ id: 'q2', title: '未来P4', priority: 4, due_date: `${inSixDays} 14:30` });

    renderWithProviders(<MatrixBoard tasks={[q1Task, q2Task]} />);
    const onDragEnd = dnd.contextProps!.onDragEnd as (event: unknown) => void;

    // 1. 同象限松手：不发请求
    act(() => {
      onDragEnd({
        active: { id: 'q1', data: { current: { task: q1Task } } },
        over: { id: 'quadrant-0' },
      });
    });
    expect(mockUpdateMutate).not.toHaveBeenCalled();

    // 2. Q2 (未来日期 P4) -> Q1：日期改到今天并保留 14:30，不降级 priority
    act(() => {
      onDragEnd({
        active: { id: 'q2', data: { current: { task: q2Task } } },
        over: { id: 'quadrant-0' },
      });
    });
    expect(mockUpdateMutate).toHaveBeenLastCalledWith({
      id: 'q2',
      due_date: `${today} 14:30`,
    });

    // 3. Q1 (今天 17:00 P4) -> Q2：顺延到 urgentDays+1 (第 4 天) 保留 17:00，不降级 priority
    const expectedShifted = format(addDays(new Date(), 4), 'yyyy-MM-dd');
    act(() => {
      onDragEnd({
        active: { id: 'q1', data: { current: { task: q1Task } } },
        over: { id: 'quadrant-1' },
      });
    });
    expect(mockUpdateMutate).toHaveBeenLastCalledWith({
      id: 'q1',
      due_date: `${expectedShifted} 17:00`,
    });

    // 4. Q1 -> Q3（仅跨重要线）：降级 priority 为 1，不动 due_date
    act(() => {
      onDragEnd({
        active: { id: 'q1', data: { current: { task: q1Task } } },
        over: { id: 'quadrant-2' },
      });
    });
    expect(mockUpdateMutate).toHaveBeenLastCalledWith({
      id: 'q1',
      priority: 1,
    });
  });

  it('筛选非进行中状态导致四象限为空时，提供一键切回进行中', () => {
    useUIStore.setState({ taskStatusFilter: 'completed' });
    renderWithProviders(
      <MatrixBoard tasks={[buildTask({ id: 'done', title: '做完的事', priority: 3, is_completed: true })]} />,
    );

    expect(screen.getByText('没有可安排的任务')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '切换到进行中' }));
    expect(useUIStore.getState().taskStatusFilter).toBe('active');
  });
});
