import { useMemo, useState, type RefObject } from 'react';
import { Bell, CornerDownLeft, Flag, Plus, Repeat, X } from 'lucide-react';
import type { CreateTaskInput } from '../../domain/models/task';
import type { TagWithCount } from '../../domain/models/tag';
import { cn } from '../../lib/cn';
import { parseTaskInput } from '../../lib/nlp';
import { parseRecurrence } from '../../lib/recurrence';
import { getReminderLabel } from '../../lib/date';
import { PRIORITY_CSS_VAR, priorityLabels } from '../../lib/priority';
import type { WidgetTabKey } from '../../lib/widgetTasks';
import { NlpHighlightInput } from '../shared/NlpHighlightInput';

export interface WidgetQuickAddMeta {
  redirectedFromOverdue: boolean;
  reminderOffset?: string;
}

interface WidgetQuickAddProps {
  inputRef: RefObject<HTMLInputElement | null>;
  activeTab: WidgetTabKey;
  today: string;
  tags: TagWithCount[];
  feedbackText: string | null;
  onSubmitTask: (input: CreateTaskInput, meta: WidgetQuickAddMeta) => void;
}

function recurrenceShortLabel(raw: string): string {
  const cfg = parseRecurrence(raw);
  if (!cfg) return '重复';
  if (cfg.type === 'daily') return cfg.interval > 1 ? `每${cfg.interval}天` : '每天';
  if (cfg.type === 'weekly') return cfg.interval > 1 ? `每${cfg.interval}周` : '每周';
  if (cfg.type === 'monthly') return cfg.interval > 1 ? `每${cfg.interval}个月` : '每月';
  return cfg.interval > 1 ? `每${cfg.interval}年` : '每年';
}

/**
 * 悬浮窗底部 NLP 极速快录栏：
 * - 复用模块化 Span NLP 引擎识别日期、时间、周期、提醒、显式 #标签、独立半角 !；
 * - 输入时上方轻浮解析预览芯片，点击任一芯片可撤销该项识别还原为纯文本；
 * - 含具体时刻或显式提醒时一并写入 task_reminders；
 * - 在「逾期」Tab 创建无日期任务时，写入 due_date=today 并通知父级切到「今天」且给反馈，避免任务“消失”。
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
  const [suppressedKeys, setSuppressedKeys] = useState<string[]>([]);
  const [autoReminderDismissed, setAutoReminderDismissed] = useState(false);

  const suppressedSet = useMemo(() => new Set(suppressedKeys), [suppressedKeys]);

  const parsed = useMemo(
    () =>
      value.trim()
        ? parseTaskInput(value, tags, {
            suppressedKeys: suppressedSet,
          })
        : null,
    [value, tags, suppressedSet],
  );

  const effectiveReminderOffset =
    parsed?.reminderOffset && !(parsed.reminderAuto && autoReminderDismissed)
      ? parsed.reminderOffset
      : undefined;

  const hasHint = Boolean(
    parsed &&
      (parsed.dueDate ||
        parsed.priority != null ||
        parsed.recurrence ||
        effectiveReminderOffset ||
        parsed.tagNames.length > 0),
  );

  const handleSuppress = (key: string) => {
    setSuppressedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
  };

  const handleSubmit = () => {
    const raw = value.trim();
    if (!raw || !parsed) return;

    const finalTitle = parsed.title.trim() || raw;
    const redirectedFromOverdue = activeTab === 'overdue' && !parsed.dueDate;
    const dueDate =
      parsed.dueDate ??
      (activeTab === 'today' || activeTab === 'overdue' || parsed.recurrence ? today : undefined);
    const myDayDate = activeTab === 'myday' ? today : undefined;
    const reminderOffset =
      effectiveReminderOffset && (dueDate || effectiveReminderOffset.startsWith('custom:'))
        ? effectiveReminderOffset
        : undefined;

    onSubmitTask(
      {
        title: finalTitle,
        due_date: dueDate,
        my_day_date: myDayDate,
        priority: parsed.priority ?? undefined,
        recurrence: parsed.recurrence ?? undefined,
        reminder: reminderOffset,
        tag_ids: parsed.tagIds.length > 0 ? parsed.tagIds : undefined,
      },
      { redirectedFromOverdue, reminderOffset },
    );
    setValue('');
    setSuppressedKeys([]);
    setAutoReminderDismissed(false);
    inputRef.current?.focus();
  };

  const dateSpanKey = parsed?.spans.find(
    (s) => s.kind === 'datetime' || s.kind === 'date' || s.kind === 'time',
  )?.key;
  const recSpanKey = parsed?.spans.find((s) => s.kind === 'recurrence')?.key;
  const prioSpanKey = parsed?.spans.find((s) => s.kind === 'priority')?.key;
  const remSpanKey = parsed?.spans.find((s) => s.kind === 'reminder')?.key;

  return (
    <div className="px-3 pb-3 pt-1.5 border-t border-[var(--line-hairline)] flex-shrink-0 space-y-1.5">
      {hasHint && parsed ? (
        <div
          data-testid="widget-nlp-preview"
          className="flex flex-wrap items-center gap-1 px-0.5 text-[10.5px]"
        >
          {parsed.dueDate && (
            <button
              type="button"
              onClick={() => dateSpanKey && handleSuppress(dateSpanKey)}
              title="点击还原为纯文本"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-ink)] font-medium tabular-nums cursor-pointer hover:opacity-80"
            >
              <span>{parsed.dueDate}</span>
              {dateSpanKey && <X size={9} className="opacity-60" />}
            </button>
          )}
          {effectiveReminderOffset && (
            <button
              type="button"
              onClick={() => {
                if (remSpanKey) handleSuppress(remSpanKey);
                else setAutoReminderDismissed(true);
              }}
              title={remSpanKey ? '点击还原为纯文本' : '点击取消自动提醒'}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)] font-medium cursor-pointer hover:opacity-80"
            >
              <Bell size={9.5} />
              <span>{getReminderLabel(effectiveReminderOffset)}</span>
              <X size={9} className="opacity-60" />
            </button>
          )}
          {parsed.recurrence && (
            <button
              type="button"
              onClick={() => recSpanKey && handleSuppress(recSpanKey)}
              title="点击还原为纯文本"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)] font-medium cursor-pointer hover:opacity-80"
            >
              <Repeat size={9.5} />
              <span>{recurrenceShortLabel(parsed.recurrence)}</span>
              {recSpanKey && <X size={9} className="opacity-60" />}
            </button>
          )}
          {parsed.priority != null && parsed.priority > 0 && (
            <button
              type="button"
              onClick={() => prioSpanKey && handleSuppress(prioSpanKey)}
              title="点击还原为纯文本"
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] font-medium cursor-pointer hover:opacity-80"
              style={{ color: PRIORITY_CSS_VAR[parsed.priority] }}
            >
              <Flag size={9.5} />
              <span>{priorityLabels[parsed.priority]}</span>
            </button>
          )}
          {parsed.tagNames.map((name) => {
            const matched = !parsed.unmatchedTagNames.includes(name);
            const tagKey = parsed.spans.find((s) => s.kind === 'tag' && s.raw === `#${name}`)?.key;
            return (
              <button
                key={name}
                type="button"
                onClick={() => tagKey && handleSuppress(tagKey)}
                title="点击还原为纯文本"
                className={cn(
                  'inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] font-medium cursor-pointer hover:opacity-80',
                  matched ? 'text-[var(--accent-ink)]' : 'text-[var(--signal-danger)]',
                )}
              >
                <span>
                  #{name}
                  {!matched ? ' ?' : ''}
                </span>
              </button>
            );
          })}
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
        <NlpHighlightInput
          ref={inputRef}
          data-testid="widget-quickadd-input"
          value={value}
          spans={parsed?.spans ?? []}
          unmatchedTagNames={parsed?.unmatchedTagNames ?? []}
          onChange={(e) => {
            const next = e.target.value;
            setValue(next);
            if (!next.trim()) {
              if (suppressedKeys.length > 0) setSuppressedKeys([]);
              if (autoReminderDismissed) setAutoReminderDismissed(false);
            }
          }}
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
          placeholder="添加任务… 支持 下周六下午3点 每天 #标签"
          className="text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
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
