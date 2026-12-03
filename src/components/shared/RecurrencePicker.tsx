import { useState, useRef, useLayoutEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Repeat, ChevronDown, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { parseRecurrence, formatRecurrence, serializeRecurrence } from '../../lib/recurrence';
import type { RecurrenceConfig } from '../../lib/recurrence';
import { Portal } from './Portal';

const frequencies: { value: RecurrenceConfig['type']; label: string }[] = [
  { value: 'daily', label: '天' },
  { value: 'weekly', label: '周' },
  { value: 'monthly', label: '月' },
  { value: 'yearly', label: '年' },
];

export function RecurrencePicker({ value, onChange, startOpen, iconOnly, triggerClassName }: {
  value: string;
  onChange: (val: string) => void;
  startOpen?: boolean;
  iconOnly?: boolean | 'label';
  triggerClassName?: string;
}) {
  useTranslation();
  const config = parseRecurrence(value);
  const [open, setOpen] = useState(startOpen ?? false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [type, setType] = useState<RecurrenceConfig['type']>(config?.type || 'weekly');
  const [interval, setInterval] = useState(config?.interval || 1);
  const [customOpen, setCustomOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  useLayoutEffect(() => {
    if (!open) return;
    const calc = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (!rect) return;
      let top = rect.bottom + 2;
      let left = rect.left;
      const menuW = 208;
      if (left + menuW > window.innerWidth) left = Math.max(4, rect.right - menuW);
      if (top + 280 > window.innerHeight) top = rect.top - 286;
      const offScreen = rect.bottom < 0 || rect.top > window.innerHeight;
      if (offScreen) { setOpen(false); return; }
      setPos({ top, left });
    };
    calc();
    window.addEventListener('scroll', calc, true);
    window.addEventListener('resize', calc);
    return () => {
      window.removeEventListener('scroll', calc, true);
      window.removeEventListener('resize', calc);
    };
  }, [open]);

  const apply = (t: RecurrenceConfig['type'], i: number) => {
    setType(t);
    setInterval(i);
    onChange(serializeRecurrence({ type: t, interval: i }));
    setOpen(false);
    setCustomOpen(false);
  };

  const clear = () => {
    onChange('');
    setOpen(false);
    setCustomOpen(false);
  };

  const presets = [
    { type: 'daily' as const, interval: 1 },
    { type: 'weekly' as const, interval: 1 },
    { type: 'monthly' as const, interval: 1 },
  ];

  const recLabel = config ? (() => {
    const t = config.type;
    const i = config.interval;
    if (t === 'daily') return i > 1 ? `每${i}天` : '每天';
    if (t === 'weekly') return i > 1 ? `每${i}周` : '每周';
    if (t === 'monthly') return i > 1 ? `每${i}月` : '每月';
    if (t === 'yearly') return i > 1 ? `每${i}年` : '每年';
    return formatRecurrence(value);
  })() : '';

  return (
    <div className="relative">
      {iconOnly && recLabel ? (
        <span
          ref={triggerRef as React.RefObject<HTMLSpanElement>}
          onClick={() => setOpen(!open)}
          className={cn(
            'group/chip inline-flex items-center gap-1.5 text-[12px] px-2 rounded-md font-medium bg-[var(--surface-recessed)] text-[var(--ink-primary)] cursor-pointer transition-colors hover:bg-[var(--surface-active)]',
            iconOnly === 'label' ? 'py-1' : 'py-0.5',
            triggerClassName,
          )}
        >
          <Repeat size={12} strokeWidth={1.75} className="opacity-80" />
          <span className="truncate max-w-[80px]">{recLabel}</span>
          <span role="button" tabIndex={0}
            aria-label="清除重复"
            onClick={(e) => { e.stopPropagation(); clear(); }}
            onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.stopPropagation(); clear(); } }}
            className="inline-flex items-center justify-center overflow-hidden w-0 opacity-0 group-hover/chip:w-3 group-hover/chip:opacity-65 hover:!opacity-100 transition-all duration-150 cursor-pointer">
            <X size={11} />
          </span>
        </span>
      ) : iconOnly === 'label' ? (
        <button
          ref={triggerRef}
          onClick={() => setOpen(!open)}
          className="inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors"
        >
          <Repeat size={12.5} strokeWidth={1.75} />重复
        </button>
      ) : (
      <button
        ref={triggerRef}
        onClick={() => setOpen(!open)}
        className={cn(
          iconOnly
            ? 'flex items-center justify-center shrink-0 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors'
            : cn('flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors border font-medium',
              config ? 'border-[var(--line-strong)] bg-[var(--surface-selected)] text-[var(--ink-primary)]' : 'border-[var(--line-subtle)] text-[var(--ink-tertiary)] hover:border-[var(--line-strong)] hover:text-[var(--ink-secondary)]'),
        )}
        style={iconOnly ? { width: '28px', height: '28px' } : undefined}
        title={iconOnly ? (config ? formatRecurrence(value) : '重复') : undefined}
      >
        <Repeat size={iconOnly ? 13 : 14} strokeWidth={1.75} />
        {!iconOnly && <span>{formatRecurrence(value)}</span>}
        {!iconOnly && <ChevronDown size={12} />}
      </button>
      )}

      {open && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => { setOpen(false); setCustomOpen(false); }} />
          <div
            className="fixed z-50 popover-surface border rounded-xl p-1 min-w-[200px]"
            style={{ top: pos.top, left: pos.left }}
          >
            {presets.map((p) => (
              <button
                key={`${p.type}-${p.interval}`}
                onClick={() => apply(p.type, p.interval)}
                className={cn(
                  'block w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] transition-colors',
                  config?.type === p.type && config?.interval === p.interval
                    ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                {formatRecurrence(serializeRecurrence(p))}
              </button>
            ))}

            <button
              onClick={() => setCustomOpen(!customOpen)}
              className="block w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] hover:bg-[var(--surface-hover)] transition-colors text-[var(--ink-tertiary)]"
            >
              自定义...
            </button>

            {customOpen && (
              <div className="mt-1 p-2 border-t border-[var(--line-hairline)] space-y-2.5">
                <div>
                  <label className="text-[10.5px] text-[var(--ink-tertiary)] font-medium">频率</label>
                  <div className="flex gap-1 mt-1">
                    {frequencies.map((f) => (
                      <button
                        key={f.value}
                        onClick={() => setType(f.value)}
                        className={cn(
                          'px-2.5 py-1 rounded-md text-[12px] font-medium transition-colors',
                          type === f.value
                            ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)]'
                            : 'bg-[var(--surface-recessed)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-[10.5px] text-[var(--ink-tertiary)] font-medium">间隔</label>
                  <div className="flex items-center gap-1.5 mt-1">
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={interval}
                      onChange={(e) => setInterval(Math.max(1, parseInt(e.target.value) || 1))}
                      className="w-14 text-[12px] tabular-nums px-2 py-1 rounded-md border border-[var(--line-subtle)] bg-[var(--surface-recessed)]/50 outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] text-center"
                    />
                    <span className="text-[12px] text-[var(--ink-tertiary)]">
                      {type === 'daily' ? '天' : type === 'weekly' ? '周' : type === 'monthly' ? '月' : '年'}
                    </span>
                  </div>
                </div>
                <div className="flex gap-2 pt-1">
                  <button
                    onClick={() => apply(type, interval)}
                    className="flex-1 px-3 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] text-[12px] font-medium hover:bg-[var(--action-primary-hover)] transition-colors"
                  >
                    确定
                  </button>
                  <button
                    onClick={() => setCustomOpen(false)}
                    className="px-3 py-1.5 rounded-lg bg-[var(--surface-recessed)] text-[var(--ink-secondary)] text-[12px] font-medium hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    取消
                  </button>
                </div>
              </div>
            )}

            {config && (
              <div className="border-t border-[var(--line-hairline)] mt-1 pt-1">
                <button
                  onClick={clear}
                  className="block w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors font-medium"
                >
                  移除重复
                </button>
              </div>
            )}
          </div>
        </Portal>
      )}
    </div>
  );
}
