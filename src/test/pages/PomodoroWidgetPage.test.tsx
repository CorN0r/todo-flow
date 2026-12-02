import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { emit, listen } from '@tauri-apps/api/event';
import { PomodoroWidgetPage } from '../../pages/PomodoroWidgetPage';
import { renderWithProviders } from '../test-utils';

const { eventHandlers, movedHandlers, mockSetSetting, mockExitFullscreen, winMock } = vi.hoisted(() => {
  const eventHandlers = new Map<string, ((ev: { payload: unknown }) => void)[]>();
  const movedHandlers: ((ev: { payload: { x: number; y: number } }) => void)[] = [];
  const winMock = {
    setFullscreen: vi.fn().mockResolvedValue(undefined),
    hide: vi.fn().mockResolvedValue(undefined),
    startDragging: vi.fn().mockResolvedValue(undefined),
    outerPosition: vi.fn().mockResolvedValue({ x: 1500, y: 500 }),
    outerSize: vi.fn().mockResolvedValue({ width: 208, height: 212 }),
    setPosition: vi.fn().mockResolvedValue(undefined),
    onMoved: vi.fn((cb: (ev: { payload: { x: number; y: number } }) => void) => {
      movedHandlers.push(cb);
      return Promise.resolve(() => {});
    }),
  };
  return {
    eventHandlers,
    movedHandlers,
    mockSetSetting: vi.fn().mockResolvedValue(undefined),
    mockExitFullscreen: vi.fn().mockResolvedValue(undefined),
    winMock,
  };
});

vi.mock('@tauri-apps/api/window', () => {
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
    PhysicalPosition,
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
    settings: {
      get: vi.fn((key: string) => Promise.resolve(key === 'theme' ? 'lumina' : null)),
      set: mockSetSetting,
    },
    platform: {
      exitPomodoroFullscreen: mockExitFullscreen,
    },
  }),
}));

function triggerEvent(name: string, payload?: unknown) {
  const list = eventHandlers.get(name) ?? [];
  for (const fn of list) fn({ payload });
}

describe('PomodoroWidgetPage 悬停修复与六套主题同步', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    eventHandlers.clear();
    movedHandlers.length = 0;
    document.documentElement.classList.remove('dark', 'lumina', 'warm', 'glass');

    vi.mocked(listen).mockImplementation((name: string, cb: unknown) => {
      const list = eventHandlers.get(name) ?? [];
      list.push(cb as (ev: { payload: unknown }) => void);
      eventHandlers.set(name, list);
      return Promise.resolve(() => {});
    });
  });

  it('小窗态无需先切全屏即可 hover 唤出暂停/重置/跳过控制浮层，并同步主题与全屏接力', async () => {
    renderWithProviders(<PomodoroWidgetPage />);

    // 挂载时会主动向主窗请求当前状态快照
    expect(emit).toHaveBeenCalledWith('pomodoro-request-state');

    act(() => {
      triggerEvent('pomodoro-state', {
        mode: 'shortBreak',
        minutes: 8,
        seconds: 0,
        isRunning: true,
        taskTitle: '代码评审',
        sessionStartTime: '2026-12-02T16:00:00Z',
        sessionsInCycle: 1,
        config: {
          focusMinutes: 25,
          shortBreakMinutes: 10,
          longBreakMinutes: 20,
          sessionsUntilLongBreak: 4,
        },
      });
    });

    const card = await screen.findByTestId('pomodoro-standalone-card');
    expect(card).toHaveTextContent('08:00');
    expect(card).toHaveTextContent('短休息');

    // 验证修复后的小窗悬停控制：直接 mouseMove 即显示控制浮层
    const overlay = screen.getByTestId('pomodoro-controls-overlay');
    expect(overlay).toHaveAttribute('data-visible', 'false');
    fireEvent.mouseMove(card);
    expect(overlay).toHaveAttribute('data-visible', 'true');

    fireEvent.click(screen.getByLabelText('暂停'));
    expect(emit).toHaveBeenCalledWith('pomodoro-control', { action: 'pause' });

    // 跨窗主题热切换
    act(() => {
      triggerEvent('theme-changed', { theme: 'warm' });
    });
    expect(document.documentElement.classList.contains('warm')).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    // 单击卡片（无移动）不应误触发原生拖动
    fireEvent.mouseDown(card, { button: 0, clientX: 20, clientY: 20 });
    fireEvent.mouseUp(window, { clientX: 20, clientY: 20 });
    expect(winMock.startDragging).not.toHaveBeenCalled();

    // 收到悬浮窗全屏接力事件后进入全屏，期间系统移位到 (0,0) 不得覆写 pomodoro_x/y
    act(() => {
      triggerEvent('pomodoro-enter-fullscreen');
    });
    expect(winMock.setFullscreen).toHaveBeenCalledWith(true);
    act(() => {
      for (const cb of movedHandlers) cb({ payload: { x: 0, y: 0 } });
    });
    await new Promise((r) => setTimeout(r, 420));
    expect(mockSetSetting).not.toHaveBeenCalledWith('pomodoro_x', '0');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(mockExitFullscreen).toHaveBeenCalled();
  });
});
