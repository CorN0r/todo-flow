import { useState, useMemo, useRef, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Portal } from '../shared/Portal';
import { Tag, Flag, X, Bell, Check } from 'lucide-react';
import { useCreateTask, useCreateTaskReminder } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import type { TagWithCount } from '../../types/tag';

import { DatePicker } from '../shared/DatePicker';
import { RecurrencePicker } from '../shared/RecurrencePicker';
import { priorityColors, priorityLabels, PRIORITY_HEX } from '../../lib/priority';
import { parseTaskTitle, matchTagName } from '../../lib/nlp';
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
        <span className="truncate max-w-[90px]">{label}</span>
        <button onClick={(e) => { e.stopPropagation(); onClear(); }}
          className="shrink-0 opacity-60 hover:opacity-100 transition-opacity">
          <X size={11} />
        </button>
      </div>
    );
  }
  return (
    <button onClick={onClick}
      className="flex items-center justify-center shrink-0 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors"
      style={{ width: 28, height: 28 }}
      title={title}>
      {icon}
    </button>
  );
}

export function TaskQuickAdd({ tagId, parentTaskId, placeholder = '添加任务...', defaultDueDate, defaultMyDay, onCancel, onCreated }: TaskQuickAddProps) {
  useTranslation();
  const [title, setTitle] = useState('');
  const [dueDate, setDueDate] = useState(defaultDueDate || (parentTaskId ? '' : todayISO()));
  const [selectedTagIds, setSelectedTagIds] = useState<string[]>(tagId ? [tagId] : []);
  const [priority, setPriority] = useState(0);
  const [recurrence, setRecurrence] = useState('');
  const [reminderOffset, setReminderOffset] = useState('');
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [showPriorityPicker, setShowPriorityPicker] = useState(false);
  const [showReminderPicker, setShowReminderPicker] = useState(false);
  const [tagPickerPos, setTagPickerPos] = useState<{ top: number; left: number } | null>(null);
  const [priorityPickerPos, setPriorityPickerPos] = useState<{ top: number; left: number } | null>(null);
  const [reminderPickerPos, setReminderPickerPos] = useState<{ top: number; left: number } | null>(null);
  const createTask = useCreateTask();
  const createReminder = useCreateTaskReminder();
  const tagBtnRef = useRef<HTMLDivElement>(null);
  const priorityBtnRef = useRef<HTMLDivElement>(null);
  const reminderBtnRef = useRef<HTMLDivElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    titleInputRef.current?.focus();
  }, []);
  const { data: tags } = useTags();

  const nlp = useMemo(() => parseTaskTitle(title), [title]);

  const nlpTagId = useMemo(() => {
    if (!nlp.tagName || !tags) return undefined;
    return matchTagName(nlp.tagName, tags);
  }, [nlp.tagName, tags]);

  const nlpHint = nlp.dueDate || nlp.priority != null || nlp.recurrence || nlp.tagName
    ? { date: nlp.dueDate, priority: nlp.priority, recurrence: nlp.recurrence, tagName: nlp.tagName }
    : null;

  const effectiveTitle = nlp.title || title;
  const effectiveDueDate = dueDate || nlp.dueDate || '';
  const effectiveTagIds = selectedTagIds.length > 0 ? selectedTagIds : (nlpTagId ? [nlpTagId] : (tagId ? [tagId] : []));
  const effectivePriority = priority > 0 ? priority : (nlp.priority ?? 0);
  const effectiveRecurrence = recurrence || nlp.recurrence || '';
  const effectiveReminder = reminderOffset || nlp.reminder || '';

  const selectedTags = (selectedTagIds || []).map((id) => tags?.find((t) => t.id === id)).filter((t): t is TagWithCount => !!t);

  const closeAll = () => { setShowTagPicker(false); setShowPriorityPicker(false); setShowReminderPicker(false); };

  const handleSubmit = () => {
    const finalTitle = effectiveTitle.trim();
    if (!finalTitle) return;
    createTask.mutate({
      title: finalTitle,
      tag_ids: effectiveTagIds.length > 0 ? effectiveTagIds : undefined,
      parent_task_id: parentTaskId,
      due_date: effectiveDueDate || undefined,
      priority: effectivePriority > 0 ? effectivePriority : undefined,
      recurrence: effectiveRecurrence || undefined,
      reminder: effectiveReminder || undefined,
      my_day_date: defaultMyDay,
    }, {
      onSuccess: (task) => {
        if (reminderOffset && task.id) {
          createReminder.mutate({ taskId: task.id, offset: reminderOffset, dueDate: effectiveDueDate || undefined });
        }
        setTitle('');
        setDueDate('');
        setRecurrence('');
        setReminderOffset('');
        onCreated?.();
      },
    });
  };

  const handleCancel = () => {
    setTitle('');
    setDueDate('');
    setRecurrence('');
    setReminderOffset('');
    onCancel?.();
  };

  return (
    <div className="flex flex-col rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-subtle)] focus-within:border-[var(--line-strong)] shadow-[var(--card-shadow)] transition-colors duration-150">
      <div className="flex items-center h-[48px] px-3 gap-1.5">
        <input
          ref={titleInputRef}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleSubmit(); } if (e.key === 'Escape') handleCancel(); }}
          placeholder={placeholder}
          autoFocus
          className="flex-1 min-w-[80px] bg-transparent text-[14px] outline-none placeholder:text-[var(--ink-tertiary)] text-[var(--ink-primary)]"
        />

        <DatePicker value={dueDate} onChange={setDueDate} showTime iconOnly />

        {/* Reminder */}
        <div className="relative" ref={reminderBtnRef}>
          <ChipBtn
            active={!!reminderOffset}
            activeClass="inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-md font-medium bg-[var(--surface-selected)] text-[var(--ink-primary)]"
            icon={<Bell size={13} strokeWidth={1.75} />}
            label={getReminderLabel(reminderOffset)}
            onClear={() => setReminderOffset('')}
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
                  <button key={key} onClick={() => { setReminderOffset(key); setShowReminderPicker(false); }}
                    className={cn(
                      'block w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] transition-colors',
                      reminderOffset === key ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                    )}>
                    {label}
                  </button>
                ))}
              </div>
            </Portal>
          )}
        </div>

        {/* Priority */}
        <div className="relative" ref={priorityBtnRef}>
          <ChipBtn
            active={effectivePriority > 0}
            activeClass="inline-flex items-center gap-1 text-[12px] px-2 py-0.5 rounded-md font-medium bg-[var(--surface-selected)]"
            activeStyle={{ color: PRIORITY_HEX[effectivePriority] }}
            icon={<Flag size={13} strokeWidth={1.75} />}
            label={priorityLabels[effectivePriority]}
            onClear={() => setPriority(0)}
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
                  <button key={k} onClick={() => { setPriority(Number(k)); setShowPriorityPicker(false); }}
                    className={cn(
                      'w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] hover:bg-[var(--surface-hover)] flex items-center gap-2 transition-colors',
                      effectivePriority === Number(k) ? 'bg-[var(--surface-selected)] font-medium' : 'text-[var(--ink-primary)]',
                    )}>
                    <Flag size={12.5} className={priorityColors[Number(k)]} />
                    <span className={Number(k) > 0 ? priorityColors[Number(k)] : 'text-[var(--ink-secondary)]'}>{v}</span>
                  </button>
                ))}
              </div>
            </Portal>
          )}
        </div>

        {/* Tag */}
        {tags && tags.length > 0 && (
          <div className="relative flex items-center gap-1" ref={tagBtnRef}>
            {selectedTags.map((t) => (
              <span key={t.id} onClick={() => {
                const rect = tagBtnRef.current?.getBoundingClientRect();
                setTagPickerPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                closeAll();
                setShowTagPicker(true);
              }}
                className="inline-flex items-center gap-1.5 text-[12px] px-2 py-0.5 rounded-md font-medium bg-[var(--surface-selected)] text-[var(--ink-primary)] cursor-pointer hover:opacity-80 transition-opacity">
                <span className="w-[6px] h-[6px] rounded-full opacity-85" style={{ backgroundColor: t.color }} />
                <span className="truncate max-w-[90px]">{t.name}</span>
                <button onClick={(e) => { e.stopPropagation(); setSelectedTagIds((prev) => prev.filter((id) => id !== t.id)); }}
                  className="shrink-0 opacity-60 hover:opacity-100 transition-opacity">
                  <X size={11} />
                </button>
              </span>
            ))}
            <button onClick={() => {
              const rect = tagBtnRef.current?.getBoundingClientRect();
              setTagPickerPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
              closeAll();
              setShowTagPicker(true);
            }}
              className="flex items-center justify-center shrink-0 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors"
              style={{ width: 28, height: 28 }}
              title="标签">
              <Tag size={13} strokeWidth={1.75} />
            </button>
            {showTagPicker && (
              <Portal>
                <div className="fixed inset-0 z-40" onClick={() => setShowTagPicker(false)} aria-hidden="true" />
                <div className="fixed z-50 popover-surface border rounded-xl p-1 min-w-[160px]"
                  style={tagPickerPos ?? { top: 0, left: 0 }}>
                  {tags.map((t) => {
                    const active = selectedTagIds.includes(t.id);
                    return (
                      <button key={t.id} onClick={() => { setSelectedTagIds((prev) => active ? prev.filter((id) => id !== t.id) : [...prev, t.id]); }}
                        className={cn(
                          'w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] flex items-center gap-2 transition-colors',
                          active ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                        )}>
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

        <RecurrencePicker value={recurrence} onChange={setRecurrence} iconOnly />

        <div className="w-px h-4 bg-[var(--line-hairline)] mx-0.5" aria-hidden="true" />

        <button onClick={handleSubmit} disabled={!effectiveTitle.trim()}
          className="shrink-0 w-7 h-7 rounded-md flex items-center justify-center bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-35 disabled:cursor-not-allowed pressable"
          aria-label="创建任务">
          <Check size={14} strokeWidth={2.2} />
        </button>

        {onCancel && (
          <button onClick={handleCancel} className="shrink-0 p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors" aria-label="Cancel">
            <X size={14} />
          </button>
        )}
      </div>

      {/* NLP hints */}
      {nlpHint && (
        <div className="flex items-center gap-2 px-3 pb-2.5 border-t border-[var(--line-hairline)] pt-2">
          {nlpHint.date && (
            <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)] font-medium tabular-nums">日期: {nlpHint.date}</span>
          )}
          {nlpHint.priority != null && (
            <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] font-medium" style={{ color: PRIORITY_HEX[nlpHint.priority] }}>
              <Flag size={11} />{priorityLabels[nlpHint.priority]}
            </span>
          )}
          {nlpHint.recurrence && (
            <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)] font-medium">
              {nlpHint.recurrence.includes('daily') ? '每天' : nlpHint.recurrence.includes('weekly') ? '每周' : nlpHint.recurrence.includes('monthly') ? '每月' : '每年'}
            </span>
          )}
          {nlpHint.tagName && (
            <span className={cn('inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] font-medium', nlpTagId ? 'text-[var(--ink-primary)]' : 'text-[var(--signal-danger)]')}>
              #{nlpHint.tagName}{!nlpTagId ? ' ?' : ''}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
