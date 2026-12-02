import { Maximize2, Pause, Play, RotateCcw, SkipForward, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import {
  formatPomodoroTime,
  getPomodoroPhaseLabel,
  getPomodoroProgress,
  type WidgetPomodoroSnapshot,
} from './types';

interface WidgetPomodoroBarProps {
  pomodoro: WidgetPomodoroSnapshot;
  onAction: (action: 'pause' | 'resume' | 'reset' | 'skip' | 'stop') => void;
  onFullscreen: () => void;
}

/**
 * 展开态顶部的可交互番茄专注控制条：
 * - 实时倒计时 + 任务标题 + 轮次；
 * - 暂停/继续、重置、跳过、全屏沉浸、停止 5 个紧凑按钮；
 * - 底部 2px 进度细轨。
 */
export function WidgetPomodoroBar({
  pomodoro,
  onAction,
  onFullscreen,
}: WidgetPomodoroBarProps) {
  const progress = getPomodoroProgress(pomodoro);
  const timeText = formatPomodoroTime(pomodoro.minutes, pomodoro.seconds);
  const label = pomodoro.taskTitle || getPomodoroPhaseLabel(pomodoro.mode);
  const cycleText = `${Math.min(pomodoro.sessionsInCycle + 1, pomodoro.config.sessionsUntilLongBreak)}/${pomodoro.config.sessionsUntilLongBreak}`;

  const dotClass =
    pomodoro.mode === 'focus'
      ? pomodoro.isRunning
        ? 'bg-[var(--accent-ink)]'
        : 'bg-[var(--signal-warning)]'
      : 'bg-[var(--signal-success)]';

  const iconBtn =
    'w-5 h-5 rounded flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer';

  return (
    <div
      data-testid="widget-pomodoro-bar"
      className="mx-3 mb-2 rounded-xl overflow-hidden bg-[var(--surface-recessed)] border border-[var(--line-hairline)] flex-shrink-0"
    >
      <div className="px-2.5 py-2 flex items-center gap-2 text-[11px] font-medium">
        <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', dotClass)} />
        <span className="tabular-nums font-semibold text-[var(--ink-primary)] shrink-0">
          {timeText}
        </span>
        <span className="text-[var(--ink-secondary)] truncate flex-1" title={label}>
          {label}
        </span>
        <span className="text-[10px] text-[var(--ink-muted)] tabular-nums shrink-0">
          {cycleText}
        </span>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => onAction(pomodoro.isRunning ? 'pause' : 'resume')}
            aria-label={pomodoro.isRunning ? '暂停专注' : '继续专注'}
            title={pomodoro.isRunning ? '暂停' : '继续'}
            className="w-5 h-5 rounded flex items-center justify-center bg-[var(--surface-active)] text-[var(--ink-primary)] hover:opacity-90 transition-opacity cursor-pointer"
          >
            {pomodoro.isRunning ? <Pause size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" className="ml-0.5" />}
          </button>
          <button
            type="button"
            onClick={() => onAction('reset')}
            aria-label="重置本轮"
            title="重置本轮"
            className={iconBtn}
          >
            <RotateCcw size={10} />
          </button>
          <button
            type="button"
            onClick={() => onAction('skip')}
            aria-label="跳过当前阶段"
            title="跳过"
            className={iconBtn}
          >
            <SkipForward size={10} />
          </button>
          <button
            type="button"
            onClick={onFullscreen}
            aria-label="进入全屏沉浸模式"
            title="全屏沉浸模式"
            className={iconBtn}
          >
            <Maximize2 size={10} />
          </button>
          <button
            type="button"
            onClick={() => onAction('stop')}
            aria-label="停止番茄钟"
            title="停止"
            className="w-5 h-5 rounded flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors cursor-pointer"
          >
            <X size={10} />
          </button>
        </div>
      </div>

      {/* 底部 2px 进度细轨 */}
      <div className="h-[2px] w-full bg-[var(--line-hairline)]">
        <div
          className="h-full transition-[width] duration-700 linear"
          style={{
            width: `${Math.round(progress * 100)}%`,
            backgroundColor:
              pomodoro.mode === 'focus' ? 'var(--accent-ink)' : 'var(--signal-success)',
          }}
        />
      </div>
    </div>
  );
}
