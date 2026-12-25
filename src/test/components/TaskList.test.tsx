import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, screen } from '@testing-library/react';
import { TaskList } from '../../components/tasks/TaskList';
import { renderWithProviders, buildTask } from '../test-utils';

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
  useReorderTasks: () => ({ mutate: mockReorderMutate }),
  useUpdateTask: () => ({ mutate: vi.fn() }),
  useDeleteTask: () => ({ mutate: vi.fn() }),
  useDuplicateTask: () => ({ mutate: vi.fn() }),
  useCreateTask: () => ({ mutate: vi.fn() }),
  useToggleMyDay: () => vi.fn(),
}));

vi.mock('../../hooks/useTags', () => ({
  useTags: () => ({ data: null, isLoading: false }),
}));

const mockUiState = {
  selectedTaskId: null as string | null,
  setSelectedTaskId: vi.fn(),
  selectionMode: false,
  selectedTaskIds: new Set<string>(),
  enterSelectionMode: vi.fn(),
  toggleTaskSelection: vi.fn(),
  theme: 'light',
  globalSubtasksExpanded: false,
  sortMode: 'manual' as string,
};

vi.mock('../../stores/uiStore', () => ({
  useUIStore: Object.assign(
    vi.fn((selector?: (state: typeof mockUiState) => unknown) => {
      if (typeof selector === 'function') return selector(mockUiState);
      return mockUiState;
    }),
    {
      getState: () => mockUiState,
      subscribe: () => () => {},
    },
  ),
}));

describe('TaskList', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    dnd.contextProps = null;
    mockUiState.selectionMode = false;
    mockUiState.sortMode = 'manual';
  });

  it('renders task cards for each task', () => {
    const tasks = [
      buildTask({ id: 'task-1', title: 'First Task' }),
      buildTask({ id: 'task-2', title: 'Second Task' }),
    ];
    renderWithProviders(<TaskList tasks={tasks} />);
    expect(screen.getByText('First Task')).toBeInTheDocument();
    expect(screen.getByText('Second Task')).toBeInTheDocument();
  });

  it('renders empty container when no tasks', () => {
    const { container } = renderWithProviders(<TaskList tasks={[]} />);
    const dndList = container.querySelector('.flex.flex-col');
    expect(dndList).toBeInTheDocument();
    expect(dndList?.children.length).toBe(0);
  });

  it('renders a compact stacked DragOverlay when dragging a task with subtasks', () => {
    const parent = buildTask({
      id: 'parent-1',
      title: 'Release v1.0',
      children: [
        buildTask({ id: 'c1', title: 'Sub 1', parent_task_id: 'parent-1', is_completed: true }),
        buildTask({ id: 'c2', title: 'Sub 2', parent_task_id: 'parent-1', is_completed: false }),
      ],
    });
    const peer = buildTask({ id: 'task-2', title: 'Peer Task' });

    renderWithProviders(<TaskList tasks={[parent, peer]} />);

    const onDragStart = dnd.contextProps!.onDragStart as (event: unknown) => void;
    act(() => {
      onDragStart({
        active: {
          id: 'parent-1',
          rect: { current: { initial: { width: 520, top: 100, height: 240 } } },
        },
        activatorEvent: new PointerEvent('pointerdown', { clientX: 200, clientY: 120 }),
      });
    });

    const overlay = screen.getByTestId('task-drag-overlay');
    expect(overlay).toHaveStyle({ width: '520px' });
    expect(screen.getByTestId('task-drag-overlay-stack')).toBeInTheDocument();
    expect(screen.getByTestId('task-drag-overlay-subtask-badge')).toHaveTextContent('1/2');
  });

  it('shows insertion indicator without scaling rows and commits reorder on drop', () => {
    const tasks = [
      buildTask({ id: 't1', title: 'Task A', sort_order: 0 }),
      buildTask({ id: 't2', title: 'Task B', sort_order: 1 }),
      buildTask({ id: 't3', title: 'Task C', sort_order: 2 }),
    ];

    const { container } = renderWithProviders(<TaskList tasks={tasks} />);

    const onDragStart = dnd.contextProps!.onDragStart as (event: unknown) => void;
    const onDragMove = dnd.contextProps!.onDragMove as (event: unknown) => void;
    const onDragEnd = dnd.contextProps!.onDragEnd as (event: unknown) => void;

    act(() => {
      onDragStart({
        active: { id: 't1', rect: { current: { initial: { width: 480, top: 0, height: 56 } } } },
        activatorEvent: new PointerEvent('pointerdown', { clientX: 120, clientY: 20 }),
      });
      onDragMove({
        active: { id: 't1' },
        collisions: [{ id: 't3', data: { slotIndex: 2 } }],
      });
    });

    // Insertion line renders above Task C (slot 2), and no row receives any scale transform.
    expect(screen.getByTestId('task-drop-indicator-top')).toBeInTheDocument();
    const listRows = Array.from(container.querySelector('.flex.flex-col')!.children) as HTMLElement[];
    for (const row of listRows) {
      expect(row.style.transform).toBe('');
    }

    // Move to the bottom-most slot (slot 3 -> after Task C)
    act(() => {
      onDragMove({
        active: { id: 't1' },
        collisions: [{ id: 't3', data: { slotIndex: 3 } }],
      });
    });
    expect(screen.getByTestId('task-drop-indicator-bottom')).toBeInTheDocument();

    act(() => {
      onDragEnd({
        active: { id: 't1' },
        over: { id: 't3' },
        collisions: [{ id: 't3', data: { slotIndex: 3 } }],
      });
    });

    expect(screen.queryByTestId('task-drop-indicator-bottom')).not.toBeInTheDocument();
    expect(screen.queryByTestId('task-drag-overlay')).not.toBeInTheDocument();
    expect(mockReorderMutate).toHaveBeenCalledWith(
      [
        { id: 't2', sort_order: 0, parent_task_id: null },
        { id: 't3', sort_order: 1, parent_task_id: null },
        { id: 't1', sort_order: 2, parent_task_id: null },
      ],
      expect.objectContaining({ onError: expect.any(Function) }),
    );
  });

  it('does not reorder when dropped with empty collisions (cancelled or no-op)', () => {
    const tasks = [
      buildTask({ id: 't1', title: 'Task A', sort_order: 0 }),
      buildTask({ id: 't2', title: 'Task B', sort_order: 1 }),
    ];

    renderWithProviders(<TaskList tasks={tasks} />);

    const onDragEnd = dnd.contextProps!.onDragEnd as (event: unknown) => void;
    act(() => {
      onDragEnd({
        active: { id: 't1' },
        over: null,
        collisions: [],
      });
    });

    expect(mockReorderMutate).not.toHaveBeenCalled();
  });

  it('disables grab cursor when sortMode is not manual', () => {
    mockUiState.sortMode = 'priority';
    const tasks = [buildTask({ id: 't1', title: 'Sorted Task' })];

    const { container } = renderWithProviders(<TaskList tasks={tasks} />);
    const row = container.querySelector('.flex.flex-col')?.firstElementChild as HTMLElement;
    expect(row.className).toContain('cursor-default');
    expect(row.className).not.toContain('cursor-grab');
  });
});
