import { useState, useMemo, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Portal } from '../shared/Portal';
import { NlpHighlightInput } from '../shared/NlpHighlightInput';
import { Tag, Flag, X, Bell, Check, Sparkles } from 'lucide-react';
import { useCreateTask, useCreateTaskReminder } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useTaskNlpInput } from '../../hooks/useTaskNlpInput';
import type { TagWithCount } from '../../types/tag';

import { DatePicker } from '../shared/DatePicker';
import { RecurrencePicker } from '../shared/RecurrencePicker';
import { priorityColors, priorityLabels, PRIORITY_CSS_VAR } from '../../lib/priority';
import { todayISO, getReminderPresets, getReminderLabel } from '../../lib/date';
import { cn } from '../../lib/cn';

interface TaskQuickAddProps {
  tagId?: string;
  parentTaskId?: string;
  placeholder?: string;
  defaultDueDate?: string;
  defaultMyDay?: string;
  onCancel?: () => void;
  onCreated?: () => void;
}

function ChipBtn({ active, activeClass, activeStyle, icon, label, onClear, onClick, title }: {
  active: boolean;
  activeClass?: string;
  activeStyle?: React.CSSProperties;
  icon: React.ReactNode;
  label: string;
  onClear: () => void;
  onClick: () => void;
  title: string;
}) {
  if (active) {
    return (
      <div onClick={onClick}
        className={(activeClass || 'inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-md font-medium') + ' cursor-pointer hover:opacity-80 transition-opacity'}
        style={activeStyle}>
        {icon}
        <span className="truncate max-w-[110px]">{label}</span>
        <button
          type="button"
          aria-label={`清除${title}`}
          onClick={(e) => { e.stopPropagation(); onClear(); }}
          className="shrink-0 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
        >
          <X size={11} />
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center justify-center shrink-0 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
      style={{ width: 28, height: 28 }}
      title={title}
    >
      {icon}
    </button>
  );
}

export function TaskQuickAdd({
  tagId,
  parentTaskId,
  placeholder = '添加任务… 支持 下周六下午3点、每天9点、#标签',
  defaultDueDate,
  defaultMyDay,
  onCancel,
  onCreated,
}: TaskQuickAddProps) {
  useTranslation();
  const { data: tags } = useTags();
  const createTask = useCreateTask();
  const createReminder = useCreateTaskReminder();

  const contextDueDate = defaultDueDate || (parentTaskId ? '' : todayISO());
  const contextTagIds = useMemo(() => (tagId ? [tagId] : []), [tagId]);

  const {
    title,
    setTitle,
    nlp,
    effectiveTitle,
    effectiveDueDate,
    dueDateFromNlp,
    effectivePriority,
    effectiveRecurrence,
    recurrenceFromNlp,
    effectiveReminder,
    reminderFromNlp,
    canPersistReminder,
    effectiveTagIds,
    nlpTagIdSet,
    manualTagIds,
    setManualDueDate,
    setManualTagIds,
    setManualPriority,
    setManualRecurrence,
    setManualReminder,
    suppressSpan,
    reset,
  } = useTaskNlpInput({
    contextDueDate,
    baseDate: defaultDueDate,
    contextTagIds,
    tags: tags ?? [],
  });

  const [showTagPicker, setShowTagPicker] = useState(false);
  const [showPriorityPicker, setShowPriorityPicker] = useState(false);
  const [showReminderPicker, setShowReminderPicker] = useState(false);
  const [tagPickerPos, setTagPickerPos] = useState<{ top: number; left: number } | null>(null);
  const [priorityPickerPos, setPriorityPickerPos] = useState<{ top: number; left: number } | null>(null);
  const [reminderPickerPos, setReminderPickerPos] = useState<{ top: number; left: number } | null>(null);

  const tagBtnRef = useRef<HTMLDivElement>(null);
  const priorityBtnRef = useRef<HTMLDivElement>(null);
  const reminderBtnRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleInputRef.current?.focus();
  }, []);

  const effectiveTags = useMemo(
    () =>
      effectiveTagIds
        .map((id) => tags?.find((t) => t.id === id))
        .filter((t): t is TagWithCount => !!t),
    [effectiveTagIds, tags],
  );

  const showNlpBar = nlp.spans.length > 0 || nlp.unmatchedTagNames.length > 0;

  const closeAll = () => {
    setShowTagPicker(false);
    setShowPriorityPicker(false);
    setShowReminderPicker(false);
  };

  const resetAll = () => {
    reset();
    closeAll();
  };

  const handleSubmit = () => {
    const finalTitle = effectiveTitle.trim();
    if (!finalTitle) return;

    const finalDueDate = effectiveDueDate || undefined;
    const finalReminder = effectiveReminder || undefined;

    createTask.mutate(
      {
        title: finalTitle,
        tag_ids: effectiveTagIds.length > 0 ? effectiveTagIds : undefined,
        parent_task_id: parentTaskId,
        due_date: finalDueDate,
        priority: effectivePriority > 0 ? effectivePriority : undefined,
        recurrence: effectiveRecurrence || undefined,
        reminder: canPersistReminder ? finalReminder : undefined,
        my_day_date: defaultMyDay,
      },
      {
        onSuccess: (task) => {
          if (canPersistReminder && finalReminder && task.id) {
            createReminder.mutate({
              taskId: task.id,
              offset: finalReminder,
              dueDate: finalDueDate,
            });
          }
          resetAll();
          onCreated?.();
        },
      },
    );
  };

  const handleCancel = () => {
    resetAll();
    onCancel?.();
  };

  const nlpChipHighlight = 'bg-[var(--accent-soft)] text-[var(--accent-ink)] hover:opacity-90';

  return (
    <div className="flex flex-col rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-subtle)] focus-within:border-[var(--line-strong)] shadow-[var(--card-shadow)] transition-colors duration-150">
      <div data-testid="quickadd-toolbar" className="flex items-center h-[48px] px-3 gap-1.5">
        <NlpHighlightInput
          ref={titleInputRef}
          value={title}
          spans={nlp.spans}
          unmatchedTagNames={nlp.unmatchedTagNames}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
            if (e.key === 'Enter') {
              e.preventDefault();
              handleSubmit();
            }
            if (e.key === 'Escape') handleCancel();
          }}
          placeholder={placeholder}
          autoFocus
          containerClassName="min-w-[80px]"
          className="text-[14px] placeholder:text-[var(--ink-tertiary)] text-[var(--ink-primary)]"
        />

        {/* 日期时间（实时绑定三层合并后的 effectiveDueDate） */}
        <DatePicker
          value={effectiveDueDate}
          onChange={(val) => setManualDueDate(val)}
          showTime
          iconOnly
          triggerClassName={dueDateFromNlp ? nlpChipHighlight : undefined}
        />

        {/* 提醒（支持 NLP 时刻自动预选 0m 或显式提醒短语，点击 × 可取消） */}
        <div className="relative" ref={reminderBtnRef}>
          <ChipBtn
            active={!!effectiveReminder}
            activeClass={cn(
              'inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-md font-medium',
              reminderFromNlp
                ? nlpChipHighlight
                : 'bg-[var(--surface-selected)] text-[var(--ink-primary)]',
            )}
            icon={<Bell size={13} strokeWidth={1.75} />}
            label={getReminderLabel(effectiveReminder)}
            onClear={() => setManualReminder('')}
            onClick={() => {
              const rect = reminderBtnRef.current?.getBoundingClientRect();
              setReminderPickerPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
              closeAll();
              setShowReminderPicker(true);
            }}
            title="提醒"
          />
          {showReminderPicker && (
            <Portal>
              <div className="fixed inset-0 z-40" onClick={() => setShowReminderPicker(false)} aria-hidden="true" />
              <div className="fixed z-50 popover-surface border rounded-xl p-1 min-w-[136px]"
                style={reminderPickerPos ?? { top: 0, left: 0 }}>
                {Object.entries(getReminderPresets()).map(([key, { label }]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => { setManualReminder(key); setShowReminderPicker(false); }}
                    className={cn(
                      'block w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] transition-colors cursor-pointer',
                      effectiveReminder === key
                        ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                        : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Portal>
          )}
        </div>

        {/* 优先级 */}
        <div className="relative" ref={priorityBtnRef}>
          <ChipBtn
            active={effectivePriority > 0}
            activeClass="inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-md font-medium bg-[var(--surface-selected)]"
            activeStyle={{ color: PRIORITY_CSS_VAR[effectivePriority] }}
            icon={<Flag size={13} strokeWidth={1.75} />}
            label={priorityLabels[effectivePriority]}
            onClear={() => setManualPriority(0)}
            onClick={() => {
              const rect = priorityBtnRef.current?.getBoundingClientRect();
              setPriorityPickerPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
              closeAll();
              setShowPriorityPicker(true);
            }}
            title={priorityLabels[effectivePriority]}
          />
          {showPriorityPicker && (
            <Portal>
              <div className="fixed inset-0 z-40" onClick={() => setShowPriorityPicker(false)} aria-hidden="true" />
              <div className="fixed z-50 popover-surface border rounded-xl p-1 min-w-[128px]"
                style={priorityPickerPos ?? { top: 0, left: 0 }}>
                {Object.entries(priorityLabels).map(([k, v]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => { setManualPriority(Number(k)); setShowPriorityPicker(false); }}
                    className={cn(
                      'w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] hover:bg-[var(--surface-hover)] flex items-center gap-2 transition-colors cursor-pointer',
                      effectivePriority === Number(k) ? 'bg-[var(--surface-selected)] font-medium' : 'text-[var(--ink-primary)]',
                    )}
                  >
                    <Flag size={12.5} className={priorityColors[Number(k)]} />
                    <span className={Number(k) > 0 ? priorityColors[Number(k)] : 'text-[var(--ink-secondary)]'}>{v}</span>
                  </button>
                ))}
              </div>
            </Portal>
          )}
        </div>

        {/* 标签（多标签实时同步） */}
        {tags && tags.length > 0 && (
          <div className="relative flex items-center gap-1" ref={tagBtnRef}>
            {effectiveTags.map((t) => {
              const fromNlp = manualTagIds === undefined && nlpTagIdSet.has(t.id) && !contextTagIds.includes(t.id);
              return (
                <span
                  key={t.id}
                  onClick={() => {
                    const rect = tagBtnRef.current?.getBoundingClientRect();
                    setTagPickerPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                    closeAll();
                    setShowTagPicker(true);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 text-[12px] px-2 py-0.5 rounded-md font-medium cursor-pointer hover:opacity-80 transition-opacity',
                    fromNlp ? nlpChipHighlight : 'bg-[var(--surface-selected)] text-[var(--ink-primary)]',
                  )}
                >
                  <span className="w-[6px] h-[6px] rounded-full opacity-85" style={{ backgroundColor: t.color }} />
                  <span className="truncate max-w-[90px]">{t.name}</span>
                  <button
                    type="button"
                    aria-label={`移除标签 ${t.name}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      setManualTagIds(effectiveTagIds.filter((id) => id !== t.id));
                    }}
                    className="shrink-0 opacity-60 hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    <X size={11} />
                  </button>
                </span>
              );
            })}
            <button
              type="button"
              onClick={() => {
                const rect = tagBtnRef.current?.getBoundingClientRect();
                setTagPickerPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                closeAll();
                setShowTagPicker(true);
              }}
              className="flex items-center justify-center shrink-0 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              style={{ width: 28, height: 28 }}
              title="标签"
            >
              <Tag size={13} strokeWidth={1.75} />
            </button>
            {showTagPicker && (
              <Portal>
                <div className="fixed inset-0 z-40" onClick={() => setShowTagPicker(false)} aria-hidden="true" />
                <div className="fixed z-50 popover-surface border rounded-xl p-1 min-w-[160px]"
                  style={tagPickerPos ?? { top: 0, left: 0 }}>
                  {tags.map((t) => {
                    const active = effectiveTagIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setManualTagIds(
                            active
                              ? effectiveTagIds.filter((id) => id !== t.id)
                              : [...effectiveTagIds, t.id],
                          );
                        }}
                        className={cn(
                          'w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] flex items-center gap-2 transition-colors cursor-pointer',
                          active
                            ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                            : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                        )}
                      >
                        <span className="w-[7px] h-[7px] rounded-full opacity-85" style={{ backgroundColor: t.color }} />
                        {t.name}
                        {active && <Check size={13} className="ml-auto text-[var(--ink-primary)]" />}
                      </button>
                    );
                  })}
                </div>
              </Portal>
            )}
          </div>
        )}

        {/* 重复周期（实时绑定 effectiveRecurrence） */}
        <RecurrencePicker
          value={effectiveRecurrence}
          onChange={(val) => setManualRecurrence(val)}
          iconOnly
          triggerClassName={recurrenceFromNlp ? nlpChipHighlight : undefined}
        />

        <div className="w-px h-4 bg-[var(--line-hairline)] mx-0.5" aria-hidden="true" />

        <button
          type="button"
          onClick={handleSubmit}
          disabled={!effectiveTitle.trim()}
          className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-35 disabled:cursor-not-allowed pressable cursor-pointer"
          aria-label="创建任务"
        >
          <Check size={14} strokeWidth={2.2} />
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={handleCancel}
            className="shrink-0 p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            aria-label="Cancel"
          >
            <X size={14} />
          </button>
        )}
      </div>

      {/* 精简交互式 NLP 识别条：可单击任一已识别片段，立即还原为纯文本防误伤 */}
      {showNlpBar && (
        <div
          data-testid="quickadd-nlp-bar"
          className="flex flex-wrap items-center gap-1.5 px-3 pb-2 border-t border-[var(--line-hairline)] pt-1.5 text-[11px]"
        >
          <span className="inline-flex items-center gap-1 text-[var(--ink-tertiary)] shrink-0">
            <Sparkles size={11} className="text-[var(--accent-ink)]" />
            已识别
          </span>
          {nlp.spans.map((sp) => {
            const isUnmatchedTag =
              sp.kind === 'tag' && nlp.unmatchedTagNames.includes(sp.raw.slice(1));
            return (
              <button
                key={`${sp.key}-${sp.start}`}
                type="button"
                onClick={() => suppressSpan(sp.key)}
                title="点击还原为纯文本"
                aria-label={`取消识别 ${sp.raw}`}
                className={cn(
                  'inline-flex items-center gap-1 px-1.5 py-0.5 rounded font-medium tabular-nums transition-opacity hover:opacity-80 cursor-pointer',
                  isUnmatchedTag
                    ? 'bg-[var(--signal-danger-soft)] text-[var(--signal-danger)]'
                    : 'bg-[var(--surface-recessed)] text-[var(--ink-secondary)]',
                )}
              >
                <span className="opacity-75">「{sp.raw}」</span>
                <span>{isUnmatchedTag ? '未匹配' : sp.label}</span>
                <X size={10} className="opacity-60" />
              </button>
            );
          })}
          {nlp.reminderAuto && effectiveReminder === '0m' && (
            <span className="text-[var(--ink-tertiary)] ml-auto">
              已按时刻自动附带到期提醒
            </span>
          )}
        </div>
      )}
    </div>
  );
}
