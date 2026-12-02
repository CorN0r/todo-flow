import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ExternalLink, Eye, Loader2, Play, Star, Trash2 } from 'lucide-react';
import type { MyDayActionStatus } from '../../domain/models/ai';
import { getRepositories } from '../../domain/repositories/current';
import { queryKeys, invalidateMyDayPlan } from '../../lib/queryKeys';
import { usePomodoroStore } from '../../stores/pomodoroStore';
import { useUIStore } from '../../stores/uiStore';
import { cn } from '../../lib/cn';

/** 卡片状态 → 用户可读说明;ok 不展示,changed 提示但不禁用开工 */
const STATUS_LABELS: Record<MyDayActionStatus, string> = {
  ok: '',
  changed: '任务内容有变化,建议检查或重新建议',
  completed: '任务已完成',
  suspended: '任务已挂起',
  abandoned: '任务已放弃',
  archived: '任务已归档',
  deleted: '任务已删除',
  removed_from_day: '已移出今日',
  subtask_invalid: '目标子任务已失效',
  subtask_completed: '本步(子任务)已完成',
};

/**
 * 已采纳的「今日重点」区块:数据来自本机当日计划并联查实时任务状态。
 * 打开任务不改变当前筛选;被筛选隐藏时提供明确的「切到进行中并定位」操作。
 * 已有运行/暂停的番茄钟时不直接覆盖计时,提示用户先处理当前专注。
 */
export function MyDayFocusPlan({
  today,
  hiddenTaskIds,
}: {
  today: string;
  hiddenTaskIds: Set<string>;
}) {
  const queryClient = useQueryClient();
  const [clearing, setClearing] = useState(false);
  const { data: plan } = useQuery({
    queryKey: queryKeys.myDayPlan.detail(today),
    queryFn: () => getRepositories().ai.getMyDayPlan(today),
  });

  if (!plan || plan.actions.length === 0) return null;

  const openTask = (taskId: string) => {
    useUIStore.getState().setSelectedTaskId(taskId);
  };

  const locateInList = (taskId: string) => {
    // 明确操作:切到进行中筛选并打开详情,不静默改筛选
    useUIStore.getState().setTaskStatusFilter('active');
    useUIStore.getState().setSelectedTaskId(taskId);
  };

  const startFocus = (taskId: string, title: string) => {
    const pomodoro = usePomodoroStore.getState();
    if (pomodoro.isRunning || pomodoro.isPaused) {
      toast.info('已有专注进行中,请先处理当前番茄钟');
      return;
    }
    pomodoro.startTimer(taskId, title);
  };

  const clearPlan = async () => {
    setClearing(true);
    try {
      await getRepositories().ai.clearMyDayPlan(today, plan.revision);
      invalidateMyDayPlan(queryClient, today);
      toast.success('已清除今日重点(任务仍在今日清单)');
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setClearing(false);
    }
  };

  return (
    <div className="mb-4" data-testid="my-day-focus-plan">
      <div className="flex items-center justify-between mb-2">
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--ink-secondary)]">
          <Star size={12} className="text-[var(--signal-warning)]" />
          今日重点 &middot; {plan.actions.length}
          <span className="font-normal text-[11px] text-[var(--ink-tertiary)]">AI 采纳 · {plan.model_snapshot}</span>
        </span>
        <button
          onClick={clearPlan}
          disabled={clearing}
          className="flex items-center gap-1 text-[11px] text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] disabled:opacity-40 transition-colors"
          title="只清除重点卡片,不移出今日清单"
        >
          {clearing ? <Loader2 size={10} className="animate-spin" /> : <Trash2 size={10} />}
          清除重点
        </button>
      </div>
      <div className="space-y-1.5">
        {plan.actions.map((action) => {
          const hidden = hiddenTaskIds.has(action.root_task_id);
          const focusTitle = action.subtask_title ?? action.root_title ?? action.root_task_id;
          const focusTaskId = action.target_subtask_id ?? action.root_task_id;
          return (
            <div
              key={`${action.root_task_id}-${action.display_order}`}
              className={cn(
                'rounded-xl border px-3.5 py-2.5 space-y-1 transition-colors',
                action.status === 'ok'
                  ? 'border-[var(--line-hairline)] border-l-2 border-l-[var(--signal-warning)] bg-[var(--surface-elevated)]'
                  : action.status === 'changed'
                    ? 'border-[var(--line-hairline)] border-l-2 border-l-[var(--signal-warning)]/60 bg-[var(--surface-recessed)]/50'
                    : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/35 opacity-65',
              )}
              data-testid="my-day-focus-card"
            >
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[var(--ink-tertiary)] font-mono tabular-nums shrink-0">
                  {String(action.display_order).padStart(2, '0')}
                </span>
                <span className="text-[13px] font-medium text-[var(--ink-primary)] truncate flex-1">
                  {action.root_title ?? '(任务已删除)'}
                </span>
                {action.subtask_title && (
                  <span className="shrink-0 text-[11px] px-2 py-0.5 rounded-md bg-[var(--surface-recessed)] text-[var(--ink-secondary)] truncate max-w-[40%]">
                    {action.subtask_title}
                  </span>
                )}
                <button
                  onClick={() => openTask(action.root_task_id)}
                  className="shrink-0 p-1 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                  title="打开任务"
                  aria-label="打开任务"
                >
                  <ExternalLink size={12} />
                </button>
                {action.can_start && (
                  <button
                    onClick={() => startFocus(focusTaskId, focusTitle)}
                    className="shrink-0 flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-md bg-[var(--surface-recessed)] text-[var(--ink-primary)] hover:bg-[var(--surface-active)] font-medium transition-colors pressable"
                  >
                    <Play size={10} />开始专注
                  </button>
                )}
              </div>
              <div className="text-[11.5px] text-[var(--ink-secondary)] leading-relaxed pl-6">
                <span className="text-[var(--ink-tertiary)]">下一步: </span>{action.next_step}
                <span className="text-[var(--ink-tertiary)] ml-2">停在哪里: </span>{action.stop_at}
              </div>
              {action.status !== 'ok' && (
                <div className="flex items-center gap-2 pl-6">
                  <span className="text-[11px] text-[var(--signal-danger)]">{STATUS_LABELS[action.status]}</span>
                  {action.status === 'changed' && hidden && (
                    <button
                      onClick={() => locateInList(action.root_task_id)}
                      className="flex items-center gap-0.5 text-[11px] text-[var(--accent-ink)] hover:underline"
                    >
                      <Eye size={10} />被筛选隐藏,切到进行中并定位
                    </button>
                  )}
                </div>
              )}
              {action.status === 'ok' && hidden && (
                <button
                  onClick={() => locateInList(action.root_task_id)}
                  className="flex items-center gap-0.5 text-[11px] text-[var(--accent-ink)] hover:underline pl-6"
                >
                  <Eye size={10} />被筛选隐藏,切到进行中并定位
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
