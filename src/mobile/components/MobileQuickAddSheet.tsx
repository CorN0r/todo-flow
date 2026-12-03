import { useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, Flag, Plus, Repeat, Sparkles, Sun, X } from 'lucide-react';
import { useCreateTask, useCreateTaskReminder } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useTaskNlpInput } from '../../hooks/useTaskNlpInput';
import { NlpHighlightInput } from '../../components/shared/NlpHighlightInput';
import { addDays, format, getReminderLabel, todayISO } from '../../lib/date';
import { parseRecurrence } from '../../lib/recurrence';
import { MobileBottomSheet, MobileChip, MobileSyncBadge } from './MobilePrimitives';

type DueChoice = 'none' | 'today' | 'tomorrow';

const priorityOptions = [
  { value: 0, label: '无' },
  { value: 1, label: '低' },
  { value: 2, label: '中' },
  { value: 3, label: '高' },
  { value: 4, label: '紧急' },
];

const reminderOptions: { value: string; label: string }[] = [
  { value: '', label: '无提醒' },
  { value: '0m', label: '到期时' },
  { value: '-5m', label: '提前 5 分钟' },
  { value: '-30m', label: '提前 30 分钟' },
  { value: '-1h', label: '提前 1 小时' },
  { value: '-1d', label: '提前 1 天' },
];

function tomorrowLocalISO() {
  return format(addDays(new Date(), 1), 'yyyy-MM-dd');
}

function dueChoiceToDate(choice: DueChoice) {
  if (choice === 'today') return todayISO();
  if (choice === 'tomorrow') return tomorrowLocalISO();
  return '';
}

function formatDueChipLabel(value: string): string {
  if (!value) return '';
  const [, mStr, dStr] = value.slice(0, 10).split('-');
  const m = parseInt(mStr, 10);
  const d = parseInt(dStr, 10);
  const timePart = value.length > 10 ? ` ${value.slice(11, 16)}` : '';
  return `${m}月${d}日${timePart}`;
}

function formatRecurrenceChipLabel(raw: string): string {
  const cfg = parseRecurrence(raw);
  if (!cfg) return '';
  if (cfg.type === 'daily') return cfg.interval > 1 ? `每${cfg.interval}天` : '每天';
  if (cfg.type === 'weekly') return cfg.interval > 1 ? `每${cfg.interval}周` : '每周';
  if (cfg.type === 'monthly') return cfg.interval > 1 ? `每${cfg.interval}个月` : '每月';
  return cfg.interval > 1 ? `每${cfg.interval}年` : '每年';
}

export function MobileQuickAddSheet({
  open,
  onClose,
  defaultDue = 'today',
  defaultMyDay = true,
}: {
  open: boolean;
  onClose: () => void;
  defaultDue?: DueChoice;
  defaultMyDay?: boolean;
}) {
  const [myDay, setMyDay] = useState(defaultMyDay);
  const inputRef = useRef<HTMLInputElement>(null);
  const createTask = useCreateTask();
  const createReminder = useCreateTaskReminder();
  const { data: tags = [] } = useTags();

  const today = todayISO();
  const tomorrow = tomorrowLocalISO();
  const defaultDueDate = dueChoiceToDate(defaultDue);

  const {
    title,
    setTitle,
    nlp,
    effectiveTitle,
    effectiveDueDate,
    effectivePriority,
    effectiveRecurrence,
    effectiveReminder,
    canPersistReminder,
    effectiveTagIds,
    setManualDueDate,
    setManualPriority,
    setManualRecurrence,
    setManualReminder,
    setManualTagIds,
    suppressSpan,
    reset: resetNlp,
  } = useTaskNlpInput({
    contextDueDate: defaultDueDate,
    baseDate: defaultDueDate || undefined,
    tags,
  });

  useEffect(() => {
    if (!open) return;
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const selectedTags = useMemo(
    () => tags.filter((tag) => effectiveTagIds.includes(tag.id)),
    [effectiveTagIds, tags],
  );
  const canSubmit = effectiveTitle.trim().length > 0 && !createTask.isPending;

  const isCustomNlpDate =
    !!effectiveDueDate && effectiveDueDate !== today && effectiveDueDate !== tomorrow;
  const isCustomReminder =
    !!effectiveReminder && !reminderOptions.some((o) => o.value === effectiveReminder);
  const recurrenceLabel = formatRecurrenceChipLabel(effectiveRecurrence);

  const reset = () => {
    resetNlp();
    setMyDay(defaultMyDay);
  };

  const submit = async () => {
    const finalTitle = effectiveTitle.trim();
    if (!finalTitle) return;
    const finalDue = effectiveDueDate || undefined;
    const finalReminder = canPersistReminder ? effectiveReminder : undefined;
    const task = await createTask.mutateAsync({
      title: finalTitle,
      due_date: finalDue,
      my_day_date: myDay ? todayISO() : null,
      priority: effectivePriority > 0 ? effectivePriority : undefined,
      recurrence: effectiveRecurrence || undefined,
      tag_ids: effectiveTagIds.length > 0 ? effectiveTagIds : undefined,
      reminder: finalReminder,
    });
    if (finalReminder && task.id) {
      createReminder.mutate({ taskId: task.id, offset: finalReminder, dueDate: finalDue });
    }
    reset();
    onClose();
  };

  return (
    <MobileBottomSheet title="新增任务" open={open} onClose={onClose}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--mobile-radius-md)] border border-[var(--mobile-color-border)] bg-[var(--mobile-color-surface)] px-3 py-2">
          <span className="text-[var(--mobile-font-caption)] font-medium leading-5 text-[var(--mobile-color-text-muted)]">
            {'\u672c\u5730\u4f18\u5148'}
          </span>
          <MobileSyncBadge status="pending" />
        </div>

        <label className="block">
          <span className="mb-2 block text-[var(--mobile-font-caption)] font-medium text-[var(--mobile-color-text-muted)]">
            标题
          </span>
          <NlpHighlightInput
            ref={inputRef}
            value={title}
            spans={nlp.spans}
            unmatchedTagNames={nlp.unmatchedTagNames}
            onChange={(event) => setTitle(event.target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing || event.keyCode === 229) return;
              if (event.key === 'Enter') {
                event.preventDefault();
                submit();
              }
            }}
            placeholder="写下要做的事"
            containerClassName="min-h-12 w-full rounded-[var(--mobile-radius-md)] border border-[var(--mobile-color-border)] bg-[var(--mobile-color-surface)] px-4 focus-within:border-[var(--mobile-color-primary)]"
            className="min-h-12 text-[var(--mobile-font-body)] text-[var(--mobile-color-text)]"
            mirrorTextClassName="text-[var(--mobile-color-text)]"
          />
        </label>

        {nlp.spans.length > 0 && (
          <div data-testid="mobile-nlp-bar" className="flex flex-wrap items-center gap-1.5 text-[12px]">
            <span className="inline-flex items-center gap-1 text-[var(--mobile-color-text-muted)]">
              <Sparkles className="h-3.5 w-3.5 text-[var(--mobile-color-primary)]" />
              已识别
            </span>
            {nlp.spans.map((sp) => (
              <button
                key={`${sp.key}-${sp.start}`}
                type="button"
                onClick={() => suppressSpan(sp.key)}
                aria-label={`取消识别 ${sp.raw}`}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--mobile-color-surface)] border border-[var(--mobile-color-border)] px-2.5 py-1 text-[var(--mobile-color-text)]"
              >
                <span className="opacity-70">「{sp.raw}」</span>
                <span>{sp.label}</span>
                <X className="h-3 w-3 opacity-60" />
              </button>
            ))}
          </div>
        )}

        <div>
          <p className="mb-2 text-[var(--mobile-font-caption)] font-medium text-[var(--mobile-color-text-muted)]">日期</p>
          <div className="flex flex-wrap gap-2">
            <MobileChip active={!effectiveDueDate} onClick={() => setManualDueDate('')}>
              <CalendarDays aria-hidden className="h-4 w-4" />
              无日期
            </MobileChip>
            <MobileChip active={effectiveDueDate === today} onClick={() => setManualDueDate(today)}>
              今天
            </MobileChip>
            <MobileChip active={effectiveDueDate === tomorrow} onClick={() => setManualDueDate(tomorrow)}>
              明天
            </MobileChip>
            {isCustomNlpDate && (
              <MobileChip active onClick={() => setManualDueDate('')}>
                <CalendarDays aria-hidden className="h-4 w-4" />
                {formatDueChipLabel(effectiveDueDate)}
                <X aria-hidden className="h-3.5 w-3.5 opacity-70" />
              </MobileChip>
            )}
            {recurrenceLabel && (
              <MobileChip active onClick={() => setManualRecurrence('')}>
                <Repeat aria-hidden className="h-4 w-4" />
                {recurrenceLabel}
                <X aria-hidden className="h-3.5 w-3.5 opacity-70" />
              </MobileChip>
            )}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[var(--mobile-font-caption)] font-medium text-[var(--mobile-color-text-muted)]">优先级</p>
          <div className="flex flex-wrap gap-2">
            {priorityOptions.map((option) => (
              <MobileChip
                key={option.value}
                active={effectivePriority === option.value}
                onClick={() => setManualPriority(option.value)}
              >
                <Flag aria-hidden className="h-4 w-4" />
                {option.label}
              </MobileChip>
            ))}
          </div>
        </div>

        <div>
          <p className="mb-2 text-[var(--mobile-font-caption)] font-medium text-[var(--mobile-color-text-muted)]">提醒</p>
          <div className="flex flex-wrap gap-2">
            {reminderOptions.map((option) => (
              <MobileChip
                key={option.value || 'none'}
                active={effectiveReminder === option.value}
                onClick={() => setManualReminder(option.value)}
              >
                <Bell aria-hidden className="h-4 w-4" />
                {option.label}
              </MobileChip>
            ))}
            {isCustomReminder && (
              <MobileChip active onClick={() => setManualReminder('')}>
                <Bell aria-hidden className="h-4 w-4" />
                {getReminderLabel(effectiveReminder)}
              </MobileChip>
            )}
          </div>
        </div>

        {tags.length > 0 && (
          <div>
            <p className="mb-2 text-[var(--mobile-font-caption)] font-medium text-[var(--mobile-color-text-muted)]">标签</p>
            <div className="flex flex-wrap gap-2">
              {tags.map((tag) => {
                const selected = effectiveTagIds.includes(tag.id);
                return (
                  <MobileChip
                    key={tag.id}
                    active={selected}
                    onClick={() =>
                      setManualTagIds(
                        selected
                          ? effectiveTagIds.filter((id) => id !== tag.id)
                          : [...effectiveTagIds, tag.id],
                      )
                    }
                  >
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: tag.color }} />
                    {tag.name}
                  </MobileChip>
                );
              })}
            </div>
          </div>
        )}

        <label className="flex min-h-11 items-center justify-between rounded-[var(--mobile-radius-md)] border border-[var(--mobile-color-border)] bg-[var(--mobile-color-surface)] px-4">
          <span className="inline-flex items-center gap-2 text-[var(--mobile-font-body)] text-[var(--mobile-color-text)]">
            <Sun aria-hidden className="h-4 w-4 text-[var(--mobile-color-warning)]" />
            加入我的一天
          </span>
          <input
            type="checkbox"
            checked={myDay}
            onChange={(event) => setMyDay(event.target.checked)}
            className="h-5 w-5 accent-[var(--mobile-color-primary)]"
          />
        </label>

        {selectedTags.length > 0 && (
          <p className="text-[var(--mobile-font-caption)] text-[var(--mobile-color-text-muted)]">
            将创建到标签：{selectedTags.map((t) => t.name).join('、')}
          </p>
        )}

        <button
          type="button"
          disabled={!canSubmit}
          onClick={submit}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--mobile-radius-md)] bg-[var(--mobile-color-primary)] px-4 text-[var(--mobile-font-body)] font-semibold text-white transition-colors active:bg-[var(--mobile-color-primary-pressed)] disabled:opacity-45"
        >
          <Plus aria-hidden className="h-5 w-5" />
          创建任务
        </button>
      </div>
    </MobileBottomSheet>
  );
}
