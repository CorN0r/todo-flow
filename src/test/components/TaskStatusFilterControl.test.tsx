import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import i18n from '../../i18n';
import { TaskStatusFilterControl } from '../../components/shared/TaskStatusFilterControl';
import type { TaskStatusCounts } from '../../lib/taskStatusFilter';
import { renderWithProviders } from '../test-utils';

const counts: TaskStatusCounts = {
  open: 4,
  all: 7,
  active: 3,
  suspended: 1,
  completed: 2,
  abandoned: 1,
  overdue: 2,
};

afterEach(async () => {
  await i18n.changeLanguage('zh-CN');
});

describe('TaskStatusFilterControl', () => {
  it('renders a compact status trigger with current label and count', () => {
    renderWithProviders(<TaskStatusFilterControl value="open" counts={counts} onChange={vi.fn()} />);
    const trigger = screen.getByRole('button', { name: '未完成 4' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: '恢复默认（未完成）' })).not.toBeInTheDocument();
  });

  it('uses short label on the trigger for all-statuses while keeping explicit label in menu', () => {
    const onChange = vi.fn();
    renderWithProviders(<TaskStatusFilterControl value="all" counts={counts} onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: '全部 7' });
    fireEvent.click(trigger);

    expect(screen.getAllByRole('separator')).toHaveLength(2);
    expect(screen.queryByRole('menuitemradio', { name: /逾期/ })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitemradio', { name: /全部状态/ })).toHaveAttribute('aria-checked', 'true');

    fireEvent.click(screen.getByRole('menuitemradio', { name: /已完成/ }));
    expect(onChange).toHaveBeenCalledWith('completed');
  });

  it('exposes overdue as an independent toggle pill that enters and exits overdue focus', () => {
    const onChange = vi.fn();
    const { rerender } = renderWithProviders(
      <TaskStatusFilterControl value="suspended" counts={counts} onChange={onChange} />,
    );
    const overdueBtn = screen.getByRole('button', { name: '逾期 2' });
    expect(overdueBtn).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(overdueBtn);
    expect(onChange).toHaveBeenLastCalledWith('overdue');

    rerender(<TaskStatusFilterControl value="overdue" counts={counts} onChange={onChange} />);
    expect(screen.getByRole('button', { name: '逾期 2' })).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: '逾期 2' }));
    expect(onChange).toHaveBeenLastCalledWith('suspended');
  });

  it('hides the overdue pill when there are no overdue tasks and overdue is not active', () => {
    renderWithProviders(
      <TaskStatusFilterControl value="open" counts={{ ...counts, overdue: 0 }} onChange={vi.fn()} />,
    );
    expect(screen.queryByRole('button', { name: /逾期/ })).not.toBeInTheDocument();
  });

  it('anchors the popover left-aligned to the trigger and supports keyboard navigation', () => {
    const onChange = vi.fn();
    renderWithProviders(<TaskStatusFilterControl value="open" counts={counts} onChange={onChange} />);
    const trigger = screen.getByRole('button', { name: '未完成 4' });
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue({
      left: 132,
      right: 210,
      top: 24,
      bottom: 50,
      width: 78,
      height: 26,
      x: 132,
      y: 24,
      toJSON: () => ({}),
    });

    fireEvent.click(trigger);
    const menu = screen.getByRole('menu', { name: '筛选任务状态' });
    expect(menu).toHaveStyle({ left: '132px', top: '56px' });

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveTextContent('进行中');

    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(document.activeElement).toBe(trigger);
  });

  it('provides an inline one-click reset button when a non-default status is active', () => {
    const onChange = vi.fn();
    renderWithProviders(<TaskStatusFilterControl value="completed" counts={counts} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: '恢复默认（未完成）' }));
    expect(onChange).toHaveBeenCalledWith('open');
  });

  it('uses localized labels after changing language', async () => {
    await i18n.changeLanguage('en-US');
    renderWithProviders(<TaskStatusFilterControl value="open" counts={counts} onChange={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Open 4' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Overdue 2' })).toBeInTheDocument();
  });
});
