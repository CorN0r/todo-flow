import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, ChevronUp, Pause, Play, Sparkles } from 'lucide-react';
import type { Task } from '../../domain/models/task';
import { WIDGET_TICKER_CARD, type WidgetVisualTokens } from '../../lib/bubble';
import { PRIORITY_CSS_VAR } from '../../lib/priority';
import { formatWidgetDueLabel } from '../../lib/widgetTasks';
import {
  formatPomodoroTime,
  getPomodoroPhaseLabel,
  getPomodoroProgress,
  type WidgetPomodoroSnapshot,
} from './types';

interface WidgetFocusTickerProps {
  visual: WidgetVisualTokens;
  isGlass: boolean;
  expandDirection?: 'up' | 'down';
  focusTask: Task | null;
  today: string;
  pendingCount: number;
  overdueCount: number;
  isLoading: boolean;
  pomodoro: WidgetPomodoroSnapshot | null;
  onCheckTask: (task: Task) => void;
  onExpand: () => void;
  onDragStart: () => void;
  onContextMenu: (x: number, y: number) => void;
  onPomodoroToggle: () => void;
}

/**
 * 「当前聚焦浮动条（Focus Ticker）」：
 * - 单行浮条永远只推当下最重要的一件事，无需展开面板即可 1 键勾选并翻页下一项；
 * - 自由拖至屏幕上沿即变身顶部灵动条，拖至底部即底部聚焦条；
 * - 番茄专注运行时无缝内联进度环、倒计时与暂停/继续控制。
 */
export function WidgetFocusTicker({
  visual,
  isGlass,
  expandDirection = 'up',
  focusTask,
  today,
  pendingCount,
  overdueCount,
  isLoading,
  pomodoro,
  onCheckTask,
  onExpand,
  onDragStart,
  onContextMenu,
  onPomodoroToggle,
}: WidgetFocusTickerProps) {
  const hasActivePomo = Boolean(pomodoro && pomodoro.sessionStartTime);
  const dueMeta = focusTask ? formatWidgetDueLabel(focusTask.due_date, today) : null;
  const prioColor = focusTask && focusTask.priority > 0 ? PRIORITY_CSS_VAR[focusTask.priority] : null;

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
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

  return (
    <div
      data-testid="widget-focus-ticker"
      onMouseDown={handleMouseDown}
      onContextMenu={(e) => {
        e.preventDefault();
        onContextMenu(e.clientX, e.clientY);
      }}
      className={`rounded-full flex items-center gap-2.5 pl-3 pr-2 cursor-grab active:cursor-grabbing pointer-events-auto select-none border ${
        isGlass ? 'widget-glass-sheet' : ''
      }`}
      style={{
        width: WIDGET_TICKER_CARD.width,
        height: WIDGET_TICKER_CARD.height,
        background: isGlass ? undefined : 'var(--surface-window)',
        borderColor: 'var(--line-subtle)',
        boxShadow: 'var(--widget-sheet-shadow), var(--edge-highlight)',
        color: 'var(--ink-primary)',
      }}
    >
      {hasActivePomo && pomodoro ? (
        <>
          {/* 番茄融合态：进度环 + 暂停/继续 + 倒计时 + 任务标题 */}
          {(() => {
            const progress = getPomodoroProgress(pomodoro);
            const r = 10;
            const c = 2 * Math.PI * r;
            const offset = c * (1 - progress);
            return (
              <button
                type="button"
                data-testid="ticker-pomodoro-toggle"
                onClick={(e) => {
                  e.stopPropagation();
                  onPomodoroToggle();
                }}
                aria-label={pomodoro.isRunning ? '暂停番茄钟' : '继续番茄钟'}
                title={pomodoro.isRunning ? '暂停' : '继续'}
                className="relative w-6 h-6 rounded-full flex items-center justify-center shrink-0 hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              >
                <svg width="24" height="24" viewBox="0 0 24 24" className="absolute inset-0 m-auto -rotate-90">
                  <circle cx="12" cy="12" r={r} fill="none" stroke="var(--line-hairline)" strokeWidth="2" />
                  <circle
                    cx="12"
                    cy="12"
                    r={r}
                    fill="none"
                    stroke={visual.accentColor}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeDasharray={c}
                    strokeDashoffset={offset}
                    style={{ transition: 'stroke-dashoffset 0.9s linear' }}
                  />
                </svg>
                <span className="relative z-10 text-[var(--ink-primary)]">
                  {pomodoro.isRunning ? <Pause size={9} fill="currentColor" /> : <Play size={9} fill="currentColor" className="ml-0.5" />}
                </span>
              </button>
            );
          })()}

          <span className="text-[12.5px] font-semibold tabular-nums tracking-[-0.02em] text-[var(--ink-primary)] shrink-0">
            {formatPomodoroTime(pomodoro.minutes, pomodoro.seconds)}
          </span>
          <span className="text-[12px] text-[var(--ink-secondary)] truncate flex-1">
            {pomodoro.taskTitle || getPomodoroPhaseLabel(pomodoro.mode)}
          </span>
        </>
      ) : focusTask ? (
        <>
          {/* 单任务直勾翻页态 */}
          <button
            type="button"
            data-testid="ticker-check-btn"
            onClick={(e) => {
              e.stopPropagation();
              onCheckTask(focusTask);
            }}
            aria-label={`完成任务「${focusTask.title}」`}
            title="勾选完成并切至下一项"
            className="w-[16px] h-[16px] rounded-full border-[1.75px] flex items-center justify-center shrink-0 transition-all hover:scale-110 active:scale-90 cursor-pointer group/chk"
            style={{
              borderColor: prioColor ?? (dueMeta?.overdue ? 'var(--signal-danger)' : 'var(--line-strong)'),
              backgroundColor: dueMeta?.overdue ? 'var(--overdue-check-bg)' : 'transparent',
            }}
          >
            <Check
              size={9}
              className="opacity-0 group-hover/chk:opacity-60 transition-opacity text-[var(--ink-primary)]"
              style={{ strokeWidth: 2.8 }}
            />
          </button>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={focusTask.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
              className="flex-1 min-w-0 flex items-center gap-1.5"
            >
              <span className="text-[12.5px] font-medium text-[var(--ink-primary)] truncate">
                {focusTask.title}
              </span>
              {dueMeta && (
                <span
                  className="text-[10.5px] px-1.5 py-0.5 rounded-full shrink-0 tabular-nums leading-none"
                  style={{
                    backgroundColor: dueMeta.overdue ? 'var(--signal-danger-soft)' : 'var(--surface-recessed)',
                    color: dueMeta.overdue ? 'var(--signal-danger)' : 'var(--ink-tertiary)',
                  }}
                >
                  {dueMeta.text}
                </span>
              )}
            </motion.div>
          </AnimatePresence>
        </>
      ) : (
        <div className="flex-1 min-w-0 flex items-center gap-1.5 text-[12px] text-[var(--ink-secondary)]">
          <Sparkles size={13} className="text-[var(--accent-ink)] shrink-0" />
          <span className="truncate">{isLoading ? '正在加载待办…' : '当前待办已全部清空'}</span>
        </div>
      )}

      {/* 右侧展开队列按钮 */}
      <button
        type="button"
        data-testid="ticker-expand-btn"
        onClick={(e) => {
          e.stopPropagation();
          onExpand();
        }}
        title="展开完整待办面板"
        className="flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium tabular-nums shrink-0 transition-colors cursor-pointer bg-[var(--surface-recessed)] hover:bg-[var(--surface-active)] text-[var(--ink-primary)]"
      >
        {overdueCount > 0 && (
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--signal-danger)]" />
        )}
        <span>{pendingCount}</span>
        {expandDirection === 'down' ? (
          <ChevronDown size={11} className="text-[var(--ink-tertiary)]" />
        ) : (
          <ChevronUp size={11} className="text-[var(--ink-tertiary)]" />
        )}
      </button>
    </div>
  );
}
