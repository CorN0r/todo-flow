import { useMemo, useEffect, useState } from 'react';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { useTasks, useToggleMyDay, useUpdateTask } from '../hooks/useTasks';
import { useUIStore } from '../stores/uiStore';
import { TaskViewBody } from '../components/tasks/TaskViewBody';
import { OrganizeWorkspace } from '../components/tasks/OrganizeWorkspace';
import { PlannedWorkspace } from '../components/tasks/PlannedWorkspace';
import { isFlowTaskView } from '../lib/taskView';
import { TaskQuickAdd } from '../components/tasks/TaskQuickAdd';
import { LoadingSkeleton } from '../components/shared/LoadingSkeleton';
import { EmptyState } from '../components/shared/EmptyState';
import { PageTitle } from '../components/shared/PageTitle';
import { FilteredTaskEmptyState } from '../components/shared/FilteredTaskEmptyState';
import { PageCanvasBody, PageChrome, PageScrollViewport, PageStateWrapper } from '../components/layout/PageShell';
import { useScrollShadow } from '../hooks/useScrollState';
import { todayISO, addDays, format, formatDate, isOverdue, diffCalendarDays } from '../lib/date';
import { PLANNED_RANGES, isPlannedRange, type PlannedRange } from '../lib/dateRanges';
import { Inbox, AlertTriangle, Sun, CornerDownRight, ChevronDown, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../lib/cn';
import { sortTasks, nestChildren } from '../lib/sortTasks';
import { useDesktopTaskStatusFilter } from '../hooks/useDesktopTaskStatusFilter';
import type { TaskStatusFilter } from '../lib/taskStatusFilter';
import type { Task } from '../types/task';

// 精确日期窗口：未来7天为 [今天, 今天+6]（恰好 7 天），未来30天为 [今天, 今天+29]（恰好 30 天）
const filterConfig: Record<string, { label: string; fromOffset: number; toOffset: number | null }> = {
  all: { label: '全部任务', fromOffset: 0, toOffset: null },
  today: { label: '今天', fromOffset: 0, toOffset: 0 },
  tomorrow: { label: '明天', fromOffset: 1, toOffset: 1 },
  'this-week': { label: '未来7天', fromOffset: 0, toOffset: 6 },
  'this-month': { label: '未来30天', fromOffset: 0, toOffset: 29 },
  later: { label: '更远', fromOffset: 30, toOffset: null },
};

function matchesPlannedRange(task: Task, range: PlannedRange, today: string): boolean {
  if (!task.due_date) return false;
  const diff = diffCalendarDays(task.due_date, today);
  if (diff === null) return false;
  if (range === 'today') return diff === 0;
  if (range === 'tomorrow') return diff === 1;
  if (range === 'this-week') return diff >= 0 && diff <= 6;
  if (range === 'this-month') return diff >= 0 && diff <= 29;
  if (range === 'later') return diff >= 30;
  return false;
}

export function DateFilterPage() {
  const { filter = 'all' } = useParams<{ filter: string }>();
  const location = useLocation();
  const navigate = useNavigate();
  const config = filterConfig[filter] || filterConfig.all;
  const planned = isPlannedRange(filter);
  const navStatusFilter = (location.state as { statusFilter?: TaskStatusFilter } | null)?.statusFilter;

  const today = todayISO();
  const defaultRangeDate = useMemo(() => {
    if (!planned) return undefined;
    return format(addDays(new Date(`${today}T00:00:00`), config.fromOffset), 'yyyy-MM-dd');
  }, [planned, today, config.fromOffset]);

  // 计划页拉取完整任务集（含子任务）以单次查询同时驱动：
  // 当前范围、各分段未完成计数、顶部逾期收容区、7天负荷条与今日同步提示
  const { data: tasks, isLoading, isError } = useTasks({ include_children: true });

  const sortMode = useUIStore((s) => s.sortMode);
  const setSortMode = useUIStore((s) => s.setSortMode);
  const taskViewMode = useUIStore((s) => s.taskViewMode);
  const setTaskViewMode = useUIStore((s) => s.setTaskViewMode);
  const organizeMode = useUIStore((s) => s.organizeMode);
  const enterOrganizeMode = useUIStore((s) => s.enterOrganizeMode);
  const exitOrganizeMode = useUIStore((s) => s.exitOrganizeMode);
  const setLastPlannedRange = useUIStore((s) => s.setLastPlannedRange);
  const showNewTask = useUIStore((s) => s.showQuickAdd);
  const setShowNewTask = useUIStore((s) => s.setShowQuickAdd);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const toggleMyDay = useToggleMyDay();
  const updateTask = useUpdateTask();
  const [subtaskBarState, setSubtaskBarState] = useState<{ range: string; open: boolean }>({ range: '', open: false });
  const dueSubtasksOpen = subtaskBarState.range === filter ? subtaskBarState.open : false;
  const setDueSubtasksOpen = (open: boolean) => setSubtaskBarState({ range: filter, open });

  // 切换计划范围时自动派生清零单日聚焦（避免 effect 内 setState）
  const [focusState, setFocusState] = useState<{ range: string; day: string | null }>({
    range: '',
    day: null,
  });
  const focusedDay = focusState.range === filter ? focusState.day : null;
  const setFocusedDay = (day: string | null) => setFocusState({ range: filter, day });

  const sortedAll = useMemo(() => sortTasks(tasks || [], sortMode), [tasks, sortMode]);
  const allTopLevel = useMemo(() => nestChildren(sortedAll), [sortedAll]);

  // 计划页的逾期任务集合（未完成且未放弃，截止日早于今天）
  const overdueTasks = useMemo(() => {
    if (!planned) return [];
    return allTopLevel
      .filter((t) => !t.is_completed && !t.is_abandoned && !!t.due_date && t.due_date.slice(0, 10) < today)
      .sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''));
  }, [planned, allTopLevel, today]);

  // 计划各范围未完成计数（为分段控件提供信息气味）
  const rangeCounts = useMemo(() => {
    const counts: Record<PlannedRange, number> = {
      today: 0,
      tomorrow: 0,
      'this-week': 0,
      'this-month': 0,
      later: 0,
    };
    if (!planned) return counts;
    for (const t of allTopLevel) {
      if (t.is_completed || t.is_abandoned || !t.due_date) continue;
      for (const r of PLANNED_RANGES) {
        if (matchesPlannedRange(t, r, today)) counts[r] += 1;
      }
    }
    return counts;
  }, [planned, allTopLevel, today]);

  // 当前页范围内的顶层任务
  const topLevel = useMemo(() => {
    if (!planned) return allTopLevel;
    return allTopLevel.filter((t) => matchesPlannedRange(t, filter, today));
  }, [planned, filter, allTopLevel, today]);

  // 本时段到期（或「今天」页同时含已逾期）且所属主任务不在本时段的活跃子任务
  const parentById = useMemo(
    () => new Map(allTopLevel.map((t) => [t.id, t])),
    [allTopLevel],
  );
  const plannedDueSubtasks = useMemo(() => {
    if (!planned || !tasks?.length) return [];
    const visibleParentIds = new Set(topLevel.map((t) => t.id));
    return tasks
      .filter((t) => {
        if (!t.parent_task_id || t.is_completed || t.is_abandoned || t.is_suspended || t.is_archived || !t.due_date) {
          return false;
        }
        if (visibleParentIds.has(t.parent_task_id)) return false;
        const parent = parentById.get(t.parent_task_id);
        if (parent && (parent.is_abandoned || parent.is_archived)) return false;
        if (focusedDay) return t.due_date.slice(0, 10) === focusedDay;
        if (filter === 'today') return t.due_date.slice(0, 10) <= today;
        return matchesPlannedRange(t, filter, today);
      })
      .sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''));
  }, [planned, tasks, topLevel, parentById, focusedDay, filter, today]);

  // 允许点击顶部「逾期」收容区及「到期子任务」条里的任务打开详情侧栏，不被状态筛选钩子误清空
  const extraDetailIds = useMemo(() => {
    if (!planned || (overdueTasks.length === 0 && plannedDueSubtasks.length === 0)) return undefined;
    const ids = new Set<string>();
    for (const t of overdueTasks) ids.add(t.id);
    for (const s of plannedDueSubtasks) {
      ids.add(s.id);
      if (s.parent_task_id) ids.add(s.parent_task_id);
    }
    return ids;
  }, [planned, overdueTasks, plannedDueSubtasks]);

  const { filteredTasks, statusCounts, statusFilter, setStatusFilter } =
    useDesktopTaskStatusFilter(topLevel, {
      today,
      scope: planned ? 'planned' : 'all',
      overrideFilter: navStatusFilter,
      overrideKey: location.key,
      extraDetailTaskIds: extraDetailIds,
    });

  // 若用户在 7 天负荷条点击聚焦某一天，仅筛选展示该日
  const visibleTasks = useMemo(() => {
    if (!planned || !focusedDay) return filteredTasks;
    return filteredTasks.filter((t) => t.due_date?.slice(0, 10) === focusedDay);
  }, [planned, focusedDay, filteredTasks]);

  // 「计划 › 今天」与「我的一天」的桥梁：未加入我的一天的今日到期活跃任务（排除已完成/已挂起/已放弃）
  const unsyncedTodayTasks = useMemo(() => {
    if (filter !== 'today') return [];
    return topLevel.filter(
      (t) => !t.is_completed && !t.is_suspended && !t.is_abandoned && t.my_day_date !== today,
    );
  }, [filter, topLevel, today]);

  const unsyncedTodayTooltip = useMemo(() => {
    if (unsyncedTodayTasks.length === 0) return undefined;
    const preview = unsyncedTodayTasks.slice(0, 6).map((t) => `· ${t.title}`).join('\n');
    const rest = unsyncedTodayTasks.length - 6;
    return rest > 0 ? `将同步以下任务：\n${preview}\n…等共 ${unsyncedTodayTasks.length} 项` : `将同步以下任务：\n${preview}`;
  }, [unsyncedTodayTasks]);

  const { scrollRef, scrolled, onScroll } = useScrollShadow();

  // 侧边栏的“计划”记住本次会话里最后查看的范围
  useEffect(() => {
    if (isPlannedRange(filter)) setLastPlannedRange(filter);
  }, [filter, setLastPlannedRange]);

  if (isLoading) return <PageStateWrapper><LoadingSkeleton count={5} /></PageStateWrapper>;
  if (isError) {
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

  if (organizeMode) {
    return (
      <OrganizeWorkspace
        contextLabel={planned ? '计划' : config.label}
        onExit={exitOrganizeMode}
      />
    );
  }

  const isList = taskViewMode === 'list';
  const isFlow = isFlowTaskView(taskViewMode);
  const maxWidthClass = isList ? 'max-w-[920px]' : undefined;
  const effectiveDueDate = focusedDay ?? defaultRangeDate;
  const createDefaults = effectiveDueDate ? { due_date: effectiveDueDate } : undefined;

  const emptyOrFilteredState = (
    <>
      {topLevel.length > 0 && visibleTasks.length === 0 && statusFilter !== 'all' && (
        <FilteredTaskEmptyState filter={statusFilter} onShowAll={() => setStatusFilter('all')} />
      )}
      {topLevel.length === 0 && !showNewTask && (
        <EmptyState
          icon={<Inbox size={36} />}
          title="此时间段暂无任务"
          description="点击右上角新建任务按钮添加"
        />
      )}
    </>
  );

  const headerChrome = (
    <>
      <div>
        <PageTitle
          title={planned ? '计划' : config.label}
          taskCount={topLevel.length}
          statusCounts={statusCounts}
          statusFilter={statusFilter}
          onStatusFilterChange={setStatusFilter}
          sortMode={sortMode}
          onSortChange={setSortMode}
          onNewTask={() => setShowNewTask(true)}
          organizeMode={organizeMode}
          onToggleOrganize={enterOrganizeMode}
          taskViewMode={taskViewMode}
          onViewChange={setTaskViewMode}
        />
        {planned && (
          <p className="text-[12px] text-[var(--ink-tertiary)] mt-1">
            按截止日期排期 · 拖拽任务至日期条或日期分组即可改期
          </p>
        )}
      </div>

      {/* 计划的日期范围：带各分段未完成计数徽标 */}
      {planned && (
        <div className="mt-3.5 inline-flex items-center gap-0.5 bg-[var(--surface-recessed)] rounded-lg p-0.5">
          {PLANNED_RANGES.map((range) => (
            <button
              key={range}
              type="button"
              onClick={() => navigate(`/date/${range}`)}
              aria-pressed={range === filter}
              data-testid={`planned-range-${range}`}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-1 text-[12px] rounded-md transition-colors cursor-pointer',
                range === filter
                  ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] font-medium shadow-xs'
                  : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
              )}
            >
              <span>{filterConfig[range].label}</span>
              {rangeCounts[range] > 0 && (
                <span className="text-[11px] tabular-nums opacity-70">
                  {rangeCounts[range]}
                </span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* 「计划 › 今天」与「我的一天」一键同步条 */}
      {unsyncedTodayTasks.length > 0 && (
        <div
          title={unsyncedTodayTooltip}
          className="mt-3 rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50 px-3.5 py-2 flex items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2 text-[12px] text-[var(--ink-secondary)]">
            <Sun size={13.5} className="text-[var(--accent-ink)] shrink-0" />
            <span className="tabular-nums">
              有 <strong className="text-[var(--ink-primary)]">{unsyncedTodayTasks.length}</strong> 项今日到期任务尚未加入「我的一天」
            </span>
          </div>
          <button
            type="button"
            title={unsyncedTodayTooltip}
            onClick={() => {
              const batch = [...unsyncedTodayTasks];
              batch.forEach((t) => toggleMyDay(t, true));
              toast.success(
                () => (
                  <span>
                    已将 {batch.length} 项任务同步到「我的一天」&middot;{' '}
                    <button
                      type="button"
                      onClick={() => {
                        batch.forEach((t) => toggleMyDay(t, false));
                        toast.dismiss();
                      }}
                      className="font-semibold underline underline-offset-2 px-1 text-xs cursor-pointer"
                    >
                      撤销
                    </button>
                  </span>
                ),
                { duration: 6000 },
              );
            }}
            className="shrink-0 px-2.5 py-1 rounded-md text-[11.5px] font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)] hover:opacity-85 transition-opacity cursor-pointer"
          >
            一键同步到我的一天
          </button>
        </div>
      )}

      {/* 轻量折叠条：所属主任务不在本时段但子任务在本时段到期 / 逾期 */}
      {planned && plannedDueSubtasks.length > 0 && (
        <div className="mt-2.5 rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/45 overflow-hidden">
          <button
            type="button"
            onClick={() => setDueSubtasksOpen(!dueSubtasksOpen)}
            aria-expanded={dueSubtasksOpen}
            className="w-full px-3.5 py-2 flex items-center justify-between gap-3 text-[12px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)]/60 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0">
              <CornerDownRight size={13} className="text-[var(--accent-ink)] shrink-0" />
              <span className="truncate tabular-nums">
                {focusedDay ? '该日另有 ' : filter === 'today' ? '另有 ' : '本时段另有 '}
                <strong className="text-[var(--ink-primary)]">{plannedDueSubtasks.length}</strong>
                {focusedDay ? ' 项到期子任务' : filter === 'today' ? ' 项今日到期或已逾期子任务' : ' 项到期子任务'}
              </span>
            </span>
            <span className="inline-flex items-center gap-0.5 text-[11.5px] text-[var(--ink-tertiary)] shrink-0">
              {dueSubtasksOpen ? '收起' : '展开'}
              {dueSubtasksOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
            </span>
          </button>
          {dueSubtasksOpen && (
            <div className="px-2.5 pb-2 border-t border-[var(--line-hairline)] divide-y divide-[var(--line-subtask)]">
              {plannedDueSubtasks.map((sub) => {
                const subOverdue = isOverdue(sub.due_date);
                const parentTitle = sub.parent_task_id ? parentById.get(sub.parent_task_id)?.title : undefined;
                return (
                  <div key={sub.id} className="flex items-center gap-2 px-1.5 py-1.5 text-[12.5px]">
                    <button
                      type="button"
                      aria-label={`标记子任务完成 "${sub.title}"`}
                      onClick={() => updateTask.mutate({ id: sub.id, is_completed: true })}
                      className={cn(
                        'w-[15px] h-[15px] rounded-full border-[1.5px] shrink-0 transition-colors cursor-pointer',
                        subOverdue
                          ? 'border-[var(--signal-danger)] bg-[var(--overdue-check-bg)]'
                          : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
                      )}
                    />
                    <button
                      type="button"
                      onClick={() => setSelectedTaskId(sub.id)}
                      className="flex-1 min-w-0 text-left truncate text-[var(--ink-primary)] hover:underline underline-offset-2 cursor-pointer"
                    >
                      {sub.title}
                    </button>
                    {parentTitle && sub.parent_task_id && (
                      <button
                        type="button"
                        onClick={() => setSelectedTaskId(sub.parent_task_id!)}
                        title={`打开所属主任务：${parentTitle}`}
                        className="shrink-0 max-w-[140px] truncate px-1.5 py-px rounded text-[11px] bg-[var(--chip-surface)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] cursor-pointer"
                      >
                        {parentTitle}
                      </button>
                    )}
                    {sub.due_date && (
                      <span
                        className={cn(
                          'shrink-0 text-[11px] tabular-nums',
                          subOverdue
                            ? 'px-1.5 py-0.5 rounded bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] font-medium'
                            : 'text-[var(--ink-tertiary)]',
                        )}
                      >
                        {formatDate(sub.due_date)}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {showNewTask && (
        <div className="mt-3">
          <TaskQuickAdd
            defaultDueDate={effectiveDueDate}
            onCreated={() => setShowNewTask(false)}
            onCancel={() => setShowNewTask(false)}
          />
        </div>
      )}
    </>
  );

  if (planned) {
    return (
      <PlannedWorkspace
        range={filter}
        today={today}
        allTasks={allTopLevel}
        overdueTasks={overdueTasks}
        filteredTasks={visibleTasks}
        focusedDay={focusedDay}
        onFocusedDayChange={setFocusedDay}
        showGroupedList={isList}
        isFlowView={isFlow}
        maxWidthClass={maxWidthClass}
        headerChrome={headerChrome}
        fallbackBody={
          isList ? (
            emptyOrFilteredState
          ) : (
            <>
              {visibleTasks.length > 0 && (
                <TaskViewBody
                  mode={taskViewMode}
                  tasks={visibleTasks}
                  topLevel={topLevel}
                  createDefaults={createDefaults}
                />
              )}
              {emptyOrFilteredState}
            </>
          )
        }
      />
    );
  }

  const allTasksBody = (
    <>
      {filteredTasks.length > 0 && (
        <TaskViewBody
          mode={taskViewMode}
          tasks={filteredTasks}
          topLevel={topLevel}
          createDefaults={createDefaults}
        />
      )}
      {emptyOrFilteredState}
    </>
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageChrome scrolled={isFlow && scrolled} maxWidthClass={maxWidthClass} className="pb-3">
        {headerChrome}
      </PageChrome>

      {isFlow ? (
        <PageScrollViewport
          scrollRef={scrollRef}
          onScroll={onScroll}
          maxWidthClass={maxWidthClass}
          className="pt-2 pb-8"
        >
          {allTasksBody}
        </PageScrollViewport>
      ) : (
        <PageCanvasBody className="pt-1">
          {allTasksBody}
        </PageCanvasBody>
      )}
    </div>
  );
}
