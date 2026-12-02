import { useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DatePicker } from '../../components/shared/DatePicker';
import { renderWithProviders } from '../test-utils';

function ControlledDatePicker({ initial = '', showTime = true }: { initial?: string; showTime?: boolean }) {
  const [val, setVal] = useState(initial);
  return <DatePicker value={val} onChange={setVal} showTime={showTime} />;
}

describe('DatePicker', () => {
  it('renders trigger button', () => {
    renderWithProviders(<DatePicker value="" onChange={vi.fn()} />);
    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBeGreaterThanOrEqual(1);
  });

  it('shows formatted date in trigger when value is set', () => {
    renderWithProviders(<DatePicker value="2026-06-15" onChange={vi.fn()} />);
    // Trigger should show the date text
    expect(screen.getByText('2026-06-15')).toBeInTheDocument();
  });

  it('opens calendar on click', async () => {
    const user = userEvent.setup();
    renderWithProviders(<DatePicker value="" onChange={vi.fn()} />);
    const trigger = screen.getAllByRole('button')[0];
    await user.click(trigger);
    expect(screen.getByText('\u65e5')).toBeInTheDocument();
    expect(screen.getByText('\u4e00')).toBeInTheDocument();
  });

  it('syncs time input when clicking quick presets and supports in-place time grid', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ControlledDatePicker initial="2026-08-15 15:00" />);
    await user.click(screen.getAllByRole('button')[0]);

    // 点击底部预设立即同步输入框（修复旧版不同步 Bug）
    await user.click(screen.getByRole('button', { name: '09:00' }));
    expect(screen.getByLabelText('截止时间')).toHaveValue('09:00');

    // 点「选择时间」原地切换到上午/下午/晚间点阵
    await user.click(screen.getByRole('button', { name: /选择时间/ }));
    expect(screen.getByText('上午')).toBeInTheDocument();
    expect(screen.getByText('下午')).toBeInTheDocument();
    expect(screen.getByText('晚间')).toBeInTheDocument();

    // 点击点阵中的时间点，立即选中并返回日历视图
    await user.click(screen.getByRole('button', { name: '16:00' }));
    expect(screen.getByLabelText('截止时间')).toHaveValue('16:00');
    expect(screen.getByText('日')).toBeInTheDocument();
  });

  it('parses direct-typed compact 4-digit time on Enter', async () => {
    const user = userEvent.setup();
    renderWithProviders(<ControlledDatePicker initial="2026-08-15 15:00" />);
    await user.click(screen.getAllByRole('button')[0]);

    const timeInput = screen.getByLabelText('截止时间');
    await user.clear(timeInput);
    await user.type(timeInput, '1645{Enter}');
    expect(screen.getByLabelText('截止时间')).toHaveValue('16:45');
  });
});
