export interface WidgetPomodoroSnapshot {
  mode: string;
  minutes: number;
  seconds: number;
  isRunning: boolean;
  taskTitle: string;
  sessionStartTime: string | null;
  sessionsInCycle: number;
  config: {
    focusMinutes: number;
    shortBreakMinutes?: number;
    longBreakMinutes?: number;
    sessionsUntilLongBreak: number;
  };
}

export function getPomodoroTotalSeconds(pomo: WidgetPomodoroSnapshot): number {
  if (pomo.mode === 'focus') return Math.max(1, pomo.config.focusMinutes) * 60;
  if (pomo.mode === 'longBreak') return Math.max(1, pomo.config.longBreakMinutes ?? 15) * 60;
  return Math.max(1, pomo.config.shortBreakMinutes ?? 5) * 60;
}

export function getPomodoroProgress(pomo: WidgetPomodoroSnapshot): number {
  const total = getPomodoroTotalSeconds(pomo);
  const remaining = Math.max(0, pomo.minutes * 60 + pomo.seconds);
  const elapsed = Math.max(0, total - remaining);
  return Math.min(1, Math.max(0, elapsed / total));
}

export function formatPomodoroTime(minutes: number, seconds: number): string {
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function getPomodoroPhaseLabel(mode: string): string {
  if (mode === 'shortBreak') return '短休息';
  if (mode === 'longBreak') return '长休息';
  return '专注中';
}
