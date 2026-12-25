import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { useDesktopTaskStatusFilter } from '../../hooks/useDesktopTaskStatusFilter';
import { useUIStore } from '../../stores/uiStore';
import { buildTask } from '../test-utils';

describe('useDesktopTaskStatusFilter', () => {
  beforeEach(() => {
    useUIStore.setState({
      taskStatusFilter: 'all',
      taskStatusFilterScope: null,
      taskStatusFiltersByScope: {},
      lastStatusOverrideKey: null,
      selectedTaskId: 'completed',
      selectedTaskIds: new Set(['active', 'completed']),
      selectableIds: ['active', 'completed'],
    });
  });

  it('clears hidden bulk selection and detail when the status changes', async () => {
    const tasks = [
      buildTask({ id: 'active' }),
      buildTask({ id: 'completed', is_completed: true }),
    ];
    const { result } = renderHook(() => useDesktopTaskStatusFilter(tasks, '2026-07-11'));

    act(() => result.current.setStatusFilter('active'));

    await waitFor(() => expect(result.current.filteredTasks.map((task) => task.id)).toEqual(['active']));
    await waitFor(() => expect(useUIStore.getState().selectedTaskId).toBeNull());
    expect([...useUIStore.getState().selectedTaskIds]).toEqual(['active']);
    expect(useUIStore.getState().selectableIds).toEqual(['active']);
  });

  it('isolates filter state across page scopes and applies one-shot route overrides cleanly', async () => {
    const tasks = [
      buildTask({ id: 'active' }),
      buildTask({ id: 'suspended', is_suspended: true }),
      buildTask({ id: 'completed', is_completed: true }),
    ];
    useUIStore.setState({ taskStatusFilter: 'open' });

    type HookProps = { scope: string; overrideFilter?: 'all'; overrideKey?: string };
    const { result, rerender } = renderHook(
      ({ scope, overrideFilter, overrideKey }: HookProps) =>
        useDesktopTaskStatusFilter(tasks, { today: '2026-07-11', scope, overrideFilter, overrideKey }),
      { initialProps: { scope: 'all' } as HookProps },
    );

    // 全部任务切到已完成
    act(() => result.current.setStatusFilter('completed'));
    expect(result.current.statusFilter).toBe('completed');
    expect(result.current.filteredTasks.map((t) => t.id)).toEqual(['completed']);

    // 切到「我的一天」作用域：立即回落到默认未完成（进行中 + 已挂起），不被已完成污染
    rerender({ scope: 'myday' });
    expect(result.current.statusFilter).toBe('open');
    expect(result.current.filteredTasks.map((t) => t.id)).toEqual(['active', 'suspended']);

    // 从复盘带 overrideFilter='all' 跳回全部任务：立即生效，且后续手动切换不受卡死
    rerender({ scope: 'all', overrideFilter: 'all', overrideKey: 'review-nav-1' });
    expect(result.current.statusFilter).toBe('all');
    expect(result.current.filteredTasks.map((t) => t.id)).toEqual(['active', 'suspended', 'completed']);

    act(() => result.current.setStatusFilter('active'));
    expect(result.current.statusFilter).toBe('active');
    expect(result.current.filteredTasks.map((t) => t.id)).toEqual(['active']);
  });
});
