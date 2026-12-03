import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { emit, listen } from '@tauri-apps/api/event';
import { WidgetPage } from '../../pages/WidgetPage';
import { buildTag, buildTask, renderWithProviders } from '../test-utils';

const {
  mockSettings,
  mockTasksList,
  mockTasksGet,
  mockCreateTask,
  mockCreateReminder,
  mockUpdateTask,
  mockOpenTaskNote,
  mockShowMain,
  mockShowContextMenu,
  mockSetWidgetBounds,
  mockEnterFullscreen,
  mockTagsList,
  eventHandlers,
  focusHandlers,
  movedHandlers,
  mockCursorPosition,
  winMock,
} = vi.hoisted(() => {
  const eventHandlers = new Map<string, ((ev: { payload: unknown }) => void)[]>();
  const focusHandlers: ((ev: { payload: boolean }) => void)[] = [];
  const movedHandlers: ((ev: { payload: { x: number; y: number } }) => void)[] = [];
  const mockCursorPosition = vi.fn<() => Promise<{ x: number; y: number } | null>>().mockResolvedValue(null);
  const winMock = {
    setSize: vi.fn().mockResolvedValue(undefined),
    setPosition: vi.fn().mockResolvedValue(undefined),
    setFocus: vi.fn().mockResolvedValue(undefined),
    hide: vi.fn().mockResolvedValue(undefined),
    startDragging: vi.fn().mockResolvedValue(undefined),
    outerPosition: vi.fn().mockResolvedValue({ x: 1800, y: 940 }),
    outerSize: vi.fn().mockResolvedValue({ width: 88, height: 88 }),
    onMoved: vi.fn((cb: (ev: { payload: { x: number; y: number } }) => void) => {
      movedHandlers.push(cb);
      return Promise.resolve(() => {});
    }),
    onFocusChanged: vi.fn((cb: (ev: { payload: boolean }) => void) => {
      focusHandlers.push(cb);
      return Promise.resolve(() => {});
    }),
  };
  return {
    mockSettings: new Map<string, string>(),
    mockTasksList: vi.fn(),
    mockTasksGet: vi.fn(),
    mockCreateTask: vi.fn(),
    mockCreateReminder: vi.fn().mockResolvedValue({ id: 'rem-1' }),
    mockUpdateTask: vi.fn(),
    mockOpenTaskNote: vi.fn().mockResolvedValue(undefined),
    mockShowMain: vi.fn().mockResolvedValue(undefined),
    mockShowContextMenu: vi.fn().mockResolvedValue(undefined),
    mockSetWidgetBounds: vi.fn().mockResolvedValue(undefined),
    mockEnterFullscreen: vi.fn().mockResolvedValue(undefined),
    mockTagsList: vi.fn(),
    eventHandlers,
    focusHandlers,
    movedHandlers,
    mockCursorPosition,
    winMock,
  };
});

vi.mock('@tauri-apps/api/window', () => {
  class LogicalSize {
    width: number;
    height: number;
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
    }
  }
  class PhysicalPosition {
    x: number;
    y: number;
    constructor(x: number, y: number) {
      this.x = x;
      this.y = y;
    }
  }
  return {
    getCurrentWindow: () => winMock,
    LogicalSize,
    PhysicalPosition,
    cursorPosition: mockCursorPosition,
    currentMonitor: vi.fn().mockResolvedValue({
      position: { x: 0, y: 0 },
      size: { width: 1920, height: 1080 },
      workArea: { position: { x: 0, y: 0 }, size: { width: 1920, height: 1040 } },
      scaleFactor: 1,
    }),
    availableMonitors: vi.fn().mockResolvedValue([]),
  };
});

vi.mock('../../domain/repositories/current', () => ({
  getRepositories: () => ({
    tasks: {
      list: mockTasksList,
      get: mockTasksGet,
      create: mockCreateTask,
      update: mockUpdateTask,
    },
    reminders: {
      create: mockCreateReminder,
    },
    tags: {
      list: mockTagsList,
    },
    taskNotes: {
      open: mockOpenTaskNote,
    },
    settings: {
      get: vi.fn((key: string) => Promise.resolve(mockSettings.get(key) ?? null)),
      set: vi.fn((key: string, val: string) => {
        mockSettings.set(key, val);
        return Promise.resolve();
      }),
    },
    platform: {
      showMainFromWidget: mockShowMain,
      showWidgetContextMenu: mockShowContextMenu,
      setWidgetBounds: mockSetWidgetBounds,
      enterPomodoroFullscreen: mockEnterFullscreen,
      exitPomodoroFullscreen: vi.fn().mockResolvedValue(undefined),
    },
  }),
}));

function triggerEvent(name: string, payload?: unknown) {
  const list = eventHandlers.get(name) ?? [];
  for (const fn of list) {
    fn({ payload });
  }
}

describe('WidgetPage 黄金三态与精工展开面板', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSettings.clear();
    eventHandlers.clear();
    focusHandlers.length = 0;
    movedHandlers.length = 0;
    winMock.outerPosition.mockResolvedValue({ x: 1800, y: 940 });
    winMock.outerSize.mockResolvedValue({ width: 88, height: 88 });
    mockCursorPosition.mockResolvedValue(null);

    vi.mocked(listen).mockImplementation((name: string, cb: unknown) => {
      const list = eventHandlers.get(name) ?? [];
      list.push(cb as (ev: { payload: unknown }) => void);
      eventHandlers.set(name, list);
      return Promise.resolve(() => {});
    });

    mockTasksList.mockResolvedValue([
      buildTask({ id: 't1', title: '评审悬浮窗原型', priority: 4, due_date: '2099-01-01', my_day_date: '2026-12-02' }),
      buildTask({ id: 't2', title: '修复坐标偏移', priority: 2, due_date: '2020-01-01', my_day_date: '2026-12-02' }),
      buildTask({ id: 't3', title: '挂起的任务', is_suspended: true, due_date: '2020-01-01', my_day_date: '2026-12-02' }),
    ]);
    mockTasksGet.mockResolvedValue(null);
    mockTagsList.mockResolvedValue([buildTag({ id: 'tag-work', name: '工作' })]);
    mockCreateTask.mockResolvedValue(buildTask({ id: 'new-1', title: '新任务' }));
    mockUpdateTask.mockResolvedValue(buildTask({ id: 't1', is_completed: true }));
  });

  it('默认渲染精工悬浮球（排除挂起任务并显示逾期红点），开启番茄后自动变形为动态胶囊', async () => {
    renderWithProviders(<WidgetPage />);

    const bubble = await screen.findByTestId('widget-watchface-bubble');
    await waitFor(() => {
      expect(bubble).toHaveTextContent('2');
    });
    expect(screen.getByTestId('bubble-overdue-dot')).toBeInTheDocument();

    // 收到番茄运行状态 → 悬浮球自然延展为动态胶囊且按钮可直接暂停
    act(() => {
      triggerEvent('pomodoro-state', {
        mode: 'focus',
        minutes: 24,
        seconds: 18,
        isRunning: true,
        taskTitle: '评审悬浮窗原型',
        sessionStartTime: '2026-12-02T16:00:00Z',
        sessionsInCycle: 0,
        config: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, sessionsUntilLongBreak: 4 },
      });
    });

    const pill = await screen.findByTestId('widget-dynamic-pill');
    expect(pill).toHaveTextContent('24:18');
    expect(pill).toHaveTextContent('评审悬浮窗原型');

    fireEvent.click(screen.getByTestId('pill-pomodoro-toggle'));
    expect(emit).toHaveBeenCalledWith('pomodoro-control', { action: 'pause' });
  });

  it('支持切换侧边抽屉条（B+F 连弧索引签与 A 燕尾书签）及当前聚焦条直勾完成', async () => {
    mockSettings.set('widget_form', 'drawer');
    renderWithProviders(<WidgetPage />);

    expect(await screen.findByTestId('widget-drawer-ear')).toBeInTheDocument();

    // 切换到燕尾书签
    act(() => {
      triggerEvent('widget-drawer-handle-changed', 'ribbon');
    });
    expect(await screen.findByTestId('widget-drawer-ribbon')).toBeInTheDocument();

    // 切换到当前聚焦浮动条并直接勾选首条高优先/逾期任务
    act(() => {
      triggerEvent('widget-form-changed', 'ticker');
    });
    const ticker = await screen.findByTestId('widget-focus-ticker');
    expect(ticker).toHaveTextContent('修复坐标偏移');

    fireEvent.click(screen.getByTestId('ticker-check-btn'));
    await waitFor(() => {
      expect(mockUpdateTask).toHaveBeenCalledWith({ id: 't2', is_completed: true });
    });
  });

  it('展开面板支持 Pin 钉住阻止失焦收回、NLP 快录解析、逾期 Tab 自动防消失、Hover 快捷操作与右键菜单', async () => {
    renderWithProviders(<WidgetPage />);
    const bubble = await screen.findByTestId('widget-watchface-bubble');

    // 单击悬浮球展开
    fireEvent.mouseDown(bubble, { button: 0, clientX: 20, clientY: 20 });
    fireEvent.mouseUp(window, { clientX: 20, clientY: 20 });

    const sheet = await screen.findByTestId('widget-expanded-sheet');
    expect(sheet).toBeInTheDocument();
    // 挂起任务不可见
    expect(screen.queryByText('挂起的任务')).not.toBeInTheDocument();

    // 启用 Pin 后失焦不收回
    fireEvent.click(screen.getByTestId('widget-pin-btn'));
    expect(mockSettings.get('widget_pinned')).toBe('1');
    await act(async () => {
      for (const cb of focusHandlers) cb({ payload: false });
    });
    expect(screen.getByTestId('widget-expanded-sheet')).toBeInTheDocument();

    // 展开态右键菜单（修复原版死代码）可正常弹出
    fireEvent.contextMenu(sheet.parentElement!, { clientX: 120, clientY: 120 });
    expect(await screen.findByTestId('widget-expanded-context-menu')).toBeInTheDocument();

    // 任务行 Hover 动作：启动番茄、固定桌面便签、主窗直达该任务
    fireEvent.click(screen.getByLabelText('开始专注「评审悬浮窗原型」'));
    expect(emit).toHaveBeenCalledWith('pomodoro-control', {
      action: 'start',
      taskId: 't1',
      taskTitle: '评审悬浮窗原型',
    });

    fireEvent.click(screen.getByLabelText('固定为便签「评审悬浮窗原型」'));
    expect(mockOpenTaskNote).toHaveBeenCalledWith('t1');

    fireEvent.click(screen.getByLabelText('在主窗口打开「评审悬浮窗原型」'));
    expect(mockShowMain).toHaveBeenCalledWith('t1');

    // NLP 快录解析与提交（nlp.ts 约定优先级 ! 写在末尾）
    const input = screen.getByTestId('widget-quickadd-input');
    fireEvent.change(input, { target: { value: '明天下午3点 发周报 #工作 !!' } });
    expect(screen.getByTestId('widget-nlp-preview')).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() => {
      expect(mockCreateTask).toHaveBeenCalledWith(
        expect.objectContaining({
          title: '发周报',
          priority: 2,
          tag_ids: ['tag-work'],
          reminder: '0m',
        }),
      );
      expect(mockCreateReminder).toHaveBeenCalledWith(
        expect.objectContaining({
          taskId: 'new-1',
          offset: '0m',
        }),
      );
    });

    // 在「逾期」Tab 创建普通任务时自动切至「今天」并给出反馈
    fireEvent.click(screen.getByRole('button', { name: /逾期/ }));
    fireEvent.change(input, { target: { value: '补发邮件' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(await screen.findByTestId('widget-quickadd-feedback')).toHaveTextContent(
      '已创建到「今天」',
    );

    // 取消 Pin 后：第一次 Esc 关闭右键菜单，第二次 Esc 折叠回紧凑态
    fireEvent.click(screen.getByTestId('widget-pin-btn'));
    fireEvent.blur(input);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('widget-expanded-context-menu')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(await screen.findByTestId('widget-watchface-bubble')).toBeInTheDocument();
    expect(mockSetWidgetBounds).toHaveBeenCalled();
  });

  it('悬停打开的抽屉在鼠标离开后自动折叠；拖动展开抽屉至左屏边后自动换边并停留在新位置', async () => {
    mockSettings.set('widget_form', 'drawer');
    mockSettings.set('widget_drawer_side', 'right');
    winMock.outerPosition.mockResolvedValue({ x: 1876, y: 420 });

    renderWithProviders(<WidgetPage />);
    const ear = await screen.findByTestId('widget-drawer-ear');
    expect(ear).toHaveAttribute('data-side', 'right');

    // 悬停触发展开（>280ms）
    fireEvent.mouseEnter(ear);
    const sheet = await screen.findByTestId('widget-expanded-sheet', {}, { timeout: 1500 });
    expect(sheet).toBeInTheDocument();

    // 鼠标移出抽屉后自动折叠回拉手（360ms 延迟）
    fireEvent.mouseLeave(sheet.parentElement!);
    const collapsedEar = await screen.findByTestId('widget-drawer-ear', {}, { timeout: 1500 });
    expect(collapsedEar).toBeInTheDocument();

    // 单击拉手展开抽屉，模拟拖动到屏幕左侧（x=40, y=300）后点击关闭，应换边贴左并停留在新位置
    fireEvent.mouseDown(collapsedEar, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseUp(window, { clientX: 10, clientY: 10 });
    await screen.findByTestId('widget-expanded-sheet');

    // 等待程序化移动静默窗口过期后，模拟用户拖动到左半屏
    await new Promise((r) => setTimeout(r, 220));
    winMock.outerPosition.mockResolvedValue({ x: 40, y: 300 });
    act(() => {
      for (const cb of movedHandlers) cb({ payload: { x: 40, y: 300 } });
    });

    fireEvent.click(screen.getByTestId('widget-collapse-btn'));
    const leftEar = await screen.findByTestId('widget-drawer-ear');
    expect(leftEar).toHaveAttribute('data-side', 'left');
    expect(mockSettings.get('widget_drawer_side')).toBe('left');
    // 关闭后应留在左侧 x=0，而非弹回旧右侧位置 x=1876（ear 窗口尺寸 48×136）
    expect(mockSetWidgetBounds).toHaveBeenLastCalledWith(0, expect.any(Number), 48, 136);
  });

  it('排查加固：拖动抽屉柄吞掉 mouseup 后悬停仍可用、右键取消悬停防背后弹开、点 X 关闭后防瞬间重弹、IME 组词不误提交', async () => {
    mockSettings.set('widget_form', 'drawer');
    mockSettings.set('widget_drawer_side', 'right');
    mockSettings.set('widget_x', '1872');
    mockSettings.set('widget_y', '420');
    winMock.outerPosition.mockResolvedValue({ x: 1872, y: 420 });

    renderWithProviders(<WidgetPage />);
    const ear = await screen.findByTestId('widget-drawer-ear');

    // 1. 右键抽屉柄必须立刻取消悬停展开定时器，不能 280ms 后在菜单背后弹开
    fireEvent.mouseEnter(ear);
    fireEvent.mouseDown(ear, { button: 2, clientX: 10, clientY: 10 });
    fireEvent.contextMenu(ear, { clientX: 10, clientY: 10 });
    await new Promise((r) => setTimeout(r, 340));
    expect(screen.queryByTestId('widget-expanded-sheet')).not.toBeInTheDocument();
    expect(mockShowContextMenu).toHaveBeenCalled();

    // 2. 拖动抽屉柄触发 startDragging() 且模拟 Windows 吞掉 mouseup（不派发 mouseup/blur）
    fireEvent.mouseDown(ear, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.mouseMove(window, { clientX: 10, clientY: 40 });
    expect(winMock.startDragging).toHaveBeenCalled();

    // 拖动冷却（450ms）过后，再次悬停应能正常展开（pointerDownRef 不卡死）
    await new Promise((r) => setTimeout(r, 500));
    fireEvent.mouseEnter(ear);
    const sheet = await screen.findByTestId('widget-expanded-sheet', {}, { timeout: 1200 });
    expect(sheet).toBeInTheDocument();

    // 3. IME 中文输入法组词态（keyCode=229）按 Enter 不得误提交半成品拼音
    const input = screen.getByTestId('widget-quickadd-input');
    fireEvent.change(input, { target: { value: 'mingtian' } });
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 });
    expect(mockCreateTask).not.toHaveBeenCalled();

    // 4. 点 X 关闭后 700ms 冷却期内鼠标落到抽屉柄上不得瞬间重弹
    fireEvent.click(screen.getByTestId('widget-collapse-btn'));
    const collapsedEar = await screen.findByTestId('widget-drawer-ear');
    fireEvent.mouseEnter(collapsedEar);
    await new Promise((r) => setTimeout(r, 340));
    expect(screen.queryByTestId('widget-expanded-sheet')).not.toBeInTheDocument();
  });

  it('排查加固：展开态停止番茄钟后收起仍紧贴右缘不漂移；展开态从抽屉切回悬浮球自动恢复 356px 宽度', async () => {
    mockSettings.set('widget_form', 'bubble');
    mockSettings.set('widget_x', '1656');
    mockSettings.set('widget_y', '800');
    winMock.outerPosition.mockResolvedValue({ x: 1656, y: 800 });

    renderWithProviders(<WidgetPage />);
    await screen.findByTestId('widget-watchface-bubble');

    // 先进入番茄运行态（256×80 动态胶囊停靠在右缘 x = 1920 - 256 - 8 = 1656）
    act(() => {
      triggerEvent('pomodoro-state', {
        mode: 'focus',
        minutes: 20,
        seconds: 0,
        isRunning: true,
        taskTitle: '深度开发',
        sessionStartTime: '2026-12-02T16:00:00Z',
        sessionsInCycle: 0,
        config: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, sessionsUntilLongBreak: 4 },
      });
    });
    const pill = await screen.findByTestId('widget-dynamic-pill');

    // 点击胶囊展开
    winMock.outerPosition.mockResolvedValue({ x: 1656, y: 800 });
    fireEvent.mouseDown(pill, { button: 0, clientX: 20, clientY: 20 });
    fireEvent.mouseUp(window, { clientX: 20, clientY: 20 });
    await screen.findByTestId('widget-expanded-sheet');

    // 在展开期间停止番茄钟 → 紧凑尺寸从 256×80 缩回 88×88
    act(() => {
      triggerEvent('pomodoro-state', {
        mode: 'focus',
        minutes: 25,
        seconds: 0,
        isRunning: false,
        taskTitle: '',
        sessionStartTime: null,
        sessionsInCycle: 0,
        config: { focusMinutes: 25, shortBreakMinutes: 5, longBreakMinutes: 15, sessionsUntilLongBreak: 4 },
      });
    });

    // 收起后圆球应贴齐原胶囊右缘（1656 + 256 - 88 = 1824），而非停在 1656 悬空漂移
    fireEvent.click(screen.getByTestId('widget-collapse-btn'));
    await screen.findByTestId('widget-watchface-bubble');
    expect(mockSetWidgetBounds).toHaveBeenLastCalledWith(1824, expect.any(Number), 88, 88);

    // 再次展开并切换到抽屉再切回悬浮球，窗口应自动恢复 356×492 完整投影画布宽度
    const bubbleAgain = screen.getByTestId('widget-watchface-bubble');
    fireEvent.mouseDown(bubbleAgain, { button: 0, clientX: 20, clientY: 20 });
    fireEvent.mouseUp(window, { clientX: 20, clientY: 20 });
    await screen.findByTestId('widget-expanded-sheet');

    act(() => {
      triggerEvent('widget-form-changed', 'drawer');
    });
    await waitFor(() => {
      expect(mockSetWidgetBounds).toHaveBeenCalledWith(expect.any(Number), expect.any(Number), 338, 492);
    });

    act(() => {
      triggerEvent('widget-form-changed', 'bubble');
    });
    await waitFor(() => {
      expect(mockSetWidgetBounds).toHaveBeenLastCalledWith(expect.any(Number), expect.any(Number), 356, 492);
    });
  });

  it('Glass 主题侧边抽屉悬停展开后鼠标静止在抽屉内绝不自动收缩，移出窗口后自动折回', async () => {
    mockSettings.set('theme', 'glass');
    mockSettings.set('widget_form', 'drawer');
    mockSettings.set('widget_drawer_side', 'right');
    mockSettings.set('widget_x', '1872');
    mockSettings.set('widget_y', '420');
    winMock.outerPosition.mockResolvedValue({ x: 1872, y: 420 });
    winMock.outerSize.mockResolvedValue({ width: 48, height: 136 });
    mockCursorPosition.mockResolvedValue({ x: 1905, y: 480 });

    renderWithProviders(<WidgetPage />);
    const ear = await screen.findByTestId('widget-drawer-ear');

    // 展开后模拟窗口外框已变为右贴边展开矩形 [1582..1920, 242..734]
    mockSetWidgetBounds.mockImplementation(async (x: number, y: number, w: number, h: number) => {
      winMock.outerPosition.mockResolvedValue({ x, y });
      winMock.outerSize.mockResolvedValue({ width: w, height: h });
    });

    // 悬停触发展开，且鼠标完全静止在原位 (1905, 480)
    fireEvent.mouseEnter(ear);
    const sheet = await screen.findByTestId('widget-expanded-sheet', {}, { timeout: 1500 });
    expect(sheet).toBeInTheDocument();

    // 即使透明/Glass 图层误发 mouseleave，且等待超过 750ms，只要 OS 光标仍在窗口内就绝不收缩
    fireEvent.mouseLeave(sheet.parentElement!);
    await new Promise((r) => setTimeout(r, 750));
    expect(screen.getByTestId('widget-expanded-sheet')).toBeInTheDocument();

    // 当真实 OS 光标移出抽屉窗口到 (1100, 480)（即便 WebView2 漏发 mouseleave），看门狗应自动折叠回拉手
    mockCursorPosition.mockResolvedValue({ x: 1100, y: 480 });
    const foldedEar = await screen.findByTestId('widget-drawer-ear', {}, { timeout: 1500 });
    expect(foldedEar).toBeInTheDocument();
  });

  it('悬浮窗补全子任务进度（展示 done/total 且徽章仅计顶层任务，逾期 Tab 通过详情补全）', async () => {
    const overdueRoot = buildTask({
      id: 'od-parent',
      title: '逾期待跟进主任务',
      due_date: '2020-01-01',
      children_count: 2,
    });
    const myDayRoot = buildTask({
      id: 'md-parent',
      title: '带子任务的今日任务',
      children_count: 2,
      my_day_date: '2026-12-03',
    });

    mockTasksList.mockImplementation(async (filters?: { is_completed?: boolean }) => {
      if (filters?.is_completed === false) {
        return [overdueRoot];
      }
      return [
        myDayRoot,
        buildTask({ id: 'md-c1', title: '完成子步骤', parent_task_id: 'md-parent', is_completed: true }),
        buildTask({ id: 'md-c2', title: '待办子步骤', parent_task_id: 'md-parent', is_completed: false }),
      ];
    });
    mockTasksGet.mockResolvedValue({
      task: overdueRoot,
      children: [
        buildTask({ id: 'od-c1', title: '逾期已完成步骤', parent_task_id: 'od-parent', is_completed: true }),
        buildTask({ id: 'od-c2', title: '逾期未完成步骤', parent_task_id: 'od-parent', is_completed: false }),
      ],
    });

    renderWithProviders(<WidgetPage />);
    const bubble = await screen.findByTestId('widget-watchface-bubble');
    await waitFor(() => {
      // 仅统计顶层任务，不被 2 条子任务拉高到 3
      expect(bubble).toHaveTextContent('1');
    });

    // 展开小窗，我的一天展示真实 1/2 进度而非降级文案 2子
    fireEvent.mouseDown(bubble, { button: 0, clientX: 20, clientY: 20 });
    fireEvent.mouseUp(window, { clientX: 20, clientY: 20 });
    await screen.findByTestId('widget-expanded-sheet');

    expect(await screen.findByText('带子任务的今日任务')).toBeInTheDocument();
    expect(screen.getByText('1/2')).toBeInTheDocument();
    expect(screen.queryByText('2子')).not.toBeInTheDocument();

    // 切到「逾期」Tab（含 is_completed: false），通过 tasks.get 补全子任务并展示 1/2
    fireEvent.click(screen.getByRole('button', { name: /逾期/ }));
    expect(await screen.findByText('逾期待跟进主任务')).toBeInTheDocument();
    await waitFor(() => {
      expect(mockTasksGet).toHaveBeenCalledWith('od-parent');
      expect(screen.getByText('1/2')).toBeInTheDocument();
    });
    expect(screen.queryByText('2子')).not.toBeInTheDocument();
  });
});
