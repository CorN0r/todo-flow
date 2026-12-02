import { motion } from 'motion/react';
import { Pause, Play } from 'lucide-react';
import {
  WIDGET_PILL_CARD,
  getBubbleFontSize,
  type WidgetVisualTokens,
} from '../../lib/bubble';
import {
  formatPomodoroTime,
  getPomodoroPhaseLabel,
  getPomodoroProgress,
  type WidgetPomodoroSnapshot,
} from './types';

interface WidgetBubbleProps {
  visual: WidgetVisualTokens;
  bubbleSize: number;
  count: number;
  overdueCount: number;
  isLoading: boolean;
  summaryText: string;
  pomodoro: WidgetPomodoroSnapshot | null;
  onExpand: () => void;
  onDragStart: () => void;
  onContextMenu: (x: number, y: number) => void;
  onPomodoroToggle: () => void;
}

/**
 * 紧凑态「精工悬浮球」与「番茄动态胶囊」：
 * - 无活跃番茄时呈现随主题/立体渐变圆球 + 立体投影 + 逾期微红点；
 * - 有活跃番茄时自然延展为横向动态胶囊（进度环 + 暂停/继续 + 倒计时 + 任务名 + 待办角标）。
 */
export function WidgetBubble({
  visual,
  bubbleSize,
  count,
  overdueCount,
  isLoading,
  summaryText,
  pomodoro,
  onExpand,
  onDragStart,
  onContextMenu,
  onPomodoroToggle,
}: WidgetBubbleProps) {
  const hasActivePomo = Boolean(pomodoro && pomodoro.sessionStartTime);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('[data-widget-inline-action]')) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let dragged = false;
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      window.removeEventListener('blur', cleanup);
    };
    const onMove = (ev: MouseEvent) => {
      if (!dragged && (Math.abs(ev.clientX - sx) > 3 || Math.abs(ev.clientY - sy) > 3)) {
        dragged = true;
        // 立刻卸除监听：Windows startDragging() 会吞掉 mouseup，防止监听泄漏
        cleanup();
        onDragStart();
      }
    };
    const onUp = () => {
      cleanup();
      if (!dragged) onExpand();
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    window.addEventListener('blur', cleanup);
  };

  if (hasActivePomo && pomodoro) {
    const progress = getPomodoroProgress(pomodoro);
    const radius = 11;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference * (1 - progress);
    const timeText = formatPomodoroTime(pomodoro.minutes, pomodoro.seconds);
    const subLabel = pomodoro.taskTitle || getPomodoroPhaseLabel(pomodoro.mode);

    return (
      <motion.div
        data-testid="widget-dynamic-pill"
        onMouseDown={handleMouseDown}
        onContextMenu={(e) => {
          e.preventDefault();
          onContextMenu(e.clientX, e.clientY);
        }}
        whileHover={{ scale: 1.03 }}
        transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
        title={`${timeText} · ${subLabel}（${summaryText}）`}
        className="rounded-full flex items-center gap-2.5 pl-2.5 pr-3 cursor-pointer pointer-events-auto select-none"
        style={{
          width: WIDGET_PILL_CARD.width,
          height: WIDGET_PILL_CARD.height,
          background: visual.background,
          border: visual.border,
          boxShadow: visual.boxShadow,
          backdropFilter: visual.backdropFilter,
          WebkitBackdropFilter: visual.backdropFilter,
          color: visual.textColor,
        }}
      >
        <button
          type="button"
          data-widget-inline-action="true"
          data-testid="pill-pomodoro-toggle"
          onClick={(e) => {
            e.stopPropagation();
            onPomodoroToggle();
          }}
          aria-label={pomodoro.isRunning ? '暂停番茄钟' : '继续番茄钟'}
          title={pomodoro.isRunning ? '暂停' : '继续'}
          className="relative w-7 h-7 rounded-full flex items-center justify-center shrink-0 hover:bg-white/10 transition-colors cursor-pointer"
        >
          <svg width="26" height="26" viewBox="0 0 26 26" className="absolute inset-0 m-auto -rotate-90">
            <circle cx="13" cy="13" r={radius} fill="none" stroke={visual.ringTrack} strokeWidth="2" />
            <circle
              cx="13"
              cy="13"
              r={radius}
              fill="none"
              stroke={visual.ringStroke}
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              style={{ transition: 'stroke-dashoffset 0.9s linear' }}
            />
          </svg>
          <span className="relative z-10 flex items-center justify-center">
            {pomodoro.isRunning ? <Pause size={10} fill="currentColor" /> : <Play size={10} fill="currentColor" className="ml-0.5" />}
          </span>
        </button>

        <div className="flex-1 min-w-0 leading-tight">
          <div className="flex items-center gap-1.5">
            <span className="text-[12.5px] font-semibold tabular-nums tracking-[-0.02em]">
              {timeText}
            </span>
            {!pomodoro.isRunning && (
              <span
                className="text-[9.5px] px-1 py-0.5 rounded font-medium leading-none"
                style={{ background: 'rgba(128,128,128,0.22)', color: visual.subtextColor }}
              >
                暂停
              </span>
            )}
          </div>
          <div className="text-[10.5px] truncate mt-0.5" style={{ color: visual.subtextColor }}>
            {subLabel}
          </div>
        </div>

        <span
          className="px-1.5 py-0.5 rounded-full text-[10.5px] font-semibold tabular-nums shrink-0 leading-none"
          style={{ background: 'rgba(128,128,128,0.22)', color: visual.textColor }}
        >
          {isLoading ? '…' : count}
        </span>
      </motion.div>
    );
  }

  const labelText = isLoading ? '…' : String(count);

  return (
    <motion.div
      data-testid="widget-watchface-bubble"
      onMouseDown={handleMouseDown}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu(e.clientX, e.clientY);
      }}
      whileHover={{ scale: 1.08 }}
      whileTap={{ scale: 0.96 }}
      transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
      title={summaryText}
      className="relative rounded-full flex items-center justify-center cursor-pointer pointer-events-auto select-none"
      style={{
        width: bubbleSize,
        height: bubbleSize,
        background: visual.background,
        border: visual.border,
        boxShadow: visual.boxShadow,
        backdropFilter: visual.backdropFilter,
        WebkitBackdropFilter: visual.backdropFilter,
      }}
    >
      <span
        className="font-bold leading-none tabular-nums select-none"
        style={{
          color: visual.textColor,
          fontSize: getBubbleFontSize(bubbleSize, labelText.length),
        }}
      >
        {labelText}
      </span>

      {overdueCount > 0 && (
        <span
          data-testid="bubble-overdue-dot"
          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full pointer-events-none"
          style={{
            backgroundColor: 'var(--signal-danger)',
            boxShadow: `0 0 0 2px ${visual.dotRing}`,
          }}
        />
      )}
    </motion.div>
  );
}
