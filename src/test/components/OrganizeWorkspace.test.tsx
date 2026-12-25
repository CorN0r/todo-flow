import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { OrganizeWorkspace } from '../../components/tasks/OrganizeWorkspace';
import { createMemoryRepositories } from '../../domain/adapters/memory';
import { resetRepositories, setRepositoriesForTesting } from '../../domain/repositories/current';
import { useUIStore } from '../../stores/uiStore';
import type { Task } from '../../types/task';
import type { Tag } from '../../types/tag';

function makeTask(overrides: Partial<Task> & { id: string; title: string }): Task {
  return {
    description: '',
    is_completed: false,
    is_archived: false,
    is_suspended: false,
    is_abandoned: false,
    is_pinned: false,
    priority: 0,
    due_date: null,
    reminder: null,
    tag_ids: [],
    parent_task_id: null,
    sort_order: 0,
    recurrence: null,
    my_day_date: null,
    created_at: '2026-12-21 09:00:00',
    updated_at: '2026-12-21 09:00:00',
    ...overrides,
  };
}

function makeTag(overrides: Partial<Tag> & { id: string; name: string }): Tag {
  return {
    color: '#2D5480',
    icon: 'tag',
    sort_order: 0,
    parent_tag_id: null,
    created_at: '2026-12-21 09:00:00',
    updated_at: '2026-12-21 09:00:00',
    ...overrides,
  };
}

function renderWorkspace(props?: Partial<React.ComponentProps<typeof OrganizeWorkspace>>) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const onExit = vi.fn();
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <OrganizeWorkspace contextLabel="全部任务" onExit={onExit} {...props} />
    </QueryClientProvider>,
  );
  return { ...utils, onExit };
}

describe('OrganizeWorkspace', () => {
  beforeEach(() => {
    useUIStore.setState({
      selectedTaskId: null,
      organizeMode: true,
      sidebarOpen: false,
      sidebarOpenBeforeOrganize: true,
    });
    const { repositories } = createMemoryRepositories({
      tags: [
        makeTag({ id: 't-work', name: '工作', sort_order: 0 }),
        makeTag({ id: 't-fe', name: '前端', parent_tag_id: 't-work', sort_order: 1 }),
        makeTag({ id: 't-life', name: '生活', sort_order: 2 }),
      ],
      tasks: [
        makeTask({ id: 'p1', title: 'v0.12 发布准备', tag_ids: ['t-work'], sort_order: 0 }),
        makeTask({ id: 'c1', title: '补齐后端校验', parent_task_id: 'p1', tag_ids: ['t-fe'], sort_order: 0 }),
        makeTask({ id: 'p2', title: '搬家计划', tag_ids: ['t-life'], sort_order: 1 }),
        makeTask({ id: 'c2', title: '预约货拉拉', parent_task_id: 'p2', sort_order: 0 }),
        makeTask({ id: 'l1', title: '未分类零散项', sort_order: 2 }),
        makeTask({ id: 'l2', title: '挂起零散项', is_suspended: true, sort_order: 0 }),
      ],
    });
    setRepositoriesForTesting(repositories);
  });

  afterEach(() => {
    resetRepositories();
  });

  it('renders tag buckets, loose tasks without strikethrough for suspended items, parent cards, and new-parent slot', async () => {
    renderWorkspace();

    expect(await screen.findByText('v0.12 发布准备')).toBeInTheDocument();
    expect(screen.getByText('补齐后端校验')).toBeInTheDocument();
    expect(screen.getByText('搬家计划')).toBeInTheDocument();
    expect(screen.getByText('预约货拉拉')).toBeInTheDocument();
    expect(screen.getByText('未分类零散项')).toBeInTheDocument();

    const suspendedTitle = screen.getByText('挂起零散项');
    expect(suspendedTitle.className).not.toContain('line-through');

    expect(screen.getByTestId('organize-tag-bucket-t-work')).toBeInTheDocument();
    expect(screen.getByTestId('organize-tag-bucket-t-fe')).toBeInTheDocument();
    expect(screen.getByTestId('organize-new-tag-bucket')).toBeInTheDocument();
    expect(screen.getByTestId('organize-action-bucket-new-parent')).toBeInTheDocument();
    // 平时左侧不静态堆叠状态处置桶（状态处置统一在底部动态胶囊与右键菜单中）
    expect(screen.queryByTestId('organize-action-bucket-suspend')).not.toBeInTheDocument();
    expect(screen.queryByTestId('organize-action-bucket-complete')).not.toBeInTheDocument();
    expect(screen.queryByTestId('organize-action-bucket-abandon')).not.toBeInTheDocument();
    expect(screen.queryByTestId('organize-action-bucket-delete')).not.toBeInTheDocument();
  });

  it('filters by scope (untagged / loose) and by clicking a tag bucket', async () => {
    renderWorkspace();
    expect(await screen.findByText('未分类零散项')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '零散' }));
    expect(screen.getByText('未分类零散项')).toBeInTheDocument();
    expect(screen.queryByTestId('organize-parent-card-p1')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '全部' }));
    fireEvent.click(screen.getByTestId('organize-tag-bucket-t-life'));
    expect(screen.getByTestId('organize-parent-card-p2')).toBeInTheDocument();
    expect(screen.queryByTestId('organize-parent-card-p1')).not.toBeInTheDocument();
  });

  it('collapses overflow loose tasks beyond 6 items and expands on demand', async () => {
    const manyLoose = Array.from({ length: 8 }, (_, idx) =>
      makeTask({ id: `loose-${idx}`, title: `零散任务 ${idx + 1}`, sort_order: idx }),
    );
    const { repositories } = createMemoryRepositories({ tags: [], tasks: manyLoose });
    setRepositoriesForTesting(repositories);

    renderWorkspace();
    expect(await screen.findByText('零散任务 1')).toBeInTheDocument();
    expect(screen.queryByText('零散任务 8')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '展开其余 2 项' }));
    expect(screen.getByText('零散任务 8')).toBeInTheDocument();
  });

  it('supports inline parent rename and undo', async () => {
    renderWorkspace();
    expect(await screen.findByText('v0.12 发布准备')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '重命名 v0.12 发布准备' }));
    const input = screen.getByRole('textbox', { name: '编辑父任务标题' });
    fireEvent.change(input, { target: { value: 'v0.12 正式版发布' } });
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByText('v0.12 正式版发布')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));
    await waitFor(() => {
      expect(screen.getByText('v0.12 发布准备')).toBeInTheDocument();
    });
  });

  it('removes a tag chip from a task and exits cleanly on button click', async () => {
    const { onExit } = renderWorkspace();
    expect(await screen.findByText('补齐后端校验')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '移除标签 前端' }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '移除标签 前端' })).not.toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: '完成整理' }));
    expect(onExit).toHaveBeenCalledTimes(1);
  });

  it('auto-collapses main sidebar on enterOrganizeMode and restores it on exitOrganizeMode', () => {
    useUIStore.setState({ sidebarOpen: true, organizeMode: false, sidebarOpenBeforeOrganize: null });
    useUIStore.getState().enterOrganizeMode();
    expect(useUIStore.getState().organizeMode).toBe(true);
    expect(useUIStore.getState().sidebarOpen).toBe(false);

    useUIStore.getState().exitOrganizeMode();
    expect(useUIStore.getState().organizeMode).toBe(false);
    expect(useUIStore.getState().sidebarOpen).toBe(true);
  });

  it('supports single-click selection, Ctrl+click multi-selection, marquee lasso, and clears on Escape', async () => {
    renderWorkspace();
    expect(await screen.findByText('未分类零散项')).toBeInTheDocument();

    const looseEl = screen.getByTestId('organize-task-l1');
    const childEl = screen.getByTestId('organize-task-c1');

    // 单击直接选中，顶栏原地变形且不出现悬浮胶囊
    fireEvent.click(looseEl);
    expect(looseEl).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('organize-selection-bar')).toHaveTextContent('已选 1 项');
    expect(screen.queryByTestId('organize-selection-pill')).not.toBeInTheDocument();

    // Ctrl+点击加选第二项
    fireEvent.click(childEl, { ctrlKey: true });
    expect(looseEl).toHaveAttribute('data-selected', 'true');
    expect(childEl).toHaveAttribute('data-selected', 'true');
    expect(screen.getByTestId('organize-selection-bar')).toHaveTextContent('已选 2 项');

    // 按 Escape 清空选中，顶栏恢复筛选态
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('organize-selection-bar')).not.toBeInTheDocument();
    expect(looseEl).not.toHaveAttribute('data-selected');

    // 空白处橡皮筋拉框多选
    const canvas = screen.getByTestId('organize-canvas');
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      right: 900,
      bottom: 700,
      width: 900,
      height: 700,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    vi.spyOn(looseEl, 'getBoundingClientRect').mockReturnValue({
      left: 40,
      top: 40,
      right: 220,
      bottom: 100,
      width: 180,
      height: 60,
      x: 40,
      y: 40,
      toJSON: () => ({}),
    });
    vi.spyOn(childEl, 'getBoundingClientRect').mockReturnValue({
      left: 40,
      top: 140,
      right: 220,
      bottom: 180,
      width: 180,
      height: 40,
      x: 40,
      y: 140,
      toJSON: () => ({}),
    });

    fireEvent.pointerDown(canvas, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 250, clientY: 200 });
    expect(screen.getByTestId('organize-marquee-box')).toBeInTheDocument();
    expect(screen.getByTestId('organize-selection-bar')).toHaveTextContent('已选 2 项');

    fireEvent.pointerUp(window);
    expect(screen.queryByTestId('organize-marquee-box')).not.toBeInTheDocument();
    expect(screen.getByTestId('organize-selection-bar')).toHaveTextContent('已选 2 项');
  });

  it('supports morphing header actions, hover quick-complete, and E/S/X keyboard shortcuts with undo', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      renderWorkspace();
      expect(await screen.findByText('未分类零散项')).toBeInTheDocument();

      // 悬停左侧勾选圈一键完成单条零散任务并可撤销
      fireEvent.click(screen.getByRole('button', { name: '标记完成 未分类零散项' }));
      await waitFor(() => {
        expect(screen.queryByTestId('organize-task-l1')).not.toBeInTheDocument();
      });
      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      await waitFor(() => {
        expect(screen.getByTestId('organize-task-l1')).toBeInTheDocument();
      });

      // 单选已挂起任务时顶栏变形为「恢复」，按 S 键恢复并验证可撤销
      fireEvent.click(screen.getByTestId('organize-task-l2'));
      expect(within(screen.getByTestId('organize-selection-bar')).getByRole('button', { name: '恢复' })).toBeInTheDocument();
      fireEvent.keyDown(window, { key: 's' });
      await waitFor(() => {
        expect(within(screen.getByTestId('organize-task-l2')).queryByText('已挂起')).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      await waitFor(() => {
        expect(within(screen.getByTestId('organize-task-l2')).getByText('已挂起')).toBeInTheDocument();
      });

      // 单选活跃任务按 S 暂缓再撤销
      fireEvent.click(screen.getByTestId('organize-task-l1'));
      expect(within(screen.getByTestId('organize-selection-bar')).getByRole('button', { name: '暂缓' })).toBeInTheDocument();
      fireEvent.keyDown(window, { key: 's' });
      await waitFor(() => {
        expect(within(screen.getByTestId('organize-task-l1')).getByText('已挂起')).toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      await waitFor(() => {
        expect(within(screen.getByTestId('organize-task-l1')).queryByText('已挂起')).not.toBeInTheDocument();
      });

      // 批量选中后按 E 键完成并验证可撤销
      fireEvent.click(screen.getByTestId('organize-task-l1'));
      fireEvent.click(screen.getByTestId('organize-task-c1'), { ctrlKey: true });
      fireEvent.keyDown(window, { key: 'e' });

      await waitFor(() => {
        expect(screen.queryByTestId('organize-task-l1')).not.toBeInTheDocument();
        expect(screen.queryByTestId('organize-task-c1')).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      await waitFor(() => {
        expect(screen.getByTestId('organize-task-l1')).toBeInTheDocument();
        expect(screen.getByTestId('organize-task-c1')).toBeInTheDocument();
      });

      // 批量选中（包含已挂起任务 l2）按 X 键放弃并验证撤销还原挂起态
      fireEvent.click(screen.getByTestId('organize-task-l1'));
      fireEvent.click(screen.getByTestId('organize-task-l2'), { ctrlKey: true });
      fireEvent.keyDown(window, { key: 'x' });

      await waitFor(() => {
        expect(screen.queryByTestId('organize-task-l1')).not.toBeInTheDocument();
        expect(screen.queryByTestId('organize-task-l2')).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      await waitFor(() => {
        expect(screen.getByTestId('organize-task-l1')).toBeInTheDocument();
        expect(screen.getByTestId('organize-task-l2')).toBeInTheDocument();
      });
      expect(within(screen.getByTestId('organize-task-l2')).getByText('已挂起')).toBeInTheDocument();

      // 顶栏点击批量删除
      fireEvent.click(screen.getByTestId('organize-task-l1'));
      fireEvent.click(screen.getByTestId('organize-task-l2'), { ctrlKey: true });
      fireEvent.click(within(screen.getByTestId('organize-selection-bar')).getByRole('button', { name: '删除' }));

      expect(confirmSpy).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(screen.queryByTestId('organize-task-l1')).not.toBeInTheDocument();
        expect(screen.queryByTestId('organize-task-l2')).not.toBeInTheDocument();
      });
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it('supports inline tag creation, child tag creation, and tag renaming via context menu', async () => {
    renderWorkspace();
    expect(await screen.findByText('未分类零散项')).toBeInTheDocument();

    // 点击统一的「+ 新建标签」入口，原地变为输入框并创建一级标签（不再存在重复入口）
    fireEvent.click(screen.getByRole('button', { name: '新建标签' }));
    expect(screen.queryByTestId('organize-new-tag-bucket')).not.toBeInTheDocument();
    const rootInput = screen.getByRole('textbox', { name: '新建标签名称' });
    fireEvent.change(rootInput, { target: { value: '上线准备' } });
    fireEvent.keyDown(rootInput, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByText('上线准备')).toBeInTheDocument();
    });
    expect(screen.getByTestId('organize-new-tag-bucket')).toBeInTheDocument();

    // 右键一级标签添加子标签
    fireEvent.contextMenu(screen.getByTestId('organize-tag-bucket-t-life'));
    const tagMenu = screen.getByTestId('organize-tag-context-menu');
    fireEvent.click(within(tagMenu).getByRole('menuitem', { name: '添加子标签' }));

    const childInput = screen.getByRole('textbox', { name: '新建子标签名称' });
    fireEvent.change(childInput, { target: { value: '租房' } });
    fireEvent.keyDown(childInput, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByText('租房')).toBeInTheDocument();
    });

    // 右键标签重命名
    fireEvent.contextMenu(screen.getByTestId('organize-tag-bucket-t-life'));
    fireEvent.click(within(screen.getByTestId('organize-tag-context-menu')).getByRole('menuitem', { name: '重命名标签' }));

    const renameInput = screen.getByRole('textbox', { name: '重命名标签' });
    fireEvent.change(renameInput, { target: { value: '日常生活' } });
    fireEvent.keyDown(renameInput, { key: 'Enter' });

    await waitFor(() => {
      expect(screen.getByTestId('organize-tag-bucket-t-life')).toHaveTextContent('日常生活');
      expect(screen.getByTestId('organize-parent-card-p2')).toHaveTextContent('日常生活');
    });
  });

  it('supports single-item and batch task context menus, inline rename on loose/subtask, and Escape layering', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    try {
      renderWorkspace();
      expect(await screen.findByText('未分类零散项')).toBeInTheDocument();

      // 单条右键重命名零散任务
      fireEvent.contextMenu(screen.getByTestId('organize-task-l1'));
      const singleMenu = screen.getByTestId('organize-task-context-menu');
      fireEvent.click(within(singleMenu).getByRole('menuitem', { name: '重命名' }));

      const looseInput = screen.getByRole('textbox', { name: '编辑任务标题' });
      fireEvent.change(looseInput, { target: { value: '整理后的零散项' } });
      fireEvent.keyDown(looseInput, { key: 'Enter' });

      await waitFor(() => {
        expect(screen.getByText('整理后的零散项')).toBeInTheDocument();
      });

      // 单条右键放弃子任务并可撤销
      fireEvent.contextMenu(screen.getByTestId('organize-task-c1'));
      fireEvent.click(
        within(screen.getByTestId('organize-task-context-menu')).getByRole('menuitem', { name: '放弃任务' }),
      );
      await waitFor(() => {
        expect(screen.queryByTestId('organize-task-c1')).not.toBeInTheDocument();
      });

      fireEvent.click(screen.getByRole('button', { name: '撤销' }));
      await waitFor(() => {
        expect(screen.getByTestId('organize-task-c1')).toBeInTheDocument();
      });

      // 多选后右键其中一项 -> 按 Esc 仅关闭菜单不清空多选，再次打开可批量完成
      fireEvent.click(screen.getByTestId('organize-task-l1'), { ctrlKey: true });
      fireEvent.click(screen.getByTestId('organize-task-c1'), { ctrlKey: true });
      fireEvent.contextMenu(screen.getByTestId('organize-task-l1'));
      expect(screen.getByTestId('organize-task-context-menu')).toHaveTextContent('完成 2 项');

      fireEvent.keyDown(window, { key: 'Escape' });
      expect(screen.queryByTestId('organize-task-context-menu')).not.toBeInTheDocument();
      expect(screen.getByTestId('organize-selection-bar')).toHaveTextContent('已选 2 项');

      // 多选时按 Delete 快捷键触发批量删除
      fireEvent.keyDown(window, { key: 'Delete' });
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(screen.queryByTestId('organize-task-l1')).not.toBeInTheDocument();
        expect(screen.queryByTestId('organize-task-c1')).not.toBeInTheDocument();
      });
    } finally {
      confirmSpy.mockRestore();
    }
  });
});
