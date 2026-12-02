import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronLeft, ChevronRight, Plus, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useTaskReminders, useCreateTaskReminder, useDeleteTaskReminder } from '../../hooks/useTasks';
import { getReminderPresets, getReminderLabel, todayISO } from '../../lib/date';
import { DateTimePickerSurface } from './DatePicker';

interface ReminderListProps {
  taskId: string;
  dueDate: string;
}

function defaultCustomReminderValue(dueDate: string): string {
  const datePart = dueDate ? dueDate.slice(0, 10) : todayISO();
  const timePart = dueDate && dueDate.length > 10 ? dueDate.slice(11, 16) : '09:00';
  return `${datePart} ${timePart}`;
}

export function ReminderList({ taskId, dueDate }: ReminderListProps) {
  useTranslation();
  const { data: reminders } = useTaskReminders(taskId);
  const createReminder = useCreateTaskReminder();
  const deleteReminder = useDeleteTaskReminder();

  const [showCustom, setShowCustom] = useState(false);
  const [customVal, setCustomVal] = useState(() => defaultCustomReminderValue(dueDate));

  const existing = reminders || [];
  const usedOffsets = new Set(existing.map((r) => r.offset));
  const availablePresets = Object.entries(getReminderPresets()).filter(([key]) => !usedOffsets.has(key));

  const handleOpenCustom = () => {
    setCustomVal(defaultCustomReminderValue(dueDate));
    setShowCustom(true);
  };

  const handleConfirmCustom = (rawVal: string) => {
    const trimmed = rawVal.trim();
    if (!trimmed) return;
    const datePart = trimmed.slice(0, 10);
    const timePart = trimmed.length > 10 ? trimmed.slice(11, 16) : '09:00';
    const abs = `${datePart} ${timePart}`;
    createReminder.mutate({ taskId, offset: `custom:${abs}`, dueDate });
    setShowCustom(false);
  };

  if (showCustom) {
    return (
      <DateTimePickerSurface
        value={customVal}
        onChange={setCustomVal}
        showTime
        allowClear={false}
        allowClearTime={false}
        confirmFromTimeView
        clearLabel="取消"
        onClear={() => setShowCustom(false)}
        confirmLabel="添加提醒"
        onConfirm={handleConfirmCustom}
        topHeader={(
          <div className="px-3 py-2 flex items-center justify-between text-[11.5px] border-b border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40">
            <button
              type="button"
              onClick={() => setShowCustom(false)}
              className="inline-flex items-center gap-0.5 font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
            >
              <ChevronLeft size={13} />
              <span>返回预设</span>
            </button>
            <span className="font-medium text-[var(--ink-primary)]">自定义提醒时间</span>
          </div>
        )}
      />
    );
  }

  return (
    <div className="w-[276px] p-3 space-y-2.5 select-none" onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center justify-between">
        <span className="text-[11.5px] font-medium text-[var(--ink-secondary)]">提醒管理</span>
        <span className="text-[10.5px] tabular-nums text-[var(--ink-tertiary)]">{existing.length} 条</span>
      </div>

      {existing.length > 0 ? (
        <div className="space-y-1 max-h-[160px] overflow-y-auto scroll-popover -mr-2 pr-2">
          {existing.map((r) => {
            const label = r.offset.startsWith('custom:') ? '自定义' : getReminderLabel(r.offset);
            const displayTime = r.reminder_time.length >= 16 ? r.reminder_time.slice(5, 16) : r.reminder_time;
            return (
              <div
                key={r.id}
                className="flex items-center gap-2 text-[11.5px] px-2.5 py-1.5 rounded-lg bg-[var(--surface-recessed)]/70"
              >
                <span className={cn('font-medium shrink-0', r.reminded ? 'text-[var(--ink-tertiary)]' : 'text-[var(--ink-primary)]')}>
                  {label}
                </span>
                <span className="flex-1 truncate text-[var(--ink-tertiary)] text-[10.5px] tabular-nums">
                  {displayTime}
                </span>
                {r.reminded && (
                  <span className="text-[10px] px-1.5 py-px rounded bg-[var(--surface-hover)] text-[var(--ink-tertiary)] shrink-0">
                    已触发
                  </span>
                )}
                <button
                  type="button"
                  aria-label="删除提醒"
                  onClick={() => deleteReminder.mutate(r.id)}
                  className="shrink-0 p-0.5 rounded opacity-60 hover:opacity-100 text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] transition-all cursor-pointer"
                >
                  <X size={11.5} />
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="text-[11.5px] text-[var(--ink-tertiary)] py-0.5">暂未设置提醒</div>
      )}

      <div className="pt-2 space-y-2 border-t border-[var(--line-hairline)]">
        <div className="text-[10.5px] text-[var(--ink-tertiary)]">快速添加预设</div>
        {availablePresets.length > 0 ? (
          <div className="grid grid-cols-2 gap-1.5">
            {availablePresets.map(([key, { label }]) => (
              <button
                key={key}
                type="button"
                onClick={() => createReminder.mutate({ taskId, offset: key, dueDate })}
                className="flex items-center gap-1 px-2 py-1.5 rounded-lg text-[11.5px] text-left bg-[var(--surface-recessed)]/80 text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
              >
                <Plus size={11} className="shrink-0 opacity-70" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="text-[11px] text-[var(--ink-tertiary)]">常用预设已全部添加</div>
        )}

        <button
          type="button"
          onClick={handleOpenCustom}
          className="w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium text-[var(--accent-ink)] bg-[var(--accent-soft)] hover:opacity-90 transition-opacity cursor-pointer"
        >
          <span>+ 自定义日期与时间...</span>
          <ChevronRight size={13} />
        </button>
      </div>
    </div>
  );
}
