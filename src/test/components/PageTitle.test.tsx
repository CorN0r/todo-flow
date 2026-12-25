import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { PageTitle } from '../../components/shared/PageTitle';
import { useUIStore } from '../../stores/uiStore';
import { useIntakeStore } from '../../stores/intakeStore';
import { renderWithProviders } from '../test-utils';

describe('PageTitle display popover & split CTA', () => {
  beforeEach(() => {
    useUIStore.setState({ globalSubtasksExpanded: false, aiIntakeOpen: false });
    useIntakeStore.getState().resetAll();
  });

  it('显示面板包含五种视图并标出当前项', () => {
    const onViewChange = vi.fn();
    renderWithProviders(<PageTitle title="全部任务" taskCount={2} taskViewMode="list" onViewChange={onViewChange} />);

    const trigger = screen.getByRole('button', { name: '显示' });
    fireEvent.click(trigger);

    const dialog = screen.getByRole('dialog', { name: '显示设置' });
    const viewGroup = within(dialog).getByRole('radiogroup', { name: '视图布局' });
    const items = within(viewGroup).getAllByRole('radio');
    expect(items.map((item) => item.getAttribute('aria-label'))).toEqual(['列表', '便签墙', '一体式', '看板', '四象限']);
    expect(within(viewGroup).getByRole('radio', { name: '列表' })).toHaveAttribute('aria-checked', 'true');
    expect(within(viewGroup).getByRole('radio', { name: '看板' })).toHaveAttribute('aria-checked', 'false');
  });

  it('切换视图不亮提示点；仅非手动排序或展开子任务时亮提示点，重置不改动用户所选视图', () => {
    const onViewChange = vi.fn();
    const onSortChange = vi.fn();
    const { rerender } = renderWithProviders(
      <PageTitle
        title="全部任务"
        taskCount={2}
        taskViewMode="list"
        onViewChange={onViewChange}
        sortMode="manual"
        onSortChange={onSortChange}
      />,
    );

    expect(screen.queryByTestId('display-non-default-dot')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '显示' }));
    fireEvent.click(screen.getByRole('radio', { name: '便签墙' }));
    expect(onViewChange).toHaveBeenCalledWith('wall');

    // 切到便签墙（个人持久偏好）：不亮提示点，也不出现重置按钮
    rerender(
      <PageTitle
        title="全部任务"
        taskCount={2}
        taskViewMode="wall"
        onViewChange={onViewChange}
        sortMode="manual"
        onSortChange={onSortChange}
      />,
    );
    expect(screen.queryByTestId('display-non-default-dot')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '重置' })).not.toBeInTheDocument();

    // 切到优先级排序（临时覆盖态）：亮提示点，点重置只重置排序，不改动便签墙视图
    onViewChange.mockClear();
    rerender(
      <PageTitle
        title="全部任务"
        taskCount={2}
        taskViewMode="wall"
        onViewChange={onViewChange}
        sortMode="priority"
        onSortChange={onSortChange}
      />,
    );

    expect(screen.getByTestId('display-non-default-dot')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重置' }));
    expect(onSortChange).toHaveBeenCalledWith('manual');
    expect(onViewChange).not.toHaveBeenCalled();
  });

  it('看板与四象限下没有展开全部子任务开关，且工具栏无常驻多选按钮', () => {
    for (const mode of ['kanban', 'matrix'] as const) {
      const { unmount } = renderWithProviders(
        <PageTitle title="全部任务" taskCount={2} taskViewMode={mode} onViewChange={vi.fn()} />,
      );
      expect(screen.queryByRole('button', { name: /多选/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: '显示' }));
      expect(screen.queryByRole('switch', { name: '展开全部子任务' })).not.toBeInTheDocument();
      unmount();
    }
  });

  it('列表下工具栏精简为显示、整理与分体新建，展开全部子任务开关在显示面板内', () => {
    renderWithProviders(
      <PageTitle
        title="全部任务"
        taskCount={2}
        taskViewMode="list"
        onViewChange={vi.fn()}
        onToggleOrganize={vi.fn()}
        onNewTask={vi.fn()}
      />,
    );
    expect(screen.queryByRole('button', { name: /多选/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '显示' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '整理' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '显示' }));
    const toggle = screen.getByRole('switch', { name: '展开全部子任务' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(useUIStore.getState().globalSubtasksExpanded).toBe(true);
  });

  it('显示面板渲染在页面顶层并用固定定位，点外面或按 Escape 关闭', () => {
    renderWithProviders(<PageTitle title="全部任务" taskCount={2} taskViewMode="list" onViewChange={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: '显示' });

    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: '显示设置' });
    expect(dialog).toHaveClass('fixed');
    expect(trigger.parentElement?.contains(dialog)).toBe(false);

    const backdrop = document.querySelector('.z-40');
    expect(backdrop).toHaveClass('fixed');
    fireEvent.click(backdrop!);
    expect(screen.queryByRole('dialog', { name: '显示设置' })).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole('dialog', { name: '显示设置' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: '显示设置' })).not.toBeInTheDocument();
  });

  it('排序网格覆盖全部排序维度，重复点击方向项翻转升降序', () => {
    const onSortChange = vi.fn();
    const { rerender } = renderWithProviders(
      <PageTitle title="全部任务" taskCount={2} sortMode="manual" onSortChange={onSortChange} />,
    );

    fireEvent.click(screen.getByRole('button', { name: '显示' }));
    const sortGroup = within(screen.getByRole('dialog', { name: '显示设置' })).getByRole('radiogroup', { name: '排序方式' });
    expect(within(sortGroup).getAllByRole('radio')).toHaveLength(6);

    fireEvent.click(within(sortGroup).getByRole('radio', { name: '截止日期 (近→远)' }));
    expect(onSortChange).toHaveBeenCalledWith('date-asc');

    rerender(<PageTitle title="全部任务" taskCount={2} sortMode="date-asc" onSortChange={onSortChange} />);
    fireEvent.click(screen.getByRole('radio', { name: '截止日期 (近→远)' }));
    expect(onSortChange).toHaveBeenCalledWith('date-desc');

    rerender(<PageTitle title="全部任务" taskCount={2} sortMode="created-desc" onSortChange={onSortChange} />);
    fireEvent.click(screen.getByRole('radio', { name: '创建时间 (新→旧)' }));
    expect(onSortChange).toHaveBeenCalledWith('created-asc');

    rerender(<PageTitle title="全部任务" taskCount={2} sortMode="alpha-asc" onSortChange={onSortChange} />);
    fireEvent.click(screen.getByRole('radio', { name: '字母 (A→Z)' }));
    expect(onSortChange).toHaveBeenCalledWith('alpha-desc');
  });

  it('分体主按钮左半新建任务、右半唤起 AI 收集', () => {
    const onNewTask = vi.fn();
    renderWithProviders(<PageTitle title="全部任务" taskCount={2} onNewTask={onNewTask} />);

    const newBtn = screen.getByRole('button', { name: '新建任务' });
    expect(newBtn).toHaveTextContent('新建');
    fireEvent.click(newBtn);
    expect(onNewTask).toHaveBeenCalledTimes(1);

    const aiBtn = screen.getByTestId('page-ai-intake-btn');
    fireEvent.click(aiBtn);
    expect(useUIStore.getState().aiIntakeOpen).toBe(true);
  });
});
