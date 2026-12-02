import { useCallback, useEffect } from 'react';
import { emit, listen } from '@tauri-apps/api/event';
import { toast } from 'sonner';
import { getRepositories } from '../domain/repositories/current';
import { usePomodoroStore } from '../stores/pomodoroStore';

function playBeep() {
  try {
    const ctx = new AudioContext();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(800, ctx.currentTime);
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + 0.3);
  } catch {
    /* ignore */
  }
}

interface PomodoroControlPayload {
  action: string;
  taskId?: string | null;
  taskTitle?: string;
}

/** Handles cross-window pomodoro sync: state emit, control receive, window handoff, notifications */
export function usePomodoroSync() {
  const mode = usePomodoroStore((s) => s.mode);
  const minutes = usePomodoroStore((s) => s.minutes);
  const seconds = usePomodoroStore((s) => s.seconds);
  const isRunning = usePomodoroStore((s) => s.isRunning);
  const taskTitle = usePomodoroStore((s) => s.taskTitle);
  const sessionStartTime = usePomodoroStore((s) => s.sessionStartTime);
  const sessionsInCycle = usePomodoroStore((s) => s.sessionsInCycle);
  const config = usePomodoroStore((s) => s.config);
  const lastCompleted = usePomodoroStore((s) => s.lastCompleted);

  const broadcastState = useCallback(() => {
    const s = usePomodoroStore.getState();
    emit('pomodoro-state', {
      mode: s.mode,
      minutes: s.minutes,
      seconds: s.seconds,
      isRunning: s.isRunning,
      taskTitle: s.taskTitle,
      sessionStartTime: s.sessionStartTime,
      sessionsInCycle: s.sessionsInCycle,
      config: {
        focusMinutes: s.config.focusMinutes,
        shortBreakMinutes: s.config.shortBreakMinutes,
        longBreakMinutes: s.config.longBreakMinutes,
        sessionsUntilLongBreak: s.config.sessionsUntilLongBreak,
      },
    }).catch(() => {});
  }, []);

  // Show/hide standalone window (Rust 自动跳过当主悬浮窗可见时的弹出，实现无重复交接)
  useEffect(() => {
    if (sessionStartTime) getRepositories().platform.showPomodoroWindow().catch(() => {});
    else getRepositories().platform.hidePomodoroWindow().catch(() => {});
  }, [sessionStartTime]);

  // Emit state to widget & standalone pomodoro windows
  useEffect(() => {
    emit('pomodoro-state', {
      mode,
      minutes,
      seconds,
      isRunning,
      taskTitle,
      sessionStartTime,
      sessionsInCycle,
      config: {
        focusMinutes: config.focusMinutes,
        shortBreakMinutes: config.shortBreakMinutes,
        longBreakMinutes: config.longBreakMinutes,
        sessionsUntilLongBreak: config.sessionsUntilLongBreak,
      },
    }).catch(() => {});
  }, [mode, minutes, seconds, isRunning, taskTitle, sessionStartTime, sessionsInCycle, config]);

  // Receive control events, state sync requests, and widget visibility handoffs
  useEffect(() => {
    let cancelled = false;
    const unlisteners: (() => void)[] = [];
    const reg = async <T,>(event: string, cb: (payload: T) => void) => {
      try {
        const u = await listen<T>(event, (ev) => {
          if (!cancelled) cb(ev.payload);
        });
        if (cancelled) u();
        else unlisteners.push(u);
      } catch {
        /* ignore */
      }
    };

    void reg<PomodoroControlPayload>('pomodoro-control', (payload) => {
      const store = usePomodoroStore.getState();
      switch (payload.action) {
        case 'start':
          store.startTimer(payload.taskId ?? null, payload.taskTitle ?? '');
          break;
        case 'pause':
          store.pauseTimer();
          break;
        case 'resume':
          store.resumeTimer();
          break;
        case 'skip':
          store.skipTimer();
          break;
        case 'reset':
          store.resetTimer();
          break;
        case 'stop':
          store.stopTimer();
          break;
      }
    });

    void reg('pomodoro-request-state', () => {
      broadcastState();
    });

    // 悬浮窗隐藏时，若存在进行中的番茄会话，自动由独立番茄小窗接力展示
    void reg<boolean>('widget-visibility-changed', (visible) => {
      const s = usePomodoroStore.getState();
      if (!visible && s.sessionStartTime) {
        getRepositories().platform.showPomodoroWindow().catch(() => {});
        broadcastState();
      } else if (visible && s.sessionStartTime) {
        broadcastState();
      }
    });

    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, [broadcastState]);

  // Completion notification — triggered by lastCompleted signal from store
  useEffect(() => {
    if (!lastCompleted) return;
    playBeep();
    const { platform } = getRepositories();
    if (lastCompleted === 'focus') {
      toast.success('专注完成！休息一下吧 ☕', { duration: 5000 });
      platform
        .sendNotification({ title: 'TodoFlow', body: '专注完成！休息一下吧 ☕' })
        .catch(() => {});
    } else if (lastCompleted === 'shortBreak' || lastCompleted === 'longBreak') {
      toast('休息结束，开始新的专注', { duration: 4000 });
      platform
        .sendNotification({ title: 'TodoFlow', body: '休息结束，开始新的专注' })
        .catch(() => {});
    }
    usePomodoroStore.setState({ lastCompleted: null });
  }, [lastCompleted]);
}
