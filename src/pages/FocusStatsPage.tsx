import { useMemo } from 'react';
import { Clock, Zap, Flame, BarChart3 } from 'lucide-react';
import { cn } from '../lib/cn';
import { usePomodoroStore } from '../stores/pomodoroStore';

function getWeekDays() {
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    days.push(d.toISOString().split('T')[0]);
  }
  return days;
}

const DAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

export function FocusStatsPage() {
  const dailyFocusMinutes = usePomodoroStore((s) => s.dailyFocusMinutes);
  const config = usePomodoroStore((s) => s.config);

  const weekDays = useMemo(() => getWeekDays(), []);

  const today = new Date().toISOString().split('T')[0];
  const todayMinutes = dailyFocusMinutes[today] || 0;
  const todaySessions = Math.round(todayMinutes / config.focusMinutes);

  const weekMinutes = weekDays.reduce((sum, d) => sum + (dailyFocusMinutes[d] || 0), 0);
  const weekSessions = Math.round(weekMinutes / config.focusMinutes);

  const totalMinutes = Object.values(dailyFocusMinutes).reduce((sum, v) => sum + v, 0);
  const totalSessions = Math.round(totalMinutes / config.focusMinutes);

  let streak = 0;
  const checkDate = new Date();
  while (true) {
    const d = checkDate.toISOString().split('T')[0];
    if (dailyFocusMinutes[d] && dailyFocusMinutes[d] > 0) {
      streak++;
      checkDate.setDate(checkDate.getDate() - 1);
    } else if (d === today) {
      checkDate.setDate(checkDate.getDate() - 1);
    } else {
      break;
    }
  }

  const maxWeekMin = Math.max(...weekDays.map((d) => dailyFocusMinutes[d] || 0), 1);

  return (
    <div className="max-w-[680px] mx-auto w-full pb-10">
      <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)] mb-6">专注统计</h3>

      {/* Today card */}
      <div className="rounded-xl p-5 mb-4 border border-[var(--line-hairline)] bg-[var(--surface-elevated)]">
        <div className="flex items-center gap-2 mb-3">
          <Clock size={14} className="text-[var(--ink-tertiary)]" />
          <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">今日专注</span>
        </div>
        <div className="flex items-end gap-6">
          <div>
            <span className="text-[36px] font-semibold tabular-nums tracking-[-0.03em] text-[var(--ink-primary)] leading-none">
              {todayMinutes}
            </span>
            <span className="text-[13px] text-[var(--ink-tertiary)] ml-1.5">分钟</span>
          </div>
          <div className="flex items-center gap-1.5 text-[var(--ink-secondary)] pb-1">
            <Zap size={13} />
            <span className="text-[13px] font-medium tabular-nums">{todaySessions} 轮</span>
          </div>
        </div>
      </div>

      {/* Week bar chart */}
      <div className="rounded-xl p-5 mb-4 border border-[var(--line-hairline)] bg-[var(--surface-elevated)]">
        <div className="flex items-center gap-2 mb-4">
          <BarChart3 size={14} className="text-[var(--ink-tertiary)]" />
          <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">本周</span>
          <span className="text-[11.5px] text-[var(--ink-tertiary)] ml-auto tabular-nums">
            {weekMinutes} 分钟 · {weekSessions} 轮
          </span>
        </div>
        <div className="flex items-end gap-2.5 h-[96px]">
          {weekDays.map((d) => {
            const min = dailyFocusMinutes[d] || 0;
            const h = Math.max(min > 0 ? 6 : 3, (min / maxWeekMin) * 68);
            const isToday = d === today;
            const date = new Date(d);
            return (
              <div key={d} className="flex-1 flex flex-col items-center gap-1.5">
                <span
                  className={cn(
                    'text-[10.5px] tabular-nums font-medium h-3.5',
                    isToday ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]',
                  )}
                >
                  {min > 0 ? `${min}m` : ''}
                </span>
                <div
                  className={cn(
                    'w-full rounded-t-[4px] transition-[height] duration-300',
                    isToday
                      ? 'bg-[var(--action-primary)]'
                      : min > 0
                        ? 'bg-[var(--line-strong)]'
                        : 'bg-[var(--surface-recessed)]',
                  )}
                  style={{ height: h }}
                />
                <span
                  className={cn(
                    'text-[10.5px]',
                    isToday ? 'text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-muted)]',
                  )}
                >
                  {DAY_LABELS[date.getDay()]}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Summary row */}
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-xl p-4 border border-[var(--line-hairline)] bg-[var(--surface-elevated)]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] text-[var(--ink-tertiary)]">连续打卡</span>
            <Flame size={14} className="text-[var(--ink-muted)]" />
          </div>
          <span className="text-[26px] font-semibold tabular-nums tracking-[-0.03em] text-[var(--ink-primary)]">
            {streak} 天
          </span>
        </div>
        <div className="rounded-xl p-4 border border-[var(--line-hairline)] bg-[var(--surface-elevated)]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] text-[var(--ink-tertiary)]">总计</span>
            <BarChart3 size={14} className="text-[var(--ink-muted)]" />
          </div>
          <div className="flex items-baseline gap-1.5">
            <span className="text-[26px] font-semibold tabular-nums tracking-[-0.03em] text-[var(--ink-primary)]">
              {totalSessions} 轮
            </span>
            <span className="text-[11.5px] text-[var(--ink-tertiary)] tabular-nums">{totalMinutes}min</span>
          </div>
        </div>
      </div>
    </div>
  );
}
