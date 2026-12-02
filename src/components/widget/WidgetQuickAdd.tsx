import { useMemo, useState, type RefObject } from 'react';
import { CornerDownLeft, Flag, Plus } from 'lucide-react';
import type { CreateTaskInput } from '../../domain/models/task';
import type { TagWithCount } from '../../domain/models/tag';
import { cn } from '../../lib/cn';
import { matchTagName, parseTaskTitle } from '../../lib/nlp';
import { PRIORITY_HEX, priorityLabels } from '../../lib/priority';
import type { WidgetTabKey } from '../../lib/widgetTasks';

interface WidgetQuickAddProps {
  inputRef: RefObject<HTMLInputElement | null>;
  activeTab: WidgetTabKey;
  today: string;
  tags: TagWithCount[];
  feedbackText: string | null;
  onSubmitTask: (input: CreateTaskInput, meta: { redirectedFromOverdue: boolean }) => void;
}

function recurrenceShortLabel(raw: string): string {
  if (raw.includes('daily')) return '每天';
  if (raw.includes('weekly')) return '每周';
  if (raw.includes('monthly')) return '每月';
  return '每年';
}

/**
 * 悬浮窗底部 NLP 极速快录栏：
 * - 复用 parseTaskTitle 识别自然语言日期、优先级（!–!!!!）、重复、#标签；
 * - 输入时上方轻浮一行解析预览芯片；
 * - 在「逾期」Tab 创建无过期日期任务时，写入 due_date=today 并通知父级切到「今天」且给反馈，避免任务“消失”。
 */
export function WidgetQuickAdd({
  inputRef,
  activeTab,
  today,
  tags,
  feedbackText,
  onSubmitTask,
}: WidgetQuickAddProps) {
  const [value, setValue] = useState('');

  const parsed = useMemo(() => (value.trim() ? parseTaskTitle(value) : null), [value]);
  const matchedTagId = useMemo(
    () => (parsed?.tagName ? matchTagName(parsed.tagName, tags) : undefined),
    [parsed?.tagName, tags],
  );

  const hasHint = Boolean(
    parsed && (parsed.dueDate || parsed.priority != null || parsed.recurrence || parsed.tagName),
  );

  const handleSubmit = () => {
    const raw = value.trim();
    if (!raw || !parsed) return;

    const finalTitle = parsed.title.trim() || raw;
    const redirectedFromOverdue = activeTab === 'overdue' && !parsed.dueDate;
    const dueDate =
      parsed.dueDate ?? (activeTab === 'today' || activeTab === 'overdue' ? today : undefined);
    const myDayDate = activeTab === 'myday' ? today : undefined;

    onSubmitTask(
      {
        title: finalTitle,
        due_date: dueDate,
        my_day_date: myDayDate,
        priority: parsed.priority ?? undefined,
        recurrence: parsed.recurrence ?? undefined,
        reminder: parsed.reminder ?? undefined,
        tag_ids: matchedTagId ? [matchedTagId] : undefined,
      },
      { redirectedFromOverdue },
    );
    setValue('');
    inputRef.current?.focus();
  };

  return (
    <div className="px-3 pb-3 pt-1.5 border-t border-[var(--line-hairline)] flex-shrink-0 space-y-1.5">
      {hasHint && parsed ? (
        <div
          data-testid="widget-nlp-preview"
          className="flex flex-wrap items-center gap-1 px-0.5 text-[10.5px]"
        >
          {parsed.dueDate && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)] font-medium tabular-nums">
              {parsed.dueDate}
            </span>
          )}
          {parsed.priority != null && parsed.priority > 0 && (
            <span
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] font-medium"
              style={{ color: PRIORITY_HEX[parsed.priority] }}
            >
              <Flag size={9.5} />
              {priorityLabels[parsed.priority]}
            </span>
          )}
          {parsed.recurrence && (
            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)] font-medium">
              {recurrenceShortLabel(parsed.recurrence)}
            </span>
          )}
          {parsed.tagName && (
            <span
              className={cn(
                'inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] font-medium',
                matchedTagId ? 'text-[var(--accent-ink)]' : 'text-[var(--signal-danger)]',
              )}
            >
              #{parsed.tagName}
              {!matchedTagId ? ' ?' : ''}
            </span>
          )}
        </div>
      ) : feedbackText ? (
        <div
          data-testid="widget-quickadd-feedback"
          className="text-[10.5px] text-[var(--accent-ink)] px-1 truncate"
        >
          {feedbackText}
        </div>
      ) : null}

      <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--line-subtle)] bg-[var(--surface-elevated)] focus-within:border-[var(--line-strong)] transition-colors">
        <Plus size={12.5} className="text-[var(--ink-muted)] flex-shrink-0" />
        <input
          ref={inputRef}
          data-testid="widget-quickadd-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            // 中文/日文输入法组词态按 Enter/Esc 不得误提交或失焦
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSubmit();
            } else if (e.key === 'Escape') {
              e.stopPropagation();
              inputRef.current?.blur();
            }
          }}
          placeholder="添加任务… 支持 明天3点 #标签 !!"
          className="flex-1 min-w-0 bg-transparent text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
        />
        {value.trim() && (
          <button
            type="button"
            onClick={handleSubmit}
            aria-label="创建任务"
            title="回车创建"
            className="w-5 h-5 rounded-md flex items-center justify-center bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors shrink-0 cursor-pointer"
          >
            <CornerDownLeft size={10} />
          </button>
        )}
      </div>
    </div>
  );
}
