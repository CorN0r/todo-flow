import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { getRepositories } from '../domain/repositories/current';
import { queryKeys } from '../lib/queryKeys';
import type { DashboardStats, DailyActivityPoint } from '../domain/models/settings';
import { LoadingSkeleton } from '../components/shared/LoadingSkeleton';
import { EmptyState } from '../components/shared/EmptyState';
import { PageChrome, PageScrollViewport, PageStateWrapper } from '../components/layout/PageShell';
import { useScrollShadow } from '../hooks/useScrollState';
import { cn } from '../lib/cn';
import { format, subDays, todayISO, startOfWeek, addDays } from '../lib/date';
import { usePomodoroStore } from '../stores/pomodoroStore';
import { useUIStore } from '../stores/uiStore';
import { useHabits, useToggleHabitLog } from '../hooks/useHabits';
import {
  BarChart3,
  CheckCircle2,
  Clock,
  AlertTriangle,
  TrendingUp,
  Zap,
  Flame,
  NotebookPen,
  Play,
  Target,
  Sparkles,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { toast } from 'sonner';

type DashboardTab = 'overview' | 'tasks' | 'focus' | 'habits';
type DashboardPeriod = 'week' | '30d' | 'all';

const DAY_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

function localDateKey(d: Date): string {
  return format(d, 'yyyy-MM-dd');
}

function StatCard({
  icon,
  label,
  value,
  subtitle,
  tone = 'neutral',
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  value: string | number;
  subtitle?: string;
  tone?: 'neutral' | 'danger';
  onClick?: () => void;
}) {
  return (
    <div
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      className={cn(
        'rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] p-4 transition-colors text-left',
        onClick &&
          'cursor-pointer hover:border-[var(--line-strong)] hover:bg-[var(--surface-hover)]',
      )}
    >
      <div className="flex items-center justify-between">
        <p className="text-[12px] font-medium text-[var(--ink-tertiary)]">{label}</p>
        <span
          className={cn(
            tone === 'danger' ? 'text-[var(--signal-danger)]' : 'text-[var(--ink-muted)]',
          )}
        >
          {icon}
        </span>
      </div>
      <p
        className={cn(
          'text-[26px] font-semibold tabular-nums tracking-[-0.03em] leading-none mt-3',
          tone === 'danger' ? 'text-[var(--signal-danger)]' : 'text-[var(--ink-primary)]',
        )}
      >
        {value}
      </p>
      {subtitle && (
        <p className="text-[11.5px] text-[var(--ink-tertiary)] mt-2 truncate tabular-nums">
          {subtitle}
        </p>
      )}
    </div>
  );
}

function StatusHealthCard({ stats }: { stats: DashboardStats }) {
  const effectiveTotal = stats.completed_tasks + stats.incomplete_tasks;
  const pct = effectiveTotal > 0 ? Math.round((stats.completed_tasks / effectiveTotal) * 100) : 0;
  const activeUnsuspended = Math.max(0, stats.incomplete_tasks - stats.suspended_tasks);

  const doneW = effectiveTotal > 0 ? Math.round((stats.completed_tasks / effectiveTotal) * 100) : 0;
  const activeW = effectiveTotal > 0 ? Math.round((activeUnsuspended / effectiveTotal) * 100) : 0;
  const suspendedW =
    effectiveTotal > 0 ? Math.max(0, 100 - doneW - activeW) : 0;

  return (
    <div className="h-full rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] p-5 flex flex-col justify-between gap-5">
      <div>
        <div className="flex items-baseline justify-between mb-2.5">
          <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">任务完成健康度</span>
          <span className="text-[22px] font-semibold tabular-nums tracking-[-0.025em] text-[var(--ink-primary)]">
            {pct}%
          </span>
        </div>
        <div className="h-2 rounded-full bg-[var(--surface-recessed)] overflow-hidden flex gap-0.5">
          {doneW > 0 && (
            <div
              className="h-full bg-[var(--action-primary)] transition-[width] duration-500 ease-out"
              style={{ width: `${doneW}%` }}
            />
          )}
          {activeW > 0 && (
            <div
              className="h-full bg-[var(--accent-ink)]/45 transition-[width] duration-500 ease-out"
              style={{ width: `${activeW}%` }}
            />
          )}
          {suspendedW > 0 && (
            <div
              className="h-full bg-[var(--signal-warning)]/75 transition-[width] duration-500 ease-out"
              style={{ width: `${suspendedW}%` }}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-2 text-[12px] pt-3 border-t border-[var(--line-hairline)] tabular-nums">
        <div className="flex items-center justify-between">
          <span className="text-[var(--ink-tertiary)]">真实完成</span>
          <span className="font-medium text-[var(--ink-primary)]">{stats.completed_tasks}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--ink-tertiary)]">进行中</span>
          <span className="font-medium text-[var(--ink-primary)]">{activeUnsuspended}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--ink-tertiary)]">已挂起</span>
          <span className="font-medium text-[var(--signal-warning)]">{stats.suspended_tasks}</span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[var(--ink-tertiary)]">已放弃</span>
          <span className="text-[var(--ink-muted)]">{stats.abandoned_tasks}</span>
        </div>
      </div>

      <div className="flex items-center justify-between text-[11.5px] leading-4 text-[var(--ink-tertiary)] pt-2.5 border-t border-[var(--line-hairline)] tabular-nums">
        <span>{stats.total_tasks} 总任务 · 放弃不计入完成</span>
        <span>今日完成 {stats.today_completed}</span>
      </div>
    </div>
  );
}

interface ThroughputBucket {
  key: string;
  label: string;
  created: number;
  completed: number;
  reviewKind: 'day' | 'week';
  anchorDate: string;
  isCurrent: boolean;
}

function ThroughputChart({
  activityMap,
  period,
  onDrillReview,
}: {
  activityMap: Map<string, DailyActivityPoint>;
  period: DashboardPeriod;
  onDrillReview: (kind: 'day' | 'week', anchorDate: string) => void;
}) {
  const buckets = useMemo<ThroughputBucket[]>(() => {
    const now = new Date();
    if (period === 'week') {
      const list: ThroughputBucket[] = [];
      for (let i = 6; i >= 0; i--) {
        const d = subDays(now, i);
        const key = localDateKey(d);
        const pt = activityMap.get(key);
        list.push({
          key,
          label: i === 0 ? '今天' : DAY_LABELS[d.getDay()],
          created: pt?.created ?? 0,
          completed: pt?.completed ?? 0,
          reviewKind: 'day',
          anchorDate: key,
          isCurrent: i === 0,
        });
      }
      return list;
    }

    if (period === '30d') {
      // 最近 4 周按周汇总（每周 7 天）
      const list: ThroughputBucket[] = [];
      for (let w = 3; w >= 0; w--) {
        const endDate = subDays(now, w * 7);
        const startDate = subDays(endDate, 6);
        let created = 0;
        let completed = 0;
        for (let i = 0; i < 7; i++) {
          const k = localDateKey(addDays(startDate, i));
          const pt = activityMap.get(k);
          created += pt?.created ?? 0;
          completed += pt?.completed ?? 0;
        }
        list.push({
          key: `w-${w}`,
          label: w === 0 ? '近7天' : `${format(startDate, 'M/d')}`,
          created,
          completed,
          reviewKind: 'week',
          anchorDate: localDateKey(endDate),
          isCurrent: w === 0,
        });
      }
      return list;
    }

    // all: 最近 12 周分 6 个双周窗口
    const list: ThroughputBucket[] = [];
    for (let b = 5; b >= 0; b--) {
      const endDate = subDays(now, b * 14);
      const startDate = subDays(endDate, 13);
      let created = 0;
      let completed = 0;
      for (let i = 0; i < 14; i++) {
        const k = localDateKey(addDays(startDate, i));
        const pt = activityMap.get(k);
        created += pt?.created ?? 0;
        completed += pt?.completed ?? 0;
      }
      list.push({
        key: `bw-${b}`,
        label: b === 0 ? '近两周' : format(startDate, 'M/d'),
        created,
        completed,
        reviewKind: 'week',
        anchorDate: localDateKey(endDate),
        isCurrent: b === 0,
      });
    }
    return list;
  }, [activityMap, period]);

  const maxVal = Math.max(1, ...buckets.flatMap((b) => [b.created, b.completed]));
  const sumCreated = buckets.reduce((s, b) => s + b.created, 0);
  const sumCompleted = buckets.reduce((s, b) => s + b.completed, 0);
  const net = sumCompleted - sumCreated;
  const periodTitle = period === 'week' ? '最近 7 天' : period === '30d' ? '最近 4 周' : '近 12 周';

  return (
    <div className="h-full rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] p-5 flex flex-col justify-between">
      <div>
        <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
          <div className="flex items-center gap-2">
            <TrendingUp size={14} className="text-[var(--ink-tertiary)]" />
            <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">
              新建 vs 完成 · {periodTitle}
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11.5px] text-[var(--ink-tertiary)] tabular-nums">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px] bg-[var(--line-strong)]" />
              新建 {sumCreated}
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-[2px] bg-[var(--action-primary)]" />
              完成 {sumCompleted}
            </span>
            <span
              className={cn(
                'font-medium',
                net >= 0 ? 'text-[var(--signal-success)]' : 'text-[var(--signal-warning)]',
              )}
            >
              {net >= 0 ? `净消化 +${net}` : `净积压 ${Math.abs(net)}`}
            </span>
          </div>
        </div>

        <div className="flex items-end gap-2 h-[116px]">
          {buckets.map((b) => {
            const hCreated = b.created > 0 ? Math.max(4, Math.round((b.created / maxVal) * 76)) : 3;
            const hDone = b.completed > 0 ? Math.max(4, Math.round((b.completed / maxVal) * 76)) : 3;
            return (
              <button
                key={b.key}
                type="button"
                onClick={() => onDrillReview(b.reviewKind, b.anchorDate)}
                title={`${b.anchorDate} · 新建 ${b.created} / 完成 ${b.completed}（点击进入回顾）`}
                className="group flex-1 h-full flex flex-col items-center justify-end gap-1.5 rounded-lg px-1 py-1 hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              >
                <span
                  className={cn(
                    'text-[11px] font-medium tabular-nums h-4',
                    b.isCurrent ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]',
                  )}
                >
                  {b.completed || ''}
                </span>
                <div className="w-full flex items-end justify-center gap-1">
                  <div
                    className={cn(
                      'w-1/2 max-w-[14px] rounded-t-[3px] transition-[height] duration-500',
                      b.created > 0 ? 'bg-[var(--line-strong)]' : 'bg-[var(--surface-recessed)]',
                    )}
                    style={{ height: hCreated }}
                  />
                  <div
                    className={cn(
                      'w-1/2 max-w-[14px] rounded-t-[3px] transition-[height] duration-500',
                      b.completed > 0
                        ? b.isCurrent
                          ? 'bg-[var(--action-primary)]'
                          : 'bg-[var(--action-primary)]/75 group-hover:bg-[var(--action-primary)]'
                        : 'bg-[var(--surface-recessed)]',
                    )}
                    style={{ height: hDone }}
                  />
                </div>
                <span
                  className={cn(
                    'text-[10.5px] tabular-nums',
                    b.isCurrent ? 'text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-muted)]',
                  )}
                >
                  {b.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <p className="text-[11.5px] leading-4 text-[var(--ink-muted)] mt-3 pt-2.5 border-t border-[var(--line-hairline)]">
        点击任意柱体可直达对应日期的「日/周回顾」
      </p>
    </div>
  );
}

function ActivityHeatmap({
  activityMap,
  dailyFocusMinutes,
  onDrillDay,
}: {
  activityMap: Map<string, DailyActivityPoint>;
  dailyFocusMinutes: Record<string, number>;
  onDrillDay: (date: string) => void;
}) {
  const today = todayISO();

  const weeks = useMemo(() => {
    const now = new Date();
    const start = startOfWeek(subDays(now, 77), { weekStartsOn: 1 });
    const cols: { date: string; completed: number; habits: number; focusMin: number; isFuture: boolean }[][] = [];
    let cursor = start;
    for (let w = 0; w < 12; w++) {
      const col: { date: string; completed: number; habits: number; focusMin: number; isFuture: boolean }[] = [];
      for (let d = 0; d < 7; d++) {
        const iso = localDateKey(cursor);
        const pt = activityMap.get(iso);
        col.push({
          date: iso,
          completed: pt?.completed ?? 0,
          habits: pt?.habit_logs ?? 0,
          focusMin: dailyFocusMinutes[iso] ?? 0,
          isFuture: iso > today,
        });
        cursor = addDays(cursor, 1);
      }
      cols.push(col);
    }
    return cols;
  }, [activityMap, dailyFocusMinutes, today]);

  const summary = useMemo(() => {
    let activeDays = 0;
    let totalDone = 0;
    let totalHabits = 0;
    let bestStreak = 0;
    let curStreak = 0;
    for (const col of weeks) {
      for (const cell of col) {
        if (cell.isFuture) continue;
        totalDone += cell.completed;
        totalHabits += cell.habits;
        const active = cell.completed > 0 || cell.focusMin >= 25 || cell.habits > 0;
        if (active) {
          activeDays += 1;
          curStreak += 1;
          if (curStreak > bestStreak) bestStreak = curStreak;
        } else {
          curStreak = 0;
        }
      }
    }
    return { activeDays, totalDone, totalHabits, bestStreak };
  }, [weeks]);

  const cellTone = (score: number, isFuture: boolean) => {
    if (isFuture) return 'bg-transparent border border-dashed border-[var(--line-hairline)]';
    if (score === 0) return 'bg-[var(--surface-recessed)]';
    if (score <= 2) return 'bg-[var(--action-primary)]/25';
    if (score <= 4) return 'bg-[var(--action-primary)]/55';
    return 'bg-[var(--action-primary)]';
  };

  return (
    <div className="rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] p-5">
      <div className="flex items-center justify-between gap-2 mb-4 flex-wrap">
        <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">
          近 12 周活跃热力图（任务完成 · 专注 · 习惯）
        </span>
        <div className="flex items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
          <span>少</span>
          <span className="w-3.5 h-3.5 rounded-[3px] bg-[var(--surface-recessed)]" />
          <span className="w-3.5 h-3.5 rounded-[3px] bg-[var(--action-primary)]/25" />
          <span className="w-3.5 h-3.5 rounded-[3px] bg-[var(--action-primary)]/55" />
          <span className="w-3.5 h-3.5 rounded-[3px] bg-[var(--action-primary)]" />
          <span>多</span>
        </div>
      </div>

      <div className="flex flex-col md:flex-row md:items-center gap-6">
        <div className="overflow-x-auto scroll-popover -m-1 p-1 pb-2.5 shrink-0">
          <div className="flex items-start gap-2.5 w-max">
            <div className="flex flex-col gap-1.5 text-[10.5px] text-[var(--ink-muted)] pr-0.5 select-none shrink-0">
              <span className="h-4 leading-[16px]">一</span>
              <span className="h-4 leading-[16px] opacity-0">二</span>
              <span className="h-4 leading-[16px]">三</span>
              <span className="h-4 leading-[16px] opacity-0">四</span>
              <span className="h-4 leading-[16px]">五</span>
              <span className="h-4 leading-[16px] opacity-0">六</span>
              <span className="h-4 leading-[16px]">日</span>
            </div>
            <div className="flex gap-1.5 p-0.5">
              {weeks.map((col, ci) => (
                <div key={ci} className="flex flex-col gap-1.5">
                  {col.map((cell) => {
                    const score =
                      cell.completed +
                      (cell.focusMin >= 25 ? 1 : 0) +
                      (cell.habits > 0 ? 1 : 0);
                    return (
                      <button
                        key={cell.date}
                        type="button"
                        disabled={cell.isFuture}
                        onClick={() => onDrillDay(cell.date)}
                        title={
                          cell.isFuture
                            ? cell.date
                            : `${cell.date} · 完成 ${cell.completed} 项 · 专注 ${cell.focusMin}m · 习惯 ${cell.habits} 次（点击查看日回顾）`
                        }
                        className={cn(
                          'w-4 h-4 rounded-[4px] transition-transform box-border',
                          !cell.isFuture && 'hover:scale-115 cursor-pointer',
                          cellTone(score, cell.isFuture),
                          cell.date === today && 'border-[1.5px] border-[var(--accent-ink)]',
                        )}
                      />
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* 右侧 12 周紧凑摘要，与左侧密集方格形成均衡构图 */}
        <div className="flex-1 min-w-0 grid grid-cols-2 gap-3 md:border-l md:border-[var(--line-hairline)] md:pl-6 tabular-nums">
          <div className="rounded-lg bg-[var(--surface-recessed)]/50 px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--ink-tertiary)]">活跃天数</p>
            <p className="text-[18px] font-semibold text-[var(--ink-primary)] mt-1 leading-none">
              {summary.activeDays}
              <span className="text-[11px] font-normal text-[var(--ink-muted)] ml-1">/ 84 天</span>
            </p>
          </div>
          <div className="rounded-lg bg-[var(--surface-recessed)]/50 px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--ink-tertiary)]">最长连续活跃</p>
            <p className="text-[18px] font-semibold text-[var(--ink-primary)] mt-1 leading-none">
              {summary.bestStreak}
              <span className="text-[11px] font-normal text-[var(--ink-muted)] ml-1">天</span>
            </p>
          </div>
          <div className="rounded-lg bg-[var(--surface-recessed)]/50 px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--ink-tertiary)]">期间任务完成</p>
            <p className="text-[18px] font-semibold text-[var(--ink-primary)] mt-1 leading-none">
              {summary.totalDone}
              <span className="text-[11px] font-normal text-[var(--ink-muted)] ml-1">项</span>
            </p>
          </div>
          <div className="rounded-lg bg-[var(--surface-recessed)]/50 px-3.5 py-2.5">
            <p className="text-[11px] text-[var(--ink-tertiary)]">期间习惯打卡</p>
            <p className="text-[18px] font-semibold text-[var(--ink-primary)] mt-1 leading-none">
              {summary.totalHabits}
              <span className="text-[11px] font-normal text-[var(--ink-muted)] ml-1">次</span>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function TagDistribution({
  stats,
  onSelectTag,
}: {
  stats: DashboardStats;
  onSelectTag: (tagId: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const rows = useMemo(() => {
    const base = stats.tasks_by_tag.map((t) => {
      const done = t.completed_count ?? 0;
      const todo = t.incomplete_count ?? Math.max(0, t.count - done);
      return {
        id: t.tag_id,
        name: t.tag_name,
        color: t.tag_color,
        total: t.count,
        done,
        todo,
        clickable: true,
      };
    });
    if ((stats.untagged_tasks ?? 0) > 0) {
      const total = stats.untagged_tasks ?? 0;
      const done = stats.untagged_completed ?? 0;
      base.push({
        id: '__untagged__',
        name: '未分类（无标签）',
        color: 'var(--ink-muted)',
        total,
        done,
        todo: Math.max(0, total - done),
        clickable: false,
      });
    }
    return base;
  }, [stats.tasks_by_tag, stats.untagged_tasks, stats.untagged_completed]);

  const maxRow = Math.max(1, ...rows.map((r) => r.total));
  const visibleRows = expanded ? rows : rows.slice(0, 6);

  return (
    <div className="rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <BarChart3 size={14} className="text-[var(--ink-tertiary)]" />
          <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">按标签分布</span>
        </div>
        <span className="text-[11px] text-[var(--ink-muted)]">已完成 / 待办 · 点击标签直达</span>
      </div>

      <div className="space-y-1.5">
        {visibleRows.map((row) => {
          const widthPct = Math.round((row.total / maxRow) * 100);
          const donePct = row.total > 0 ? Math.round((row.done / row.total) * 100) : 0;
          const content = (
            <>
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ backgroundColor: row.color }}
              />
              <span className="text-[13px] flex-1 truncate text-[var(--ink-primary)] text-left">
                {row.name}
              </span>
              <span className="text-[11.5px] text-[var(--ink-tertiary)] tabular-nums shrink-0">
                {row.done > 0 || row.todo > 0 ? (
                  <>
                    <span>{row.done} 完</span>
                    <span className="mx-1 opacity-50">·</span>
                    <span className="text-[var(--ink-primary)] font-medium">{row.todo} 待</span>
                  </>
                ) : (
                  row.total
                )}
              </span>
              <div className="w-28 h-1.5 rounded-full bg-[var(--surface-recessed)] overflow-hidden shrink-0">
                <div
                  className="h-full rounded-full overflow-hidden flex transition-[width] duration-500"
                  style={{ width: `${widthPct}%` }}
                >
                  <div
                    style={{
                      width: `${donePct}%`,
                      backgroundColor: row.color,
                      opacity: 0.9,
                    }}
                  />
                  <div
                    style={{
                      width: `${100 - donePct}%`,
                      backgroundColor: row.color,
                      opacity: 0.3,
                    }}
                  />
                </div>
              </div>
            </>
          );

          return row.clickable ? (
            <button
              key={row.id}
              type="button"
              onClick={() => onSelectTag(row.id)}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              {content}
            </button>
          ) : (
            <div key={row.id} className="w-full flex items-center gap-2.5 px-2 py-1.5">
              {content}
            </div>
          );
        })}

        {rows.length === 0 && (
          <p className="text-[12.5px] text-[var(--ink-muted)] py-2">暂无标签</p>
        )}
      </div>

      {rows.length > 6 && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-3 inline-flex items-center gap-1 text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
        >
          {expanded ? (
            <>
              收起标签 <ChevronUp size={12} />
            </>
          ) : (
            <>
              展开其余 {rows.length - 6} 个标签 <ChevronDown size={12} />
            </>
          )}
        </button>
      )}
    </div>
  );
}

function PomodoroSection({
  period,
  onDrillDay,
  onOpenTask,
}: {
  period: DashboardPeriod;
  onDrillDay: (date: string) => void;
  onOpenTask: (taskId: string) => void;
}) {
  const dailyFocusMinutes = usePomodoroStore((s) => s.dailyFocusMinutes);
  const taskFocusMinutes = usePomodoroStore((s) => s.taskFocusMinutes);
  const config = usePomodoroStore((s) => s.config);

  const today = todayISO();
  const todayMinutes = dailyFocusMinutes[today] || 0;
  const todaySessions = Math.round(todayMinutes / config.focusMinutes);

  const periodMinutes = useMemo(() => {
    if (period === 'all') {
      return Object.values(dailyFocusMinutes).reduce((s, v) => s + v, 0);
    }
    const daysCount = period === 'week' ? 7 : 30;
    const now = new Date();
    let sum = 0;
    for (let i = 0; i < daysCount; i++) {
      sum += dailyFocusMinutes[localDateKey(subDays(now, i))] || 0;
    }
    return sum;
  }, [dailyFocusMinutes, period]);

  const totalMinutes = Object.values(dailyFocusMinutes).reduce((s, v) => s + v, 0);
  const totalSessions = Math.round(totalMinutes / config.focusMinutes);
  const periodSessions = Math.round(periodMinutes / config.focusMinutes);

  // 本地自然日连续专注天数（修复 UTC 偏移）
  let streak = 0;
  let checkCursor = new Date();
  while (true) {
    const key = localDateKey(checkCursor);
    if (dailyFocusMinutes[key] && dailyFocusMinutes[key] > 0) {
      streak++;
      checkCursor = subDays(checkCursor, 1);
    } else if (key === today) {
      checkCursor = subDays(checkCursor, 1);
    } else {
      break;
    }
  }

  const weekDays = useMemo(() => {
    const list: { date: string; label: string; minutes: number }[] = [];
    const now = new Date();
    for (let i = 6; i >= 0; i--) {
      const d = subDays(now, i);
      const key = localDateKey(d);
      list.push({
        date: key,
        label: i === 0 ? '今天' : DAY_LABELS[d.getDay()],
        minutes: dailyFocusMinutes[key] || 0,
      });
    }
    return list;
  }, [dailyFocusMinutes]);

  const maxMin = Math.max(...weekDays.map((d) => d.minutes), 1);

  const handleStartQuickFocus = () => {
    usePomodoroStore.getState().startTimer(null, '自由专注');
    toast.success(`已开启 ${config.focusMinutes} 分钟番茄专注`);
  };

  if (totalSessions === 0) {
    return (
      <div className="rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] flex flex-col items-center justify-center py-16 px-6 text-center">
        <Clock size={32} strokeWidth={1.5} className="text-[var(--ink-muted)] mb-3" />
        <p className="text-[14px] font-medium text-[var(--ink-primary)] mb-1">暂无专注数据</p>
        <p className="text-[12.5px] text-[var(--ink-tertiary)] mb-4">
          可随时直接开启一轮番茄专注，或在任务详情/右键菜单中关联任务开始
        </p>
        <button
          type="button"
          onClick={handleStartQuickFocus}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] text-[12.5px] font-medium transition-colors pressable cursor-pointer"
        >
          <Play size={13} />
          立即开始 {config.focusMinutes} 分钟专注
        </button>
      </div>
    );
  }

  const periodLabel = period === 'week' ? '近7天' : period === '30d' ? '近30天' : '总计';
  const rankedTasks = Object.entries(taskFocusMinutes)
    .filter(([id]) => id !== '__none__')
    .sort(([, a], [, b]) => b.minutes - a.minutes)
    .slice(0, 6);
  const rankedTotal = Math.max(
    1,
    rankedTasks.reduce((s, [, t]) => s + t.minutes, 0),
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Clock size={14} />}
          label="今日分钟"
          value={todayMinutes}
          subtitle={`${todaySessions} 轮番茄`}
        />
        <StatCard
          icon={<Zap size={14} />}
          label={`${periodLabel}专注`}
          value={formatDuration(periodMinutes)}
          subtitle={`${periodSessions} 轮`}
        />
        <StatCard
          icon={<Flame size={14} />}
          label="连续天数"
          value={`${streak} 天`}
          subtitle="按本地自然日计算"
        />
        <StatCard
          icon={<BarChart3 size={14} />}
          label="累计轮数"
          value={totalSessions}
          subtitle={`共 ${formatDuration(totalMinutes)}`}
        />
      </div>

      {/* Week bar */}
      <div className="rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] p-5">
        <div className="flex items-center justify-between gap-2 mb-4">
          <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">
            最近 7 天专注时长
          </span>
          <button
            type="button"
            onClick={handleStartQuickFocus}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11.5px] font-medium bg-[var(--surface-recessed)] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
          >
            <Play size={11} />
            快速专注 {config.focusMinutes}m
          </button>
        </div>
        <div className="flex items-end gap-2.5 h-[120px]">
          {weekDays.map((d) => {
            const barH = maxMin > 0 ? Math.max(3, (d.minutes / maxMin) * 86) : 3;
            const isTodayDate = d.date === today;
            return (
              <button
                key={d.date}
                type="button"
                onClick={() => onDrillDay(d.date)}
                title={`${d.date} · 专注 ${d.minutes} 分钟（点击进入当日回顾）`}
                className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end rounded-lg p-1 hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
              >
                <span
                  className={cn(
                    'text-[11px] font-medium tabular-nums h-4',
                    isTodayDate ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]',
                  )}
                >
                  {d.minutes > 0 ? `${d.minutes}m` : ''}
                </span>
                <div
                  className={cn(
                    'w-full rounded-t-[4px] transition-[height] duration-500',
                    isTodayDate
                      ? 'bg-[var(--action-primary)]'
                      : d.minutes > 0
                        ? 'bg-[var(--line-strong)]'
                        : 'bg-[var(--surface-recessed)]',
                  )}
                  style={{ height: barH }}
                />
                <span
                  className={cn(
                    'text-[10.5px]',
                    isTodayDate ? 'text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-muted)]',
                  )}
                >
                  {d.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Per-task breakdown (Clickable drill-down!) */}
      {rankedTasks.length > 0 && (
        <div className="rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] p-5">
          <div className="flex items-center justify-between mb-4">
            <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">按任务排行</span>
            <span className="text-[11px] text-[var(--ink-muted)]">点击任务查看详情</span>
          </div>
          <div className="space-y-1.5">
            {rankedTasks.map(([id, t], i) => {
              const sharePct = Math.round((t.minutes / rankedTotal) * 100);
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onOpenTask(id)}
                  className="w-full flex items-center gap-3 px-2 py-1.5 rounded-lg hover:bg-[var(--surface-hover)] transition-colors text-left cursor-pointer"
                >
                  <span className="text-[11px] font-mono tabular-nums text-[var(--ink-muted)] w-5">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <span className="text-[13px] flex-1 truncate text-[var(--ink-primary)]">
                    {t.title}
                  </span>
                  <span className="text-[11px] tabular-nums text-[var(--ink-muted)]">
                    {sharePct}%
                  </span>
                  <span className="text-[12px] font-medium tabular-nums text-[var(--ink-tertiary)] w-14 text-right">
                    {t.minutes}min
                  </span>
                  <div className="w-20 h-1 rounded-full bg-[var(--surface-recessed)] overflow-hidden shrink-0">
                    <div
                      className={cn(
                        'h-full rounded-full transition-[width] duration-500',
                        i === 0 ? 'bg-[var(--action-primary)]' : 'bg-[var(--line-strong)]',
                      )}
                      style={{ width: `${sharePct}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function HabitsSection({
  stats,
  onGoHabits,
}: {
  stats: DashboardStats;
  onGoHabits: () => void;
}) {
  const { data: habits = [], isLoading } = useHabits();
  const toggleLog = useToggleHabitLog();
  const today = todayISO();

  const last7Days = useMemo(() => {
    const now = new Date();
    return Array.from({ length: 7 }, (_, idx) => {
      const d = subDays(now, 6 - idx);
      return {
        date: localDateKey(d),
        label: idx === 6 ? '今天' : DAY_LABELS[d.getDay()],
      };
    });
  }, []);

  const logSet = useMemo(() => {
    const set = new Set<string>();
    for (const item of stats.habit_logs_recent ?? []) {
      set.add(`${item.habit_id}|${item.log_date}`);
    }
    for (const h of habits) {
      if (h.is_done_today) set.add(`${h.id}|${today}`);
    }
    return set;
  }, [stats.habit_logs_recent, habits, today]);

  if (isLoading) return <LoadingSkeleton count={3} />;

  if (habits.length === 0) {
    return (
      <div className="rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] flex flex-col items-center justify-center py-16 px-6 text-center">
        <Target size={32} strokeWidth={1.5} className="text-[var(--ink-muted)] mb-3" />
        <p className="text-[14px] font-medium text-[var(--ink-primary)] mb-1">暂无习惯追踪数据</p>
        <p className="text-[12.5px] text-[var(--ink-tertiary)] mb-4">
          建立每日或每周习惯后，打卡达成率与连击记录会同步汇总到这里
        </p>
        <button
          type="button"
          onClick={onGoHabits}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] text-[12.5px] font-medium transition-colors pressable cursor-pointer"
        >
          前往习惯追踪 <ArrowRight size={13} />
        </button>
      </div>
    );
  }

  const todayDone = habits.filter((h) => h.is_done_today).length;
  const bestStreak = Math.max(0, ...habits.map((h) => h.current_streak));
  const avgRate = Math.round(
    (habits.reduce((s, h) => s + (h.completion_rate || 0), 0) / habits.length) * 100,
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          icon={<Target size={14} />}
          label="今日打卡"
          value={`${todayDone}/${habits.length}`}
          subtitle="点击下方圆点可直接打卡"
        />
        <StatCard
          icon={<TrendingUp size={14} />}
          label="平均达成率"
          value={`${avgRate}%`}
          subtitle="近 30 天综合统计"
        />
        <StatCard
          icon={<Flame size={14} />}
          label="当前最长连击"
          value={`${bestStreak} 天`}
          subtitle="保持每日节律"
        />
        <StatCard
          icon={<CheckCircle2 size={14} />}
          label="活跃习惯"
          value={habits.length}
          subtitle="点击前往管理习惯"
          onClick={onGoHabits}
        />
      </div>

      <div className="rounded-xl bg-[var(--surface-elevated)] border border-[var(--line-hairline)] p-5">
        <div className="flex items-center justify-between mb-4">
          <span className="text-[12.5px] font-medium text-[var(--ink-secondary)]">
            最近 7 天习惯打卡矩阵
          </span>
          <span className="text-[11px] text-[var(--ink-muted)]">点击圆点切换打卡</span>
        </div>

        <div className="overflow-x-auto scroll-popover pb-2">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)]">
                <th className="text-left font-medium py-2 pr-4">习惯</th>
                {last7Days.map((d) => (
                  <th
                    key={d.date}
                    className={cn(
                      'text-center font-medium py-2 px-2',
                      d.date === today && 'text-[var(--ink-primary)]',
                    )}
                  >
                    {d.label}
                  </th>
                ))}
                <th className="text-right font-medium py-2 pl-4">连击</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-hairline)]">
              {habits.map((h) => (
                <tr key={h.id}>
                  <td className="py-2.5 pr-4">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: h.color }}
                      />
                      <span className="font-medium text-[var(--ink-primary)]">{h.name}</span>
                    </div>
                  </td>
                  {last7Days.map((d) => {
                    const checked = logSet.has(`${h.id}|${d.date}`);
                    return (
                      <td key={d.date} className="py-2.5 px-2 text-center">
                        <button
                          type="button"
                          aria-label={`${h.name} ${d.date} ${checked ? '已打卡' : '未打卡'}`}
                          onClick={() => toggleLog.mutate({ habitId: h.id, date: d.date })}
                          className={cn(
                            'w-6 h-6 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer',
                            checked
                              ? 'text-white'
                              : 'bg-[var(--surface-recessed)] border border-[var(--line-hairline)] hover:border-[var(--line-strong)]',
                          )}
                          style={checked ? { backgroundColor: h.color } : undefined}
                        >
                          {checked && <Check size={12} strokeWidth={2.4} />}
                        </button>
                      </td>
                    );
                  })}
                  <td className="py-2.5 pl-4 text-right tabular-nums text-[var(--ink-tertiary)]">
                    {h.current_streak} 天
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export function DashboardPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const navState = location.state as { tab?: DashboardTab; period?: DashboardPeriod } | null;
  const [tab, setTab] = useState<DashboardTab>(() =>
    navState?.tab && ['overview', 'tasks', 'focus', 'habits'].includes(navState.tab)
      ? navState.tab
      : 'overview',
  );
  const [period, setPeriod] = useState<DashboardPeriod>(() =>
    navState?.period && ['week', '30d', 'all'].includes(navState.period)
      ? navState.period
      : 'week',
  );

  const dailyFocusMinutes = usePomodoroStore((s) => s.dailyFocusMinutes);
  const pomodoroFocusUnit = usePomodoroStore((s) => s.config.focusMinutes);
  const { data: habits = [] } = useHabits();
  const { scrollRef, scrolled, onScroll, resetScroll } = useScrollShadow();

  const { data: stats, isLoading, isError } = useQuery({
    queryKey: queryKeys.dashboardStats.all,
    queryFn: () => getRepositories().settings.getDashboardStats(),
    refetchInterval: 30_000,
  });

  // 合并 daily_activity（新）与 completion_by_date（兼容旧测试 mock）
  const activityMap = useMemo(() => {
    const map = new Map<string, DailyActivityPoint>();
    if (!stats) return map;
    for (const d of stats.completion_by_date || []) {
      map.set(d.date, { date: d.date, completed: d.completed, created: 0, habit_logs: 0 });
    }
    for (const pt of stats.daily_activity || []) {
      map.set(pt.date, pt);
    }
    return map;
  }, [stats]);

  const periodMetrics = useMemo(() => {
    if (!stats) {
      return { completed: 0, prevCompleted: 0, focusMin: 0 };
    }
    const now = new Date();
    if (period === 'all') {
      const focusMin = Object.values(dailyFocusMinutes).reduce((s, v) => s + v, 0);
      return { completed: stats.completed_tasks, prevCompleted: 0, focusMin };
    }
    const windowDays = period === 'week' ? 7 : 30;
    let completed = 0;
    let prevCompleted = 0;
    let focusMin = 0;
    for (let i = 0; i < windowDays; i++) {
      const k = localDateKey(subDays(now, i));
      completed += activityMap.get(k)?.completed ?? 0;
      focusMin += dailyFocusMinutes[k] || 0;
    }
    for (let i = windowDays; i < windowDays * 2; i++) {
      const k = localDateKey(subDays(now, i));
      prevCompleted += activityMap.get(k)?.completed ?? 0;
    }
    return { completed, prevCompleted, focusMin };
  }, [stats, period, activityMap, dailyFocusMinutes]);

  if (isLoading) return <PageStateWrapper><LoadingSkeleton count={4} /></PageStateWrapper>;
  if (isError || !stats) {
    return (
      <PageStateWrapper>
        <EmptyState
          icon={<AlertTriangle size={36} />}
          title="加载失败"
          description="请检查数据库连接后重试"
        />
      </PageStateWrapper>
    );
  }

  const today = todayISO();
  const periodLabel = period === 'week' ? '本周' : period === '30d' ? '近30天' : '全部';
  const delta = periodMetrics.completed - periodMetrics.prevCompleted;
  const completedSubtitle =
    period === 'all'
      ? `今日完成 ${stats.today_completed}`
      : periodMetrics.prevCompleted > 0
        ? `较上期 ${delta >= 0 ? `+${delta}` : delta} · 今日 ${stats.today_completed}`
        : `今日完成 ${stats.today_completed}`;

  const periodSessions = Math.round(periodMetrics.focusMin / Math.max(1, pomodoroFocusUnit));

  const openReview = (kind: 'day' | 'week', anchorDate: string) => {
    navigate('/review', {
      state: { kind, anchorDate, returnTo: '/dashboard', returnTab: tab, returnPeriod: period },
    });
  };

  const openTaskDetail = (taskId: string) => {
    useUIStore.getState().setSelectedTaskId(taskId);
    navigate('/date/all', { state: { statusFilter: 'all' } });
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* 固定顶壳：标题 + 时间窗切换 + 回顾直达 + 数据维度 Tab */}
      <PageChrome scrolled={scrolled} maxWidthClass="max-w-[920px]" className="pb-0" innerClassName="space-y-4">
        <div className="flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)]">
              数据面板
            </h1>
            <p className="text-[12.5px] text-[var(--ink-tertiary)] mt-1">
              效能概览 · 基于本机可确认状态事件
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex bg-[var(--surface-recessed)] rounded-lg p-0.5">
              {([
                ['week', '本周'],
                ['30d', '近30天'],
                ['all', '全部'],
              ] as [DashboardPeriod, string][]).map(([p, lbl]) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={period === p}
                  onClick={() => setPeriod(p)}
                  className={cn(
                    'px-3 py-1 text-[12px] rounded-md transition-colors cursor-pointer',
                    period === p
                      ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] font-medium shadow-xs'
                      : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                  )}
                >
                  {lbl}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => openReview(period === 'week' ? 'week' : 'day', today)}
              className="inline-flex items-center gap-1.5 text-[12.5px] font-medium px-3 py-1.5 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors pressable cursor-pointer"
            >
              <NotebookPen size={13} className="text-[var(--ink-secondary)]" />
              回顾
            </button>
          </div>
        </div>

        {/* Tab switcher: 总览 | 任务 | 专注 | 习惯 */}
        <div role="tablist" aria-label="数据维度" className="flex items-center gap-5 border-b border-[var(--line-hairline)]">
          {([
            ['overview', '总览'],
            ['tasks', '任务'],
            ['focus', '专注'],
            ['habits', '习惯'],
          ] as [DashboardTab, string][]).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => {
                setTab(key);
                resetScroll();
              }}
              className={cn(
                'pb-2.5 -mb-px text-[13px] font-medium border-b-[1.5px] transition-colors cursor-pointer',
                tab === key
                  ? 'text-[var(--ink-primary)] border-[var(--ink-primary)]'
                  : 'text-[var(--ink-tertiary)] border-transparent hover:text-[var(--ink-primary)]',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      </PageChrome>

      {/* 独立全宽滚动视口 */}
      <PageScrollViewport
        scrollRef={scrollRef}
        onScroll={onScroll}
        maxWidthClass="max-w-[920px]"
        className="pt-4 pb-10"
        contentClassName="space-y-4"
      >
        {/* 1 行事实型微洞察（零 AI，纯本机可确认事实 + 一键行动） */}
        <div className="rounded-r-xl border-l-2 border-l-[var(--accent-ink)] bg-[var(--surface-recessed)]/55 px-4 py-2.5 flex items-center justify-between gap-3 flex-wrap text-[12px]">
          <div className="flex items-center gap-2 text-[var(--ink-secondary)] tabular-nums">
            <Sparkles size={13.5} className="text-[var(--accent-ink)] shrink-0" />
            <span>
              {periodLabel}已完成{' '}
              <strong className="text-[var(--ink-primary)]">{periodMetrics.completed}</strong> 项
              {habits.length > 0 && (
                <>
                  ，今日习惯打卡{' '}
                  <strong className="text-[var(--ink-primary)]">
                    {habits.filter((h) => h.is_done_today).length}/{habits.length}
                  </strong>
                </>
              )}
              ；
              {stats.overdue_tasks > 0 ? (
                <>
                  当前有{' '}
                  <strong className="text-[var(--signal-danger)]">{stats.overdue_tasks}</strong>{' '}
                  项逾期未处理。
                </>
              ) : (
                <span className="text-[var(--signal-success)]">当前无逾期积压。</span>
              )}
            </span>
          </div>
          {stats.overdue_tasks > 0 && (
            <button
              type="button"
              onClick={() => navigate('/date/this-week')}
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--accent-ink)] hover:underline shrink-0 cursor-pointer"
            >
              去计划中清理 <ArrowRight size={12} />
            </button>
          )}
        </div>

      {tab === 'overview' && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <StatCard
              icon={<CheckCircle2 size={14} />}
              label={period === 'all' ? '已完成' : `${periodLabel}完成`}
              value={periodMetrics.completed}
              subtitle={completedSubtitle}
              onClick={() => navigate('/date/all', { state: { statusFilter: 'completed' } })}
            />
            <StatCard
              icon={<Clock size={14} />}
              label="未完成"
              value={stats.incomplete_tasks}
              subtitle={
                stats.suspended_tasks > 0
                  ? `含 ${stats.suspended_tasks} 项挂起`
                  : `共 ${stats.total_tasks} 项任务`
              }
              onClick={() => navigate('/date/all', { state: { statusFilter: 'active' } })}
            />
            <StatCard
              icon={<AlertTriangle size={14} />}
              label="逾期"
              value={stats.overdue_tasks}
              subtitle={stats.overdue_tasks > 0 ? '点击前往计划处理' : '全部按期推进'}
              tone={stats.overdue_tasks > 0 ? 'danger' : 'neutral'}
              onClick={() =>
                stats.overdue_tasks > 0
                  ? navigate('/date/this-week')
                  : navigate('/date/all', { state: { statusFilter: 'overdue' } })
              }
            />
            <StatCard
              icon={<Flame size={14} />}
              label={`${periodLabel}专注`}
              value={formatDuration(periodMetrics.focusMin)}
              subtitle={periodSessions > 0 ? `${periodSessions} 轮番茄` : '点击进入专注详情'}
              onClick={() => setTab('focus')}
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
            <div className="lg:col-span-3">
              <ThroughputChart
                activityMap={activityMap}
                period={period}
                onDrillReview={openReview}
              />
            </div>
            <div className="lg:col-span-2">
              <StatusHealthCard stats={stats} />
            </div>
          </div>

          <ActivityHeatmap
            activityMap={activityMap}
            dailyFocusMinutes={dailyFocusMinutes}
            onDrillDay={(date) => openReview('day', date)}
          />

          <TagDistribution
            stats={stats}
            onSelectTag={(tagId) => navigate(`/tag/${tagId}`)}
          />
        </div>
      )}

      {tab === 'tasks' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <StatusHealthCard stats={stats} />
            <ThroughputChart
              activityMap={activityMap}
              period={period}
              onDrillReview={openReview}
            />
          </div>
          <TagDistribution
            stats={stats}
            onSelectTag={(tagId) => navigate(`/tag/${tagId}`)}
          />
        </div>
      )}

      {tab === 'focus' && (
        <PomodoroSection
          period={period}
          onDrillDay={(date) => openReview('day', date)}
          onOpenTask={openTaskDetail}
        />
      )}

      {tab === 'habits' && (
        <HabitsSection stats={stats} onGoHabits={() => navigate('/habits')} />
      )}
      </PageScrollViewport>
    </div>
  );
}
