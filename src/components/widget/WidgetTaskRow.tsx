import { Check, ExternalLink, StickyNote, Timer } from 'lucide-react';
import type { Task } from '../../domain/models/task';
import { cn } from '../../lib/cn';
import { PRIORITY_CSS_VAR } from '../../lib/priority';
import { getSubtaskProgress } from '../../lib/subtask';
import { formatWidgetDueLabel } from '../../lib/widgetTasks';

interface WidgetTaskRowProps {
  task: Task;
  today: string;
  isPending: boolean;
  isKeyboardActive: boolean;
  onToggleComplete: (task: Task) => void;
  onStartPomodoro: (task: Task) => void;
  onPinNote: (task: Task) => void;
  onOpenInMain: (task: Task) => void;
  onHoverFocus?: () => void;
}

/**
 * 悬浮窗精工任务行：
 * - 优先级色环勾选框（P1–P4 对应语义色，逾期叠微红晕）；
 * - 右侧紧凑展示截止时间 / 逾期天数 / 子任务数；
 * - Hover 或键盘聚焦时平稳浮现「开始专注 / 固定为便签 / 主窗打开」三枚快捷操作。
 */
export function WidgetTaskRow({
  task,
  today,
  isPending,
  isKeyboardActive,
  onToggleComplete,
  onStartPomodoro,
  onPinNote,
  onOpenInMain,
  onHoverFocus,
}: WidgetTaskRowProps) {
  const dueMeta = formatWidgetDueLabel(task.due_date, today);
  const overdue = Boolean(dueMeta?.overdue && !task.is_completed);
  const prioHex = !task.is_completed && task.priority > 0 ? PRIORITY_CSS_VAR[task.priority] : null;
  const subtaskProgress = getSubtaskProgress(task.children, task.children_count);
  const childrenCount = subtaskProgress.rawTotal;
  const subtaskBadgeText = task.children && task.children.length > 0 ? subtaskProgress.label : `${childrenCount}子`;

  return (
    <div
      data-testid={`widget-task-row-${task.id}`}
      data-active={isKeyboardActive ? 'true' : 'false'}
      data-widget-no-drag="true"
      onMouseEnter={onHoverFocus}
      onClick={() => onOpenInMain(task)}
      className={cn(
        'relative flex items-center gap-2.5 px-2 py-2 rounded-lg text-[12px] group transition-colors cursor-pointer',
        isKeyboardActive ? 'bg-[var(--surface-hover)]' : 'hover:bg-[var(--surface-hover)]',
        isPending && 'opacity-45',
      )}
    >
      {/* 优先级色环勾选框 */}
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onToggleComplete(task);
        }}
        aria-label={task.is_completed ? `取消完成「${task.title}」` : `完成「${task.title}」`}
        className={cn(
          'w-[15px] h-[15px] rounded-full border-[1.6px] flex items-center justify-center flex-shrink-0 transition-colors pressable cursor-pointer',
          task.is_completed
            ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
            : 'hover:opacity-90',
        )}
        style={
          task.is_completed
            ? undefined
            : {
                borderColor: prioHex ?? (overdue ? 'var(--signal-danger)' : 'var(--line-strong)'),
                backgroundColor: overdue ? 'var(--overdue-check-bg)' : 'transparent',
              }
        }
      >
        {task.is_completed && <Check size={9} style={{ strokeWidth: 2.8 }} />}
      </button>

      {/* 任务标题 */}
      <span
        className={cn(
          'truncate flex-1 leading-snug',
          task.is_completed ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]',
        )}
        title={task.title}
      >
        {task.title}
      </span>

      {/* 静态元数据（子任务数 + 紧凑日期/逾期）— hover 时渐隐让位于操作组 */}
      <div
        className={cn(
          'flex items-center gap-1.5 shrink-0 text-[10.5px] tabular-nums transition-opacity duration-150',
          'group-hover:opacity-0 group-focus-within:opacity-0',
          isKeyboardActive && 'opacity-0',
        )}
      >
        {childrenCount > 0 && (
          <span
            className={cn(
              'px-1.5 py-0.5 rounded leading-none',
              subtaskProgress.allDone
                ? 'bg-[var(--signal-success-soft)] text-[var(--signal-success)]'
                : 'bg-[var(--surface-recessed)] text-[var(--ink-tertiary)]',
            )}
            title={
              task.children && task.children.length > 0
                ? `子任务进度 ${subtaskProgress.label}`
                : `${childrenCount} 个子任务`
            }
          >
            {subtaskBadgeText}
          </span>
        )}
        {dueMeta && !task.is_completed && (
          <span
            className="leading-none"
            style={{ color: overdue ? 'var(--signal-danger)' : 'var(--ink-tertiary)' }}
          >
            {dueMeta.text}
          </span>
        )}
      </div>

      {/* Hover / 键盘焦点快捷操作组 */}
      <div
        className={cn(
          'absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5 rounded-md px-1 py-0.5 transition-opacity duration-150',
          isKeyboardActive
            ? 'opacity-100 pointer-events-auto'
            : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto group-focus-within:opacity-100 group-focus-within:pointer-events-auto',
        )}
        style={{
          background: 'var(--surface-overlay-solid)',
          border: '1px solid var(--line-hairline)',
          boxShadow: 'var(--card-shadow)',
        }}
      >
        {!task.is_completed && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onStartPomodoro(task);
            }}
            aria-label={`开始专注「${task.title}」`}
            title="开始番茄专注"
            className="w-6 h-6 rounded flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <Timer size={12} />
          </button>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onPinNote(task);
          }}
          aria-label={`固定为便签「${task.title}」`}
          title="固定为桌面便签"
          className="w-6 h-6 rounded flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        >
          <StickyNote size={12} />
        </button>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenInMain(task);
          }}
          aria-label={`在主窗口打开「${task.title}」`}
          title="在主窗口查看详情"
          className="w-6 h-6 rounded flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        >
          <ExternalLink size={11.5} />
        </button>
      </div>
    </div>
  );
}
