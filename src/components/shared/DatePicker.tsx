import { useState, useMemo, useRef, useCallback, useLayoutEffect, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { Portal } from './Portal';
import { startOfMonth, endOfMonth, startOfWeek, endOfWeek, addDays, isToday, format, isSameDay } from '../../lib/date';

const QUICK_TIME_PRESETS = ['09:00', '14:00', '17:30', '20:00'];

const TIME_GROUPS: { label: string; slots: string[] }[] = [
  { label: '上午', slots: ['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30'] },
  { label: '下午', slots: ['12:00', '13:00', '14:00', '14:30', '15:00', '15:30', '16:00', '17:00'] },
  { label: '晚间', slots: ['17:30', '18:00', '19:00', '20:00', '21:00', '21:30', '22:00', '23:00'] },
];

const DAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'];
const MONTH_NAMES = ['1月', '2月', '3月', '4月', '5月', '6月', '7月', '8月', '9月', '10月', '11月', '12月'];

function parseLocalDate(val: string): Date | null {
  if (!val) return null;
  const parts = val.slice(0, 10).split('-');
  if (parts.length !== 3) return null;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const d = parseInt(parts[2], 10);
  if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(d)) return null;
  return new Date(y, m, d);
}

/** 支持直接键入 1645 / 930 / 16:45 / 9:5 并归一化为 HH:MM */
function normalizeTypedTime(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{1,2}:\d{1,2}$/.test(trimmed)) {
    const [hs, ms] = trimmed.split(':');
    const h = Math.min(23, Math.max(0, parseInt(hs, 10)));
    const m = Math.min(59, Math.max(0, parseInt(ms, 10)));
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 4) {
    const h = Math.min(23, Math.max(0, parseInt(digits.slice(0, 2), 10)));
    const m = Math.min(59, Math.max(0, parseInt(digits.slice(2, 4), 10)));
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  if (digits.length === 3) {
    const h = Math.min(23, Math.max(0, parseInt(digits.slice(0, 1), 10)));
    const m = Math.min(59, Math.max(0, parseInt(digits.slice(1, 3), 10)));
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  return null;
}

function getCalendarDays(year: number, month: number) {
  const firstDay = startOfMonth(new Date(year, month, 1));
  const lastDay = endOfMonth(new Date(year, month, 1));
  const calStart = startOfWeek(firstDay);
  const calEnd = endOfWeek(lastDay);

  const weeks: Date[][] = [];
  let day = calStart;
  while (day <= calEnd) {
    const week: Date[] = [];
    for (let i = 0; i < 7; i++) {
      week.push(day);
      day = addDays(day, 1);
    }
    weeks.push(week);
  }
  return { weeks, month: firstDay.getMonth(), year: firstDay.getFullYear() };
}

export interface DateTimePickerSurfaceProps {
  value: string;
  onChange: (val: string) => void;
  dateCounts?: Map<string, number>;
  showTime?: boolean;
  /** 允许选择的日期上限 YYYY-MM-DD（如补记进展时限制不超过今天） */
  maxDate?: string;
  /** 顶部自定义栏（例如自定义提醒中的「‹ 返回预设 | 自定义提醒时间」） */
  topHeader?: ReactNode;
  allowClear?: boolean;
  clearLabel?: string;
  onClear?: () => void;
  confirmLabel?: string;
  onConfirm?: (val: string) => void;
  /** 是否允许在时间视图清空时间保留纯日期（默认 showTime 时为 true，自定义提醒设为 false） */
  allowClearTime?: boolean;
  /** 当选择时间视图确定时，是否直接触发 onConfirm（默认返回日历） */
  confirmFromTimeView?: boolean;
}

/**
 * 方案 1 单列日期时间面板（固定 276px）：
 * 顶部快捷日期 → 7 列月历 → 统一时间栏（直输 + 4 预设 + 「选择时间 ›」原地切换上午/下午/晚间点阵）。
 * 同时供 DatePicker 弹层与 ReminderList 自定义提醒复用，保证交互 100% 一致。
 */
export function DateTimePickerSurface({
  value,
  onChange,
  dateCounts,
  showTime = false,
  maxDate,
  topHeader,
  allowClear = true,
  clearLabel = '清除',
  onClear,
  confirmLabel = '确定',
  onConfirm,
  allowClearTime = true,
  confirmFromTimeView = false,
}: DateTimePickerSurfaceProps) {
  const today = useMemo(() => new Date(), []);
  const todayStr = format(today, 'yyyy-MM-dd');

  const datePart = value ? value.slice(0, 10) : '';
  const timePart = value.length > 10 ? value.slice(11, 16) : '';
  const selectedDate = useMemo(() => parseLocalDate(value), [value]);

  const [subView, setSubView] = useState<'calendar' | 'time'>('calendar');
  const [timeDraft, setTimeDraft] = useState<{ base: string; text: string } | null>(null);
  const localTime = timeDraft && timeDraft.base === timePart ? timeDraft.text : timePart;
  const setLocalTime = (text: string) => setTimeDraft({ base: timePart, text });

  const [viewYear, setViewYear] = useState(() => selectedDate ? selectedDate.getFullYear() : today.getFullYear());
  const [viewMonth, setViewMonth] = useState(() => selectedDate ? selectedDate.getMonth() : today.getMonth());

  const { weeks, month: calMonth } = useMemo(() => getCalendarDays(viewYear, viewMonth), [viewYear, viewMonth]);

  const maxCount = useMemo(() => {
    if (!dateCounts) return 0;
    let max = 0;
    dateCounts.forEach((c) => { if (c > max) max = c; });
    return max;
  }, [dateCounts]);

  const quickDates = useMemo(() => {
    if (maxDate && maxDate <= todayStr) {
      return [
        { label: '今天', date: today },
        { label: '昨天', date: addDays(today, -1) },
        { label: '前天', date: addDays(today, -2) },
      ];
    }
    const daysUntilNextMon = ((8 - today.getDay()) % 7) || 7;
    return [
      { label: '今天', date: today },
      { label: '明天', date: addDays(today, 1) },
      { label: '下周一', date: addDays(today, daysUntilNextMon) },
    ];
  }, [maxDate, today, todayStr]);

  const composeValue = (dStr: string, tStr: string) => {
    if (!dStr) return '';
    return showTime && tStr ? `${dStr} ${tStr}` : dStr;
  };

  const handleSelectDate = (d: Date, closeIfDateOnly = true) => {
    const dateStr = format(d, 'yyyy-MM-dd');
    if (maxDate && dateStr > maxDate) return;
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    const nextVal = composeValue(dateStr, timePart);
    onChange(nextVal);
    if (!showTime && closeIfDateOnly) {
      onConfirm?.(nextVal);
    }
  };

  const handlePickTime = (t: string, returnToCalendar = false) => {
    const base = datePart || todayStr;
    const nextVal = t ? `${base} ${t}` : base;
    setTimeDraft(null);
    onChange(nextVal);
    if (returnToCalendar) setSubView('calendar');
  };

  const commitTypedTime = (raw: string, returnToCalendar = false) => {
    const trimmed = raw.trim();
    if (!trimmed) {
      setTimeDraft(null);
      if (allowClearTime && datePart) {
        onChange(datePart);
      }
      if (returnToCalendar) setSubView('calendar');
      return;
    }
    const parsed = normalizeTypedTime(trimmed);
    if (parsed) {
      handlePickTime(parsed, returnToCalendar);
    } else {
      setTimeDraft(null);
    }
  };

  const prevMonth = () => {
    if (viewMonth === 0) { setViewMonth(11); setViewYear(viewYear - 1); }
    else setViewMonth(viewMonth - 1);
  };
  const nextMonth = () => {
    if (viewMonth === 11) { setViewMonth(0); setViewYear(viewYear + 1); }
    else setViewMonth(viewMonth + 1);
  };

  const activeDateLabel = selectedDate
    ? format(selectedDate, 'M月d日')
    : format(today, 'M月d日');

  if (showTime && subView === 'time') {
    return (
      <div className="w-[276px] select-none" onClick={(e) => e.stopPropagation()}>
        {/* 原地时间视图顶栏 */}
        <div className="px-3 py-2 flex items-center justify-between text-[11.5px] border-b border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40">
          <button
            type="button"
            onClick={() => setSubView('calendar')}
            className="inline-flex items-center gap-0.5 font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          >
            <ChevronLeft size={13} />
            <span>返回日历</span>
          </button>
          <span className="tabular-nums font-medium text-[var(--ink-primary)]">
            {activeDateLabel} · 选择时间
          </span>
        </div>

        <div className="p-3 space-y-2.5">
          {/* 精确分钟直输栏 */}
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface-recessed)]/70 border border-[var(--line-subtle)] focus-within:border-[var(--line-strong)] transition-colors">
            <Clock size={12.5} className="text-[var(--ink-tertiary)] shrink-0" />
            <input
              type="text"
              inputMode="numeric"
              value={localTime}
              maxLength={5}
              placeholder="如 16:45"
              aria-label="精确时间"
              onChange={(e) => setLocalTime(e.target.value)}
              onBlur={(e) => commitTypedTime(e.target.value, false)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  commitTypedTime((e.target as HTMLInputElement).value, true);
                }
              }}
              className="flex-1 min-w-0 text-[12.5px] font-medium tabular-nums bg-transparent outline-none text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
            />
            <span className="text-[10px] text-[var(--ink-tertiary)] shrink-0">可直输分钟</span>
          </div>

          {/* 上午 / 下午 / 晚间 4 列点阵（零滚动条） */}
          <div className="space-y-2.5">
            {TIME_GROUPS.map((group) => (
              <div key={group.label} className="space-y-1">
                <div className="text-[10.5px] font-medium text-[var(--ink-tertiary)] px-0.5">{group.label}</div>
                <div className="grid grid-cols-4 gap-1">
                  {group.slots.map((slot) => {
                    const active = timePart === slot;
                    return (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => handlePickTime(slot, true)}
                        className={cn(
                          'py-1.5 rounded-md text-[11.5px] tabular-nums font-medium transition-colors cursor-pointer',
                          active
                            ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] font-semibold'
                            : 'bg-[var(--surface-recessed)]/80 text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                        )}
                      >
                        {slot}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* 底部动作条 */}
        <div className="px-3 py-2 flex items-center justify-between text-[11.5px] border-t border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40">
          {allowClearTime ? (
            <button
              type="button"
              onClick={() => handlePickTime('', true)}
              className="px-2 py-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              仅日期（不设时间）
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setSubView('calendar')}
              className="px-2 py-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              返回日历
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              const parsed = normalizeTypedTime(localTime);
              const finalTime = parsed ?? timePart;
              const base = datePart || todayStr;
              const finalVal = composeValue(base, finalTime);
              if (parsed && parsed !== timePart) onChange(finalVal);
              if (confirmFromTimeView) {
                onConfirm?.(finalVal);
              } else {
                setSubView('calendar');
              }
            }}
            className="px-3 py-1 rounded-md font-medium bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors cursor-pointer"
          >
            {confirmFromTimeView ? confirmLabel : '完成'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-[276px] select-none" onClick={(e) => e.stopPropagation()}>
      {topHeader}

      <div className="p-3 space-y-2.5">
        {/* 顶部快捷日期 */}
        <div className="grid grid-cols-3 gap-1.5">
          {quickDates.map((q) => {
            const qStr = format(q.date, 'yyyy-MM-dd');
            const active = datePart === qStr;
            return (
              <button
                key={q.label}
                type="button"
                onClick={() => handleSelectDate(q.date)}
                className={cn(
                  'py-1 rounded-lg text-[11.5px] font-medium transition-colors cursor-pointer',
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                    : 'bg-[var(--surface-recessed)]/80 text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                )}
              >
                {q.label}
              </button>
            );
          })}
        </div>

        {/* 月份导航 + 7 列月历 */}
        <div>
          <div className="flex items-center justify-between mb-1.5 px-0.5">
            <span className="text-[12.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)] tabular-nums">
              {viewYear} 年 {MONTH_NAMES[viewMonth]}
            </span>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={prevMonth}
                className="p-1 rounded-md hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                aria-label="上个月"
              >
                <ChevronLeft size={14} className="text-[var(--ink-secondary)]" />
              </button>
              <button
                type="button"
                onClick={nextMonth}
                className="p-1 rounded-md hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                aria-label="下个月"
              >
                <ChevronRight size={14} className="text-[var(--ink-secondary)]" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-7 mb-1">
            {DAY_NAMES.map((n) => (
              <div key={n} className="text-center text-[10.5px] text-[var(--ink-tertiary)] py-0.5 font-medium">
                {n}
              </div>
            ))}
          </div>

          <div className="space-y-0.5">
            {weeks.map((week, wi) => (
              <div key={wi} className="grid grid-cols-7">
                {week.map((d, di) => {
                  const dateKey = format(d, 'yyyy-MM-dd');
                  const count = dateCounts?.get(dateKey) ?? 0;
                  const isCurrentMonth = d.getMonth() === calMonth;
                  const isFutureBlocked = !!maxDate && dateKey > maxDate;
                  const disabled = !isCurrentMonth || isFutureBlocked;
                  const isTodayDate = isToday(d);
                  const isSelected = selectedDate && isSameDay(d, selectedDate);

                  return (
                    <button
                      key={di}
                      type="button"
                      onClick={() => handleSelectDate(d)}
                      disabled={disabled}
                      className={cn(
                        'w-8 h-7 mx-auto text-[11.5px] tabular-nums rounded-full flex items-center justify-center relative transition-colors duration-100',
                        !disabled && 'hover:bg-[var(--surface-hover)] cursor-pointer text-[var(--ink-primary)]',
                        disabled && 'text-[var(--ink-muted)] opacity-45 cursor-default',
                        isTodayDate && !isSelected && !disabled && 'font-semibold text-[var(--accent-ink)] ring-1 ring-inset ring-[var(--accent-soft)]',
                        isSelected && 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary)] font-semibold opacity-100',
                      )}
                    >
                      {d.getDate()}
                      {count > 0 && !isSelected && isCurrentMonth && (
                        <span
                          className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full"
                          style={{
                            backgroundColor: count > 2 ? 'var(--signal-danger)' : 'var(--ink-tertiary)',
                            opacity: 0.35 + (count / Math.max(maxCount, 1)) * 0.65,
                          }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        {/* 统一时间区（单一入口：直输 + 选时间点阵 + 4 高频预设） */}
        {showTime && (
          <div className="pt-2.5 space-y-1.5 border-t border-[var(--line-hairline)]">
            <div className="flex items-center gap-1.5">
              <div className="flex-1 min-w-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface-recessed)]/70 border border-[var(--line-subtle)] focus-within:border-[var(--line-strong)] transition-colors">
                <Clock size={12.5} className="text-[var(--ink-tertiary)] shrink-0" />
                <input
                  type="text"
                  inputMode="numeric"
                  value={localTime}
                  maxLength={5}
                  placeholder="添加时间"
                  aria-label="截止时间"
                  onChange={(e) => setLocalTime(e.target.value)}
                  onBlur={(e) => commitTypedTime(e.target.value, false)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitTypedTime((e.target as HTMLInputElement).value, false);
                      (e.target as HTMLInputElement).blur();
                    }
                  }}
                  title="可直接键入如 1645 或 16:45 回车"
                  className="flex-1 min-w-0 text-[12.5px] font-medium tabular-nums bg-transparent outline-none text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)]"
                />
              </div>
              <button
                type="button"
                onClick={() => setSubView('time')}
                className="shrink-0 inline-flex items-center gap-0.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium bg-[var(--surface-recessed)]/80 hover:bg-[var(--surface-hover)] text-[var(--ink-primary)] border border-[var(--line-subtle)] transition-colors cursor-pointer"
              >
                <span>选择时间</span>
                <ChevronRight size={12} className="text-[var(--ink-tertiary)]" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-1">
              {QUICK_TIME_PRESETS.map((preset) => {
                const active = timePart === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => handlePickTime(preset, false)}
                    className={cn(
                      'py-1 rounded-md text-[11px] tabular-nums font-medium transition-colors cursor-pointer',
                      active
                        ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] font-semibold'
                        : 'bg-[var(--surface-recessed)]/80 text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                    )}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 底部收口条 */}
      {(allowClear || onClear || onConfirm) && (
        <div className="px-3 py-2 flex items-center justify-between text-[11.5px] border-t border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40">
          <div>
            {onClear ? (
              <button
                type="button"
                onClick={onClear}
                className={cn(
                  'px-2 py-1 rounded-md font-medium transition-colors cursor-pointer',
                  clearLabel === '清除'
                    ? 'text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)]'
                    : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                {clearLabel}
              </button>
            ) : allowClear && value ? (
              <button
                type="button"
                onClick={() => {
                  onChange('');
                  onConfirm?.('');
                }}
                className="px-2 py-1 rounded-md font-medium text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors cursor-pointer"
              >
                {clearLabel}
              </button>
            ) : null}
          </div>
          {onConfirm && (
            <button
              type="button"
              onClick={() => {
                const parsed = showTime ? normalizeTypedTime(localTime) : null;
                const finalTime = parsed ?? timePart;
                const finalVal = datePart ? composeValue(datePart, finalTime) : value;
                if (parsed && parsed !== timePart && datePart) {
                  onChange(finalVal);
                }
                onConfirm(finalVal);
              }}
              className="px-3 py-1 rounded-md font-medium bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors cursor-pointer"
            >
              {confirmLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface DatePickerProps {
  value: string;
  onChange: (val: string) => void;
  dateCounts?: Map<string, number>;
  showTime?: boolean;
  startOpen?: boolean;
  iconOnly?: boolean | 'label';
  /** 紧凑日期标签（M月d日 HH:mm），用于小尺寸触发器 */
  compact?: boolean;
  /** 自定义默认触发器样式（可覆盖内置 padding/边框/颜色等） */
  triggerClassName?: string;
  /** 日期上限 YYYY-MM-DD（如补记进展不允许选未来） */
  maxDate?: string;
  /** 超期态：触发器融合为柔和红底 + 「· 超期」文案 */
  overdue?: boolean;
  /** 隐藏触发器上的 × 清除按钮（如子任务紧凑标签、必填日期） */
  hideClear?: boolean;
  /** × 按钮默认隐藏，仅在悬停标签时平滑出现 */
  hoverClear?: boolean;
  /** 允许在弹层底部显示清除按钮（默认 true） */
  allowClear?: boolean;
  /** 自定义空态文案（默认 '截止日期' / '选择日期'） */
  placeholder?: string;
  /** 自定义已选文案格式化函数 */
  formatTriggerLabel?: (value: string) => string;
}

export function DatePicker({
  value,
  onChange,
  dateCounts,
  showTime,
  startOpen,
  iconOnly,
  compact,
  triggerClassName,
  maxDate,
  overdue,
  hideClear,
  hoverClear,
  allowClear = true,
  placeholder,
  formatTriggerLabel,
}: DatePickerProps) {
  useTranslation();
  const [open, setOpen] = useState(startOpen ?? false);
  const triggerRef = useRef<HTMLButtonElement | HTMLSpanElement | null>(null);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);

  const computeMenuPos = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const popW = 276;
    const popH = showTime ? 416 : 330;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - popW - 8));
    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceBelow >= popH + 8) {
      return { top: rect.bottom + 6, left };
    }
    if (rect.top >= popH + 8) {
      return { bottom: window.innerHeight - rect.top + 6, left };
    }
    return { top: Math.max(8, window.innerHeight - popH - 8), left };
  }, [showTime]);

  useLayoutEffect(() => {
    if (!open) return;
    const calc = () => {
      const pos = computeMenuPos();
      if (pos) setMenuPos(pos);
    };
    calc();
    window.addEventListener('scroll', calc, true);
    window.addEventListener('resize', calc);
    return () => {
      window.removeEventListener('scroll', calc, true);
      window.removeEventListener('resize', calc);
    };
  }, [open, computeMenuPos]);

  const compactLabel = useMemo(() => {
    if (!value) return '';
    const d = parseLocalDate(value);
    if (!d) return value;
    return format(d, 'M月d日') + (value.length > 10 ? ' ' + value.slice(11, 16) : '');
  }, [value]);

  const toggleOpen = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const pos = computeMenuPos();
    if (pos) setMenuPos(pos);
    setOpen((prev) => !prev);
  };

  const clearBtnClass = hoverClear
    ? 'inline-flex items-center justify-center overflow-hidden w-0 opacity-0 group-hover/chip:w-3 group-hover/chip:opacity-65 hover:!opacity-100 transition-all duration-150 cursor-pointer'
    : 'opacity-55 hover:opacity-100 transition-opacity cursor-pointer';

  const renderedLabel = value
    ? formatTriggerLabel
      ? formatTriggerLabel(value)
      : compactLabel
    : '';

  return (
    <div className="relative inline-block">
      {iconOnly && value ? (
        <span
          ref={triggerRef as React.RefObject<HTMLSpanElement>}
          onClick={toggleOpen}
          className={cn(
            'group/chip inline-flex items-center gap-1.5 text-[12px] px-2 rounded-md font-medium cursor-pointer transition-colors tabular-nums',
            iconOnly === 'label' ? 'py-1' : 'py-0.5',
            overdue
              ? 'bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] hover:opacity-90'
              : 'bg-[var(--surface-recessed)] text-[var(--ink-primary)] hover:bg-[var(--surface-active)]',
            triggerClassName,
          )}
        >
          <CalendarIcon
            size={12}
            strokeWidth={1.75}
            className={overdue ? 'text-[var(--signal-danger)]' : 'text-[var(--ink-secondary)]'}
          />
          <span className="truncate max-w-[160px]">
            {renderedLabel}
            {overdue ? ' · 超期' : ''}
          </span>
          {!hideClear && allowClear && (
            <span
              role="button"
              tabIndex={0}
              aria-label="清除日期"
              onClick={(e) => { e.stopPropagation(); onChange(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); onChange(''); } }}
              className={clearBtnClass}
            >
              <X size={11} />
            </span>
          )}
        </span>
      ) : iconOnly === 'label' ? (
        <button
          type="button"
          ref={triggerRef as React.RefObject<HTMLButtonElement>}
          onClick={toggleOpen}
          className={cn(
            'inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer',
            triggerClassName,
          )}
        >
          <CalendarIcon size={12.5} strokeWidth={1.75} />
          {placeholder ?? '截止日期'}
        </button>
      ) : (
        <button
          type="button"
          ref={triggerRef as React.RefObject<HTMLButtonElement>}
          onClick={toggleOpen}
          className={cn(
            iconOnly
              ? 'flex items-center justify-center shrink-0 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer'
              : cn(
                  'group/chip flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors border font-medium cursor-pointer',
                  value
                    ? 'border-[var(--line-strong)] bg-[var(--surface-selected)] text-[var(--ink-primary)]'
                    : 'border-[var(--line-subtle)] text-[var(--ink-tertiary)] hover:border-[var(--line-strong)] hover:text-[var(--ink-secondary)]',
                ),
            triggerClassName,
          )}
          style={iconOnly ? { width: '28px', height: '28px' } : undefined}
          title={iconOnly ? (value || '选择日期') : undefined}
        >
          <CalendarIcon size={iconOnly ? 13 : 14} strokeWidth={1.75} />
          {!iconOnly && (
            <span className="tabular-nums">
              {value
                ? formatTriggerLabel
                  ? formatTriggerLabel(value)
                  : compact
                    ? compactLabel
                    : value
                : (placeholder ?? (showTime ? '选择日期时间' : '选择日期'))}
            </span>
          )}
          {!iconOnly && value && !hideClear && allowClear && (
            <span
              role="button"
              tabIndex={0}
              aria-label="清除日期"
              onClick={(e) => { e.stopPropagation(); onChange(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); onChange(''); } }}
              className={cn(clearBtnClass, 'hover:text-[var(--signal-danger)]')}
            >
              <X size={12} />
            </span>
          )}
        </button>
      )}

      {open && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            className="fixed z-[270] popover-surface border rounded-xl overflow-hidden shadow-[var(--popover-shadow)]"
            style={menuPos ?? {}}
          >
            <DateTimePickerSurface
              value={value}
              onChange={onChange}
              dateCounts={dateCounts}
              showTime={showTime}
              maxDate={maxDate}
              allowClear={allowClear}
              onConfirm={() => setOpen(false)}
            />
          </div>
        </Portal>
      )}
    </div>
  );
}
