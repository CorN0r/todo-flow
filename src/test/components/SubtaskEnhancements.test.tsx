import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';

import {
  buildSubtaskRestoreInput,
  getIncompleteActiveSubtasks,
  getSubtaskProgress,
  getSubtaskStatusRestorePatch,
  shouldPromptCompleteParent,
} from '../../lib/subtask';
import { SubtaskDescription } from '../../components/tasks/SubtaskDescription';
import { TaskCard } from '../../components/tasks/TaskCard';
import { TaskDetail } from '../../components/tasks/TaskDetail';
import { ExpandedNote } from '../../components/tasks/ExpandedNote';
import { MobileTaskDetailSheet } from '../../mobile/components/MobileTaskDetailSheet';
import { createMemoryRepositories } from '../../domain/adapters/memory';
import { resetRepositories, setRepositoriesForTesting } from '../../domain/repositories/current';
import { buildTask, renderWithProviders } from '../test-utils';

const mocks = vi.hoisted(() => ({
  updateMutate: vi.fn(),
  deleteMutate: vi.fn((_id: string, opts?: { onSuccess?: () => void }) => {
    opts?.onSuccess?.();
  }),
  createMutate: vi.fn(),
  createMutateAsync: vi.fn(() => Promise.resolve({ id: 'rebuilt-id' })),
  reorderMutate: vi.fn(),
  detail: null as { task: any; children: any[] } | null,
  parentDetail: null as { task: any; children: any[] } | null,
  store: {
    selectedTaskId: null as string | null,
    setSelectedTaskId: vi.fn(),
    selectionMode: false,
    selectedTaskIds: new Set<string>(),
    enterSelectionMode: vi.fn(),
    toggleTaskSelection: vi.fn(),
    theme: 'light' as const,
    globalSubtasksExpanded: false,
  },
}));

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn(), dismiss: vi.fn() },
  Toaster: () => null,
}));

vi.mock('../../stores/uiStore', () => ({
  useUIStore: Object.assign(
    vi.fn((selector?: any) => (typeof selector === 'function' ? selector(mocks.store) : mocks.store)),
    { getState: () => mocks.store, subscribe: () => () => {} },
  ),
}));

vi.mock('../../hooks/useTasks', () => ({
  useUpdateTask: () => ({ mutate: mocks.updateMutate, mutateAsync: mocks.updateMutate, isPending: false }),
  useDeleteTask: () => ({ mutate: mocks.deleteMutate, mutateAsync: mocks.deleteMutate, isPending: false }),
  useCreateTask: () => ({ mutate: mocks.createMutate, mutateAsync: mocks.createMutateAsync, isPending: false }),
  useReorderTasks: () => ({ mutate: mocks.reorderMutate }),
  useToggleMyDay: () => vi.fn(),
  useTaskReminders: () => ({ data: [] }),
  useCreateTaskReminder: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useClearTaskReminders: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useTask: (id: string | null) => {
    if (id && mocks.parentDetail?.task.id === id) {
      return { data: mocks.parentDetail, isLoading: false, isError: false };
    }
    return { data: mocks.detail, isLoading: false, isError: false };
  },
}));

vi.mock('../../hooks/useTags', () => ({
  useTags: () => ({ data: [], isLoading: false }),
}));

vi.mock('../../hooks/useTaskNotes', () => ({
  useTaskNotes: () => ({ data: [] }),
  useToggleTaskNote: () => vi.fn(),
}));

vi.mock('../../components/shared/RichTextEditor', () => ({
  RichTextEditor: () => <div data-testid="rich-editor" />,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.store.selectedTaskId = null;
  mocks.store.selectionMode = false;
  mocks.store.selectedTaskIds = new Set();
  mocks.detail = null;
  mocks.parentDetail = null;
});

afterEach(() => {
  resetRepositories();
});

describe('subtask 工具函数', () => {
  it('排除已放弃子任务计算分母，并识别逾期与全完成状态', () => {
    const children = [
      buildTask({ id: 'c1', title: '已完成', is_completed: true, parent_task_id: 'p1' }),
      buildTask({ id: 'c2', title: '逾期未完', due_date: '2020-01-01', parent_task_id: 'p1' }),
      buildTask({ id: 'c3', title: '已放弃', is_abandoned: true, parent_task_id: 'p1' }),
    ];
    const progress = getSubtaskProgress(children, 3, '2026-12-03');
    expect(progress.done).toBe(1);
    expect(progress.total).toBe(2);
    expect(progress.abandonedCount).toBe(1);
    expect(progress.label).toBe('1/2');
    expect(progress.allDone).toBe(false);
    expect(progress.overdueCount).toBe(1);

    const allDoneProgress = getSubtaskProgress([
      buildTask({ id: 'c1', title: '完成', is_completed: true, parent_task_id: 'p1' }),
      buildTask({ id: 'c2', title: '放弃', is_abandoned: true, parent_task_id: 'p1' }),
    ]);
    expect(allDoneProgress.label).toBe('1/1');
    expect(allDoneProgress.allDone).toBe(true);
  });

  it('构建撤销恢复载荷时保留日期、优先级、来源和状态补丁', () => {
    const child = buildTask({
      id: 'c1',
      title: '核对账单',
      description: '核对 11 月明细',
      parent_task_id: 'p1',
      due_date: '2026-12-10 14:00',
      priority: 3,
      source: 'agent',
      is_completed: true,
      is_suspended: false,
      is_abandoned: false,
    });
    expect(buildSubtaskRestoreInput(child)).toEqual({
      title: '核对账单',
      description: '核对 11 月明细',
      parent_task_id: 'p1',
      due_date: '2026-12-10 14:00',
      priority: 3,
      source: 'agent',
    });
    expect(getSubtaskStatusRestorePatch(child, 'new-id')).toEqual({
      id: 'new-id',
      is_completed: true,
    });
  });

  it('准确判断是否需要提示完成主任务及未完成活跃子任务列表', () => {
    const parent = buildTask({ id: 'p1', is_completed: false });
    const children = [
      buildTask({ id: 'c1', is_completed: true, parent_task_id: 'p1' }),
      buildTask({ id: 'c2', is_completed: false, parent_task_id: 'p1' }),
      buildTask({ id: 'c3', is_abandoned: true, parent_task_id: 'p1' }),
    ];
    expect(shouldPromptCompleteParent(parent, children, 'c2', true)).toBe(true);
    expect(shouldPromptCompleteParent(parent, children, 'c2', false)).toBe(false);
    expect(getIncompleteActiveSubtasks(children).map((c) => c.id)).toEqual(['c2']);
  });
});

describe('SubtaskDescription 长文本只读展开与快捷键保存', () => {
  it('长描述提供只读展开/收起按钮而不进入编辑态', async () => {
    const user = userEvent.setup();
    const onEditingChange = vi.fn();
    const longDesc = '第一行执行步骤：先整理全部历史需求文档与用户访谈纪要\n第二行执行步骤：提炼核心痛点并输出优先级矩阵';
    renderWithProviders(
      <SubtaskDescription
        taskId="c1"
        description={longDesc}
        editing={false}
        onEditingChange={onEditingChange}
      />,
    );

    const expandBtn = screen.getByLabelText('展开描述');
    await user.click(expandBtn);
    expect(onEditingChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('收起描述')).toBeInTheDocument();
  });

  it('编辑态按 Ctrl+Enter 立即保存并退出', async () => {
    const user = userEvent.setup();
    const onEditingChange = vi.fn();
    renderWithProviders(
      <SubtaskDescription
        taskId="c1"
        description="旧说明"
        editing
        onEditingChange={onEditingChange}
      />,
    );

    const textarea = screen.getByPlaceholderText('添加执行说明...');
    await user.clear(textarea);
    await user.type(textarea, '快捷保存的新说明');
    fireEvent.keyDown(textarea, { key: 'Enter', ctrlKey: true });

    expect(mocks.updateMutate).toHaveBeenCalledWith(
      { id: 'c1', description: '快捷保存的新说明' },
      expect.objectContaining({ onError: expect.any(Function) }),
    );
    expect(onEditingChange).toHaveBeenCalledWith(false);
  });
});

describe('TaskCard 子任务交互增强', () => {
  it('子任务标题失焦自动保存并向上透传 onEditingChange 防误拖父卡', async () => {
    const user = userEvent.setup();
    const onEditingChange = vi.fn();
    const parent = buildTask({
      id: 'p1',
      title: '主任务',
      children: [buildTask({ id: 'c1', title: '旧子任务标题', parent_task_id: 'p1', source: 'agent' })],
    });
    renderWithProviders(<TaskCard task={parent} onEditingChange={onEditingChange} />);
    await user.click(screen.getByLabelText('展开子任务'));

    expect(screen.getByTitle('由 AI 创建')).toBeInTheDocument();
    await user.click(screen.getByText('旧子任务标题'));
    expect(onEditingChange).toHaveBeenCalledWith(true);

    const input = screen.getByDisplayValue('旧子任务标题');
    await user.clear(input);
    await user.type(input, '失焦后保存的新标题');
    fireEvent.blur(input);

    expect(mocks.updateMutate).toHaveBeenCalledWith({ id: 'c1', title: '失焦后保存的新标题' });
    expect(onEditingChange).toHaveBeenCalledWith(false);
  });

  it('展开区底部内联添加支持一步填写标题与描述并保持连续录入', async () => {
    const user = userEvent.setup();
    const parent = buildTask({
      id: 'p1',
      title: '主任务',
      children: [buildTask({ id: 'c1', title: '已有子任务', parent_task_id: 'p1' })],
    });
    renderWithProviders(<TaskCard task={parent} />);
    await user.click(screen.getByLabelText('展开子任务'));

    await user.click(screen.getByRole('button', { name: '添加子任务' }));
    const titleInput = screen.getByPlaceholderText(/子任务标题/);
    const descInput = screen.getByPlaceholderText(/添加执行说明/);

    await user.type(titleInput, '新步骤一');
    await user.type(descInput, '详细执行要点');
    fireEvent.keyDown(descInput, { key: 'Enter', ctrlKey: true });

    expect(mocks.createMutate).toHaveBeenCalledWith({
      title: '新步骤一',
      description: '详细执行要点',
      parent_task_id: 'p1',
    });
    // 连续录入：输入框清空但仍保持展开
    expect(screen.getByPlaceholderText(/子任务标题/)).toHaveValue('');
  });

  it('展示挂起/放弃状态且排除已放弃分母，完成全部子任务时提示完成主任务', async () => {
    const user = userEvent.setup();
    const parent = buildTask({
      id: 'p1',
      title: '发布版本',
      is_completed: false,
      children: [
        buildTask({ id: 'c1', title: '执行回归', is_completed: false, parent_task_id: 'p1' }),
        buildTask({ id: 'c2', title: '暂缓项', is_suspended: true, parent_task_id: 'p1' }),
        buildTask({ id: 'c3', title: '取消项', is_abandoned: true, parent_task_id: 'p1' }),
      ],
    });
    const first = renderWithProviders(<TaskCard task={parent} />);
    // 进度分母排除已放弃项：0/2
    expect(screen.getByText('0/2')).toBeInTheDocument();
    await user.click(screen.getByLabelText('展开子任务'));

    expect(screen.getByText('已挂起')).toBeInTheDocument();
    expect(screen.getByText('已放弃')).toBeInTheDocument();
    first.unmount();

    // 当只剩最后一个未完成活跃子任务时触发完成主任务轻提示
    const singleParent = buildTask({
      id: 'p2',
      title: '单子任务主卡',
      children: [buildTask({ id: 'c10', title: '唯一子任务', is_completed: false, parent_task_id: 'p2' })],
    });
    renderWithProviders(<TaskCard task={singleParent} />);
    await user.click(screen.getByLabelText('展开子任务'));
    await user.click(screen.getByLabelText('标记子任务完成 "唯一子任务"'));

    expect(toast.success).toHaveBeenCalled();
    const toastContent = vi.mocked(toast.success).mock.calls[0][0] as any;
    const { getByText } = render(<div>{typeof toastContent === 'function' ? toastContent() : toastContent}</div>);
    await user.click(getByText('完成主任务'));
    expect(mocks.updateMutate).toHaveBeenCalledWith({ id: 'p2', is_completed: true });
  });

  it('独立渲染的子任务卡片展示父任务归属并隐藏右键添加子任务', () => {
    const subtask = buildTask({ id: 'sub-1', title: '命中的子任务', parent_task_id: 'p-root' });
    renderWithProviders(<TaskCard task={subtask} parentTitle="所属主任务名" />);

    expect(screen.getByText('子任务 · 所属主任务名')).toBeInTheDocument();
    fireEvent.contextMenu(screen.getByText('命中的子任务'));
    expect(screen.queryByText('添加子任务')).not.toBeInTheDocument();
  });
});

describe('TaskDetail 子任务表单、失焦保存与二级守卫', () => {
  it('新建子任务表单支持一步填写标题和描述', async () => {
    const user = userEvent.setup();
    mocks.store.selectedTaskId = 't1';
    mocks.detail = { task: buildTask({ id: 't1', title: '主任务' }), children: [] };

    renderWithProviders(<TaskDetail />);
    await user.click(screen.getByText(/添加子任务/));

    const titleInput = screen.getByPlaceholderText(/输入子任务标题/);
    const descInput = screen.getByPlaceholderText(/添加执行说明/);
    await user.type(titleInput, '准备评审稿');
    await user.type(descInput, '整理关键指标和对比图');
    await user.click(screen.getByRole('button', { name: '添加' }));

    expect(mocks.createMutate).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '准备评审稿',
        description: '整理关键指标和对比图',
        parent_task_id: 't1',
      }),
      expect.any(Object),
    );
  });

  it('详情面板中子任务标题失焦自动保存', async () => {
    const user = userEvent.setup();
    mocks.store.selectedTaskId = 't1';
    mocks.detail = {
      task: buildTask({ id: 't1', title: '主任务' }),
      children: [buildTask({ id: 'c1', title: '原详情子任务', parent_task_id: 't1' })],
    };

    renderWithProviders(<TaskDetail />);
    await user.click(screen.getByText('原详情子任务'));
    const input = screen.getByDisplayValue('原详情子任务');
    await user.clear(input);
    await user.type(input, '新详情子任务');
    fireEvent.blur(input);

    expect(mocks.updateMutate).toHaveBeenCalledWith({ id: 'c1', title: '新详情子任务' });
  });

  it('打开子任务详情时展示所属主任务面包屑并禁止继续添加第三层子任务', () => {
    mocks.store.selectedTaskId = 'c1';
    mocks.parentDetail = { task: buildTask({ id: 't1', title: '顶层主任务' }), children: [] };
    mocks.detail = {
      task: buildTask({ id: 'c1', title: '我是子任务', parent_task_id: 't1' }),
      children: [],
    };

    renderWithProviders(<TaskDetail />);
    expect(screen.getByText('所属主任务')).toBeInTheDocument();
    expect(screen.getByText('顶层主任务')).toBeInTheDocument();
    expect(screen.queryByText(/添加子任务/)).not.toBeInTheDocument();
    expect(screen.queryByText('AI 拆解')).not.toBeInTheDocument();
  });
});

describe('ExpandedNote 子任务清单', () => {
  it('无子任务的便签不常显子任务输入框，点击顶部「子任务」按需展开且可收起', async () => {
    const user = userEvent.setup();
    const task = buildTask({ id: 'n-empty', title: '纯净便签', children: [] });
    renderWithProviders(
      <ExpandedNote
        task={task}
        colors={{ bg: '#FFF3C4', border: '#E8C460', darkBg: '#4A4028', darkBorder: '#8A7A50' }}
        colorIdx={0}
        rotation={0}
        onClose={() => {}}
        isDark={false}
      />,
    );

    expect(screen.queryByPlaceholderText(/子任务标题/)).not.toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: '子任务' });
    await user.click(trigger);

    const input = await screen.findByPlaceholderText(/子任务标题/);
    expect(input).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '收起子任务输入框' }));
    expect(screen.queryByPlaceholderText(/子任务标题/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '子任务' })).toBeInTheDocument();
  });

  it('便签墙展开态已有子任务时默认收起输入框，点击「添加」后支持添加带描述的子任务', async () => {
    const user = userEvent.setup();
    const task = buildTask({
      id: 'n1',
      title: '便签主任务',
      children: [
        buildTask({ id: 'nc1', title: '便签子步骤', description: '先确认方案', parent_task_id: 'n1' }),
      ],
    });
    renderWithProviders(
      <ExpandedNote
        task={task}
        colors={{ bg: '#FFF3C4', border: '#E8C460', darkBg: '#4A4028', darkBorder: '#8A7A50' }}
        colorIdx={0}
        rotation={0}
        onClose={() => {}}
        isDark={false}
      />,
    );

    expect(await screen.findByText('便签子步骤')).toBeInTheDocument();
    expect(screen.getByText('先确认方案')).toBeInTheDocument();
    expect(screen.getByText('0/1')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/子任务标题/)).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '添加' }));
    const input = screen.getByPlaceholderText(/子任务标题/);
    await user.type(input, '补充步骤');
    const desc = screen.getByPlaceholderText(/添加执行说明/);
    await user.type(desc, '补充说明内容');
    await user.click(screen.getByRole('button', { name: '添加子任务' }));

    expect(mocks.createMutateAsync).toHaveBeenCalledWith({
      title: '补充步骤',
      description: '补充说明内容',
      parent_task_id: 'n1',
    });

    await user.click(screen.getByRole('button', { name: '收起子任务输入框' }));
    expect(screen.queryByPlaceholderText(/子任务标题/)).not.toBeInTheDocument();
  });
});

describe('MobileTaskDetailSheet 子任务描述展示与编辑', () => {
  it('展示子任务描述并支持携带描述创建与行内编辑', async () => {
    const user = userEvent.setup();
    const memory = createMemoryRepositories({
      tasks: [
        buildTask({ id: 'mp1', title: '移动主任务' }),
        buildTask({
          id: 'mc1',
          title: '已有移动子任务',
          description: 'AI 拆解执行说明',
          parent_task_id: 'mp1',
        }),
      ],
    });
    setRepositoriesForTesting(memory.repositories);
    mocks.detail = {
      task: memory.state.tasks[0],
      children: [memory.state.tasks[1]],
    };

    renderWithProviders(<MobileTaskDetailSheet taskId="mp1" open onClose={() => {}} />);

    expect(screen.getByText('已有移动子任务')).toBeInTheDocument();
    expect(screen.getByText('AI 拆解执行说明')).toBeInTheDocument();

    // 携带描述新增子任务
    const addTitle = screen.getByPlaceholderText('写下子任务');
    const addDesc = screen.getByPlaceholderText('执行说明（可选）');
    await user.type(addTitle, '手机新子任务');
    await user.type(addDesc, '手机填写的说明');
    await user.click(screen.getAllByLabelText('新增子任务')[1]);

    expect(mocks.createMutateAsync).toHaveBeenCalledWith({
      title: '手机新子任务',
      description: '手机填写的说明',
      parent_task_id: 'mp1',
    });

    // 编辑已有子任务
    await user.click(screen.getByLabelText('编辑子任务 已有移动子任务'));
    const editDesc = screen.getByLabelText('子任务执行说明');
    await user.clear(editDesc);
    await user.type(editDesc, '更新后的说明');
    await user.click(screen.getByRole('button', { name: '保存子任务' }));

    await waitFor(() => {
      expect(mocks.updateMutate).toHaveBeenCalledWith(
        expect.objectContaining({
          id: 'mc1',
          title: '已有移动子任务',
          description: '更新后的说明',
        }),
      );
    });
  });
});
