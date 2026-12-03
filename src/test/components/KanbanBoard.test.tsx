import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, within } from '@testing-library/react';
import { KanbanBoard } from '../../components/tasks/KanbanBoard';
import { HideMyDayBadgeContext } from '../../components/tasks/taskCardContext';
import { buildTask, renderWithProviders } from '../test-utils';
import { useUIStore } from '../../stores/uiStore';
import { addDays, format, subDays, todayISO } from '../../lib/date';

const mockTags = { data: null as any };
const mockUpdateMutate = vi.fn();
const mockCreateMutate = vi.fn();
const mockDeleteMutate = vi.fn();
const mockReorderMutate = vi.fn();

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
  useCreateTask: () => ({ mutate: mockCreateMutate, mutateAsync: mockCreateMutate }),
  useDeleteTask: () => ({ mutate: mockDeleteMutate }),
  useDuplicateTask: () => ({ mutate: vi.fn() }),
  useReorderTasks: () => ({ mutate: mockReorderMutate }),
}));

vi.mock('../../hooks/useTags', () => ({
  useTags: () => mockTags,
}));

function expandedCol(id: string) {
  return screen.getByTestId(`kanban-col-${id}`);
}

function collapsedCol(id: string) {
  return screen.getByTestId(`kanban-col-collapsed-${id}`);
}

function clickSpine(id: string) {
  const spine = collapsedCol(id);
  fireEvent.click(within(spine).getByRole('button'));
}

describe('KanbanBoard（绘卷式风琴看板）', () => {
  beforeEach(() => {
    mockTags.data = null;
    mockUpdateMutate.mockReset();
    mockCreateMutate.mockReset();
    mockDeleteMutate.mockReset();
    mockReorderMutate.mockReset();
    localStorage.clear();
    useUIStore.setState({
      sortMode: 'manual',
      theme: 'light',
      kanbanGroupBy: 'date',
      taskStatusFilter: 'all',
      selectedTaskId: null,
      commandPaletteOpen: false,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('默认仅展开首列，其余列原位折叠为书脊；点击书脊原地切换且列顺序不变', () => {
    const today = todayISO();
    const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');
    const inThreeDays = format(addDays(new Date(), 3), 'yyyy-MM-dd');
    const inTenDays = format(addDays(new Date(), 10), 'yyyy-MM-dd');

    renderWithProviders(
      <KanbanBoard
        tasks={[
          buildTask({ id: 'today', title: '今日任务', due_date: `${today} 17:00` }),
          buildTask({ id: 'overdue', title: '逾期任务', due_date: yesterday }),
          buildTask({ id: 'week', title: '本周任务', due_date: inThreeDays }),
          buildTask({ id: 'later', title: '更晚任务', due_date: inTenDays }),
          buildTask({ id: 'nodate', title: '无日期任务', due_date: null }),
        ]}
      />,
    );

    const todayCol = expandedCol('d_today');
    expect(within(todayCol).getByText('今天 · 含逾期')).toBeInTheDocument();
    expect(within(todayCol).getByText('逾期任务')).toBeInTheDocument();
    expect(within(todayCol).getByText('今日任务')).toBeInTheDocument();
    expect(within(todayCol).getByText('待处理逾期 · 1')).toBeInTheDocument();
    expect(within(todayCol).getByText('今日到期 · 1')).toBeInTheDocument();
    // 今天列压缩日期显示：只保留时间 17:00
    expect(within(todayCol).getByText('17:00')).toBeInTheDocument();

    // 其余三列折叠在原位
    expect(collapsedCol('d_week')).toHaveTextContent('本周');
    expect(collapsedCol('d_later')).toHaveTextContent('更晚');
    expect(collapsedCol('d_none')).toHaveTextContent('无日期');

    // 点击「本周」书脊：本周展开，今天折叠，顺序始终保持 今天 → 本周 → 更晚 → 无日期
    clickSpine('d_week');
    expect(within(expandedCol('d_week')).getByText('本周任务')).toBeInTheDocument();
    expect(collapsedCol('d_today')).toBeInTheDocument();

    const sections = document.querySelectorAll('section.kanban-scroll-col');
    expect(Array.from(sections).map((s) => s.getAttribute('data-testid'))).toEqual([
      'kanban-col-collapsed-d_today',
      'kanban-col-d_week',
      'kanban-col-collapsed-d_later',
      'kanban-col-collapsed-d_none',
    ]);
  });

  it('历史已完成任务不混入今天列，归入末尾过往完成书脊，点击可展开', () => {
    const today = todayISO();
    const yesterday = format(subDays(new Date(), 1), 'yyyy-MM-dd');

    renderWithProviders(
      <KanbanBoard
        tasks={[
          buildTask({ id: 'today', title: '今日任务', due_date: today, priority: 3 }),
          buildTask({ id: 'oldDone', title: '上月完成的旧任务', due_date: yesterday, is_completed: true }),
          buildTask({ id: 'nodate', title: '无日期任务', due_date: null }),
        ]}
      />,
    );

    const todayCol = expandedCol('d_today');
    expect(within(todayCol).getByText('今日任务')).toBeInTheDocument();
    expect(within(todayCol).getByText('P3')).toBeInTheDocument();
    expect(within(todayCol).queryByText('上月完成的旧任务')).not.toBeInTheDocument();

    expect(collapsedCol('d_past_done')).toHaveTextContent('过往完成');
    clickSpine('d_past_done');
    expect(within(expandedCol('d_past_done')).getByText('上月完成的旧任务')).toBeInTheDocument();
  });

  it('支持钉选一列形成双卷对照，翻阅其他列时固定列保持展开，可一键恢复单卷', () => {
    const today = todayISO();
    const inThreeDays = format(addDays(new Date(), 3), 'yyyy-MM-dd');

    renderWithProviders(
      <KanbanBoard
        tasks={[
          buildTask({ id: 'today', title: '今日任务', due_date: today }),
          buildTask({ id: 'week', title: '本周任务', due_date: inThreeDays }),
          buildTask({ id: 'nodate', title: '无日期任务', due_date: null }),
        ]}
      />,
    );

    // 固定「今天」：自动摊开相邻的「本周」形成双卷对照
    fireEvent.click(within(expandedCol('d_today')).getByRole('button', { name: '固定今天对照' }));
    expect(expandedCol('d_today')).toBeInTheDocument();
    expect(expandedCol('d_week')).toBeInTheDocument();
    expect(screen.getByText('双卷对照 · 已固定「今天」')).toBeInTheDocument();

    // 再点「无日期」：今天保持展开，第二卷切换为无日期
    clickSpine('d_none');
    expect(expandedCol('d_today')).toBeInTheDocument();
    expect(within(expandedCol('d_none')).getByText('无日期任务')).toBeInTheDocument();
    expect(collapsedCol('d_week')).toBeInTheDocument();

    // 点击「恢复单卷」回到单列展开
    fireEvent.click(screen.getByRole('button', { name: '恢复单卷' }));
    expect(expandedCol('d_today')).toBeInTheDocument();
    expect(collapsedCol('d_none')).toBeInTheDocument();
  });

  it('默认关闭悬停展开避免误触；开启悬停展开后快速划过不乱跳，停驻 240ms 自动展开', () => {
    vi.useFakeTimers();
    const today = todayISO();
    const inThreeDays = format(addDays(new Date(), 3), 'yyyy-MM-dd');

    renderWithProviders(
      <KanbanBoard
        tasks={[
          buildTask({ id: 'today', title: '今日任务', due_date: today }),
          buildTask({ id: 'week', title: '本周任务', due_date: inThreeDays }),
        ]}
      />,
    );

    const hoverToggle = screen.getByRole('button', { name: '悬停展开' });
    expect(hoverToggle).toHaveAttribute('aria-pressed', 'false');

    // 默认纯点击模式：悬停 500ms 不会自动展开
    fireEvent.mouseEnter(collapsedCol('d_week'));
    act(() => { vi.advanceTimersByTime(500); });
    expect(collapsedCol('d_week')).toBeInTheDocument();
    fireEvent.mouseLeave(collapsedCol('d_week'));

    // 开启悬停展开
    fireEvent.click(hoverToggle);
    expect(hoverToggle).toHaveAttribute('aria-pressed', 'true');

    // 快速划过（120ms 就离开）：不触发
    fireEvent.mouseEnter(collapsedCol('d_week'));
    act(() => { vi.advanceTimersByTime(120); });
    fireEvent.mouseLeave(collapsedCol('d_week'));
    act(() => { vi.advanceTimersByTime(300); });
    expect(collapsedCol('d_week')).toBeInTheDocument();

    // 刻意停驻 240ms：丝滑展开
    fireEvent.mouseEnter(collapsedCol('d_week'));
    act(() => { vi.advanceTimersByTime(250); });
    expect(expandedCol('d_week')).toBeInTheDocument();
  });

  it('拖拽悬停折叠书脊 500ms 自动弹簧展开，提前松手则直接归类', () => {
    vi.useFakeTimers();
    const today = todayISO();
    const task = buildTask({ id: 'a', title: '待改期任务', due_date: today });

    renderWithProviders(<KanbanBoard tasks={[task]} />);

    const onDragOver = dnd.contextProps!.onDragOver as (event: unknown) => void;
    const onDragEnd = dnd.contextProps!.onDragEnd as (event: unknown) => void;

    // 悬停在「更晚」书脊 500ms → 弹簧展开
    act(() => {
      onDragOver({
        active: { id: 'd_today::a', data: { current: { task, columnId: 'd_today' } } },
        over: { id: 'd_later', data: { current: { columnId: 'd_later' } } },
      });
    });
    expect(collapsedCol('d_later')).toBeInTheDocument();
    act(() => { vi.advanceTimersByTime(520); });
    expect(expandedCol('d_later')).toBeInTheDocument();

    // 直接松手丢到仍折叠的「无日期」书脊 → 立刻更新日期
    act(() => {
      onDragEnd({
        active: { id: 'd_today::a', data: { current: { task, columnId: 'd_today' } } },
        over: { id: 'd_none', data: { current: { columnId: 'd_none' } } },
      });
    });
    expect(mockUpdateMutate).toHaveBeenCalledWith({ id: 'a', due_date: '' });
  });

  it('支持键盘左右方向键翻阅绘卷，详情面板打开时不抢占方向键', () => {
    const today = todayISO();
    renderWithProviders(
      <KanbanBoard tasks={[buildTask({ id: 'a', title: '今日任务', due_date: today })]} />,
    );

    expect(expandedCol('d_today')).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(expandedCol('d_week')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'ArrowLeft' });
    expect(expandedCol('d_today')).toBeInTheDocument();

    // 选中任务打开详情面板后，方向键不再切换看板列
    act(() => { useUIStore.setState({ selectedTaskId: 'a' }); });
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(expandedCol('d_today')).toBeInTheDocument();
  });

  it('支持无拖拽一键移桶菜单，直接将任务移至其他分组', () => {
    const today = todayISO();
    renderWithProviders(
      <KanbanBoard tasks={[buildTask({ id: 'a', title: '需要移走的任务', due_date: today })]} />,
    );

    fireEvent.click(screen.getByRole('button', { name: '快捷移至其他分组' }));
    const moveMenu = screen.getByRole('menu', { name: '移至分组' });
    fireEvent.click(within(moveMenu).getByRole('menuitem', { name: /无日期/ }));
    expect(mockUpdateMutate).toHaveBeenCalledWith({ id: 'a', due_date: '' });
  });

  it('按状态分组区分进行中、已挂起、已完成，仅在有放弃任务时显示已放弃书脊', () => {
    useUIStore.setState({ kanbanGroupBy: 'status' });
    const { rerender } = renderWithProviders(
      <KanbanBoard
        tasks={[
          buildTask({ id: 'a', title: '正在做' }),
          buildTask({ id: 's', title: '先挂起', is_suspended: true }),
          buildTask({ id: 'd', title: '已完成的事', is_completed: true }),
        ]}
      />,
    );

    expect(within(expandedCol('s_active')).getByText('正在做')).toBeInTheDocument();
    expect(collapsedCol('s_suspended')).toHaveTextContent('已挂起');
    expect(collapsedCol('s_completed')).toHaveTextContent('已完成');
    expect(screen.queryByTestId('kanban-col-s_abandoned')).not.toBeInTheDocument();
    expect(screen.queryByTestId('kanban-col-collapsed-s_abandoned')).not.toBeInTheDocument();

    clickSpine('s_suspended');
    expect(within(expandedCol('s_suspended')).getByText('先挂起')).toBeInTheDocument();

    rerender(
      <KanbanBoard
        tasks={[
          buildTask({ id: 'a', title: '正在做' }),
          buildTask({ id: 'ab', title: '放弃的事', is_abandoned: true }),
        ]}
      />,
    );
    clickSpine('s_abandoned');
    expect(within(expandedCol('s_abandoned')).getByText('放弃的事')).toBeInTheDocument();
  });

  it('按优先级分组点击书脊切换展开，列底快捷添加自动带入当前列属性与页面默认上下文', () => {
    useUIStore.setState({ kanbanGroupBy: 'priority' });
    renderWithProviders(
      <KanbanBoard
        tasks={[
          buildTask({ id: 'a', title: '写周报', priority: 3 }),
          buildTask({ id: 'b', title: '取快递', priority: 0 }),
        ]}
        createDefaults={{ tag_ids: ['t1'] }}
      />,
    );

    // 默认展开第一个非空列「高」
    const p3Col = expandedCol('p3');
    expect(within(p3Col).getByText('写周报')).toBeInTheDocument();
    expect(collapsedCol('p4')).toBeInTheDocument();

    fireEvent.click(within(p3Col).getByRole('button', { name: '添加任务' }));
    const input = within(p3Col).getByRole('textbox', { name: '在高添加任务' });
    fireEvent.change(input, { target: { value: '高优新任务' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(mockCreateMutate).toHaveBeenCalledWith({
      tag_ids: ['t1'],
      title: '高优新任务',
      priority: 3,
    });

    // 看板行内新建支持自然语言日期、时刻与提醒
    fireEvent.click(within(p3Col).getByRole('button', { name: '添加任务' }));
    const nlpInput = within(p3Col).getByRole('textbox', { name: '在高添加任务' });
    fireEvent.change(nlpInput, { target: { value: '明天下午3点 评审方案' } });
    fireEvent.keyDown(nlpInput, { key: 'Enter' });
    expect(mockCreateMutate).toHaveBeenLastCalledWith(
      expect.objectContaining({
        tag_ids: ['t1'],
        title: '评审方案',
        priority: 3,
        due_date: expect.stringMatching(/^\d{4}-\d{2}-\d{2} 15:00$/),
        reminder: '0m',
      }),
      expect.any(Object),
    );

    // 点「最高」书脊可切换展开空列
    clickSpine('p4');
    expect(expandedCol('p4')).toBeInTheDocument();
    expect(collapsedCol('p3')).toBeInTheDocument();
  });

  it('按标签跨列拖拽替换来源标签并保留无关标签；超过 8 个标签时自动收拢空标签进末尾折页', () => {
    mockTags.data = [
      { id: 't1', name: 'Work', color: '#46688A' },
      { id: 't2', name: 'ProjA', color: '#6E59A5' },
      { id: 't3', name: 'Extra', color: '#2F7A57' },
    ];
    useUIStore.setState({ kanbanGroupBy: 'tag' });
    const multiTagTask = buildTask({ id: 'a', title: '多标签任务', tag_ids: ['t1', 't3'] });

    const { rerender } = renderWithProviders(<KanbanBoard tasks={[multiTagTask]} />);
    expect(within(expandedCol('tag_t1')).getByText('多标签任务')).toBeInTheDocument();
    expect(collapsedCol('tag_t2')).toBeInTheDocument();

    const onDragEnd = dnd.contextProps!.onDragEnd as (event: unknown) => void;
    // 同列松手：不修改标签
    act(() => {
      onDragEnd({
        active: { id: 'tag_t1::a', data: { current: { task: multiTagTask, columnId: 'tag_t1' } } },
        over: { id: 'tag_t1', data: { current: { columnId: 'tag_t1' } } },
      });
    });
    expect(mockUpdateMutate).not.toHaveBeenCalled();

    // 从 Work 拖到 ProjA：移除 t1，保留 t3，加上 t2
    act(() => {
      onDragEnd({
        active: { id: 'tag_t1::a', data: { current: { task: multiTagTask, columnId: 'tag_t1' } } },
        over: { id: 'tag_t2', data: { current: { columnId: 'tag_t2' } } },
      });
    });
    expect(mockUpdateMutate).toHaveBeenCalledWith({ id: 'a', tag_ids: ['t3', 't2'] });

    // 压测 10 个标签（2 个有任务 + 8 个空标签）→ 8 个空标签自动合并进末尾「空标签」折页
    mockTags.data = Array.from({ length: 10 }, (_, idx) => ({
      id: `t${idx + 1}`,
      name: `标签${idx + 1}`,
      color: '#46688A',
    }));
    rerender(<KanbanBoard tasks={[buildTask({ id: 'x', title: '有标签任务', tag_ids: ['t1', 't2'] })]} />);

    expect(collapsedCol('__empty_tags__')).toHaveTextContent('+8');
    clickSpine('__empty_tags__');
    const emptyGroup = expandedCol('__empty_tags__');
    expect(within(emptyGroup).getByTestId('kanban-empty-tag-tile-tag_t3')).toBeInTheDocument();
    expect(within(emptyGroup).getByTestId('kanban-empty-tag-tile-tag_t10')).toBeInTheDocument();
  });

  it('手动排序模式下支持同列拖拽调整顺序', () => {
    const t1 = buildTask({ id: 'a', title: '第一条', sort_order: 0 });
    const t2 = buildTask({ id: 'b', title: '第二条', sort_order: 1 });
    renderWithProviders(<KanbanBoard tasks={[t1, t2]} reorderScope={[t1, t2]} />);

    const onDragEnd = dnd.contextProps!.onDragEnd as (event: unknown) => void;
    act(() => {
      onDragEnd({
        active: { id: 'd_none::a', data: { current: { task: t1, columnId: 'd_none' } } },
        over: { id: 'd_none::b', data: { current: { task: t2, columnId: 'd_none' } } },
      });
    });

    expect(mockReorderMutate).toHaveBeenCalledWith([
      { id: 'b', sort_order: 0, parent_task_id: null },
      { id: 'a', sort_order: 1, parent_task_id: null },
    ]);
  });

  it('显示只读子任务进度且不渲染子任务卡片，在我的一天下隐藏小太阳', () => {
    const today = todayISO();
    const parent = buildTask({
      id: 'parent',
      title: '父任务',
      my_day_date: today,
      children: [
        buildTask({ id: 'c1', title: '子任务1', parent_task_id: 'parent', is_completed: true }),
        buildTask({ id: 'c2', title: '子任务2', parent_task_id: 'parent', is_completed: false }),
      ],
    });
    renderWithProviders(
      <HideMyDayBadgeContext.Provider value={true}>
        <KanbanBoard tasks={[parent]} />
      </HideMyDayBadgeContext.Provider>,
    );

    expect(screen.getByText('父任务')).toBeInTheDocument();
    expect(screen.getByTestId('board-card-subtasks')).toHaveTextContent('1/2');
    expect(screen.queryByText('子任务1')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('我的一天')).not.toBeInTheDocument();
  });

  it('拖动时浮起的卡片就是列里的看板卡片且保持原宽', () => {
    const task = buildTask({ id: 'a', title: '写周报', priority: 3, description: '一段只该出现在列表卡片上的描述' });
    renderWithProviders(<KanbanBoard tasks={[task]} />);
    expect(screen.getAllByTestId('kanban-card')).toHaveLength(1);

    const onDragStart = dnd.contextProps!.onDragStart as (event: unknown) => void;
    act(() => {
      onDragStart({
        active: {
          id: 'd_none::a',
          data: { current: { task, columnId: 'd_none' } },
          rect: { current: { initial: { width: 242, height: 67 } } },
        },
      });
    });

    const [inColumn, floating] = screen.getAllByTestId('kanban-card');
    expect(floating).toHaveTextContent('写周报');
    expect(floating).not.toHaveTextContent('一段只该出现在列表卡片上的描述');
    expect(floating.parentElement).toHaveStyle({ width: '242px' });
    expect(inColumn.parentElement).not.toHaveStyle({ width: '242px' });
  });
});
