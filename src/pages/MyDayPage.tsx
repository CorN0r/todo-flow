import { useMemo, useState } from 'react';
import { todayISO, subDays, format } from '../lib/date';
import { useTasks, useToggleMyDay } from '../hooks/useTasks';
import { useUIStore } from '../stores/uiStore';
import { TaskViewBody } from '../components/tasks/TaskViewBody';
import { OrganizeWorkspace } from '../components/tasks/OrganizeWorkspace';
import { HideMyDayBadgeContext } from '../components/tasks/taskCardContext';
import { isFlowTaskView } from '../lib/taskView';
import { TaskQuickAdd } from '../components/tasks/TaskQuickAdd';
import { LoadingSkeleton } from '../components/shared/LoadingSkeleton';
import { EmptyState } from '../components/shared/EmptyState';
import { PageTitle } from '../components/shared/PageTitle';
import { FilteredTaskEmptyState } from '../components/shared/FilteredTaskEmptyState';
import { Portal } from '../components/shared/Portal';
import { PageCanvasBody, PageChrome, PageScrollViewport, PageStateWrapper } from '../components/layout/PageShell';
import { useScrollShadow } from '../hooks/useScrollState';
import { Sun, AlertTriangle, Plus, Info, ChevronDown, ChevronUp, ChevronRight, Sparkles, PanelRight } from 'lucide-react';
import { sortTasks, nestChildren } from '../lib/sortTasks';
import { buildSuggestions, suggestionReason, SUGGESTION_COLLAPSED_COUNT } from '../lib/myDaySuggestions';
import { MyDayAiPanel } from '../components/myday/MyDayAiPanel';
import { MyDayFocusPlan } from '../components/myday/MyDayFocusPlan';
import { cn } from '../lib/cn';
import { useDesktopTaskStatusFilter } from '../hooks/useDesktopTaskStatusFilter';

const QUOTES = [
  '每一天都是一个新的开始',
  '完成小目标，成就大梦想',
  '专注当下，一件一件来',
  '今天的一小步，明天的一大步',
  '不积跬步，无以至千里',
  '把重要的事放在第一位',
  '你今天的选择，决定明天的你',
  '坚持比完美更重要',
  '做好今天的事，明天自有安排',
  '成功就是把简单的事重复做',
];

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function dailyQuote(now: Date) {
  const idx = (now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate()) % QUOTES.length;
  return QUOTES[idx];
}

function formatFriendlyDate(now: Date) {
  return `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[now.getDay()]}`;
}

export function MyDayPage() {
  const now = new Date();
  const today = todayISO();
  // 使用本地日期计算昨天，修复凌晨 00:00–08:00 (UTC+8) toISOString() 偏移到前天的时区 Bug
  const yesterday = format(subDays(now, 1), 'yyyy-MM-dd');
  const { data: tasks, isLoading, isError } = useTasks({ my_day_date: today, include_children: true });
  const { data: yesterdayTasks } = useTasks({ my_day_date: yesterday, is_completed: false, include_children: true });
  const { data: suggestions } = useTasks({ is_completed: false, due_date_to: today, include_children: false });
  const toggleMyDay = useToggleMyDay();

  const sortMode = useUIStore((s) => s.sortMode);
  const setSortMode = useUIStore((s) => s.setSortMode);
  const taskViewMode = useUIStore((s) => s.taskViewMode);
  const setTaskViewMode = useUIStore((s) => s.setTaskViewMode);
  const organizeMode = useUIStore((s) => s.organizeMode);
  const enterOrganizeMode = useUIStore((s) => s.enterOrganizeMode);
  const exitOrganizeMode = useUIStore((s) => s.exitOrganizeMode);
  const showNewTask = useUIStore((s) => s.showQuickAdd);
  const setShowNewTask = useUIStore((s) => s.setShowQuickAdd);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);

  const [expandSuggestions, setExpandSuggestions] = useState(false);
  // 方向 2：顶部统一规划栏 —— 今日有任务时默认折叠成 1 行轻胶囊，今日为空时自动展开；用户手动切换后以用户意愿为准
  const [planOpenOverride, setPlanOpenOverride] = useState<boolean | null>(null);
  const [planTabOverride, setPlanTabOverride] = useState<'yesterday' | 'rule' | 'ai' | null>(null);
  const [ruleTipPos, setRuleTipPos] = useState<{ top: number; left: number } | null>(null);
  const [dismissedIds, setDismissedIds] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(sessionStorage.getItem('myday-dismissed') || '[]')); } catch { return new Set(); }
  });
  const addDismissed = (id: string) => {
    setDismissedIds((prev) => {
      const next = new Set([...prev, id]);
      sessionStorage.setItem('myday-dismissed', JSON.stringify([...next]));
      return next;
    });
  };
  const clearDismissed = () => {
    setDismissedIds(new Set());
    sessionStorage.removeItem('myday-dismissed');
  };

  const sorted = useMemo(() => sortTasks(tasks || [], sortMode), [tasks, sortMode]);
  const topLevel = useMemo(() => nestChildren(sorted), [sorted]);

  const myDayIds = useMemo(() => new Set(tasks?.map((t) => t.id) || []), [tasks]);
  const yesterdayList = useMemo(
    () => (yesterdayTasks || []).filter((t) => !myDayIds.has(t.id) && !t.parent_task_id),
    [yesterdayTasks, myDayIds],
  );
  const yesterdayIds = useMemo(() => new Set(yesterdayList.map((t) => t.id)), [yesterdayList]);
  // 规则推荐自动排除昨日未完成，消除同一任务在两个区块重复展示的问题
  const suggestionList = useMemo(
    () => buildSuggestions(suggestions || [], myDayIds, dismissedIds, yesterdayIds),
    [suggestions, myDayIds, dismissedIds, yesterdayIds],
  );
  // 允许在规划区直接点击候选任务打开详情侧栏，不被状态筛选钩子误清空
  const planningTaskIds = useMemo(() => {
    const ids = new Set<string>();
    yesterdayList.forEach((t) => ids.add(t.id));
    suggestionList.forEach((t) => ids.add(t.id));
    return ids;
  }, [yesterdayList, suggestionList]);
  const { filteredTasks, statusCounts, statusFilter, setStatusFilter } = useDesktopTaskStatusFilter(
    topLevel,
    {
      today,
      scope: 'myday',
      extraDetailTaskIds: planningTaskIds,
    },
  );
  const visibleSuggestions = expandSuggestions ? suggestionList : suggestionList.slice(0, SUGGESTION_COLLAPSED_COUNT);

  const planOpen = planOpenOverride ?? (topLevel.length === 0);
  const activePlanTab: 'yesterday' | 'rule' | 'ai' =
    planTabOverride === 'yesterday' && yesterdayList.length === 0
      ? 'rule'
      : planTabOverride ?? (yesterdayList.length > 0 ? 'yesterday' : 'rule');

  const filteredIds = new Set(filteredTasks.map((t) => t.id));
  const hiddenTaskIds = useMemo(
    () => new Set(topLevel.filter((t) => !filteredIds.has(t.id)).map((t) => t.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [topLevel, statusFilter],
  );

  const { scrollRef, scrolled, onScroll } = useScrollShadow();

  const addToMyDay = (task: { id: string; due_date?: string | null }) => toggleMyDay(task, true);
  const addAllToMyDay = (list: { id: string; due_date?: string | null }[]) => list.forEach((t) => toggleMyDay(t, true));

  if (isLoading) return <PageStateWrapper><LoadingSkeleton count={5} /></PageStateWrapper>;
  if (isError) return <PageStateWrapper><EmptyState icon={<AlertTriangle size={36} />} title="加载失败" description="请检查数据库连接后重试" /></PageStateWrapper>;

  if (organizeMode) {
    return (
      <OrganizeWorkspace
        contextLabel="我的一天"
        onExit={exitOrganizeMode}
      />
    );
  }

  const isList = taskViewMode === 'list';
  const isFlow = isFlowTaskView(taskViewMode);
  const maxWidthClass = isList ? 'max-w-[920px]' : undefined;

  const planningTabsBar = (
    <div className="inline-flex items-center rounded-lg bg-[var(--surface-recessed)] p-0.5 text-[11px] font-medium border border-[var(--line-hairline)]">
      {yesterdayList.length > 0 && (
        <button
          type="button"
          onClick={() => setPlanTabOverride('yesterday')}
          className={cn(
            'px-2 py-0.5 rounded-md transition-colors tabular-nums cursor-pointer',
            activePlanTab === 'yesterday'
              ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs'
              : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
          )}
        >
          昨日未完成 <span className="text-[var(--signal-warning)]">{yesterdayList.length}</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => setPlanTabOverride('rule')}
        className={cn(
          'px-2 py-0.5 rounded-md transition-colors tabular-nums cursor-pointer',
          activePlanTab === 'rule'
            ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs'
            : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
        )}
      >
        规则推荐 {suggestionList.length}
      </button>
      <button
        type="button"
        onClick={() => setPlanTabOverride('ai')}
        aria-pressed={activePlanTab === 'ai'}
        className={cn(
          'inline-flex items-center gap-1 px-2 py-0.5 rounded-md transition-colors cursor-pointer',
          activePlanTab === 'ai'
            ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
            : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
        )}
      >
        <Sparkles size={10.5} />
        AI 建议
      </button>
    </div>
  );

  const ruleInfoIcon = activePlanTab === 'rule' && (
    <span
      className="flex items-center cursor-help text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors"
      onMouseEnter={(e) => {
        const rect = e.currentTarget.getBoundingClientRect();
        setRuleTipPos({ top: rect.bottom + 6, left: rect.left });
      }}
      onMouseLeave={() => setRuleTipPos(null)}
    >
      <Info size={11.5} />
    </span>
  );

  const planningBodyContent = activePlanTab === 'ai' ? (
    <div className="p-2.5">
      <MyDayAiPanel today={today} myDayIds={myDayIds} />
    </div>
  ) : activePlanTab === 'yesterday' ? (
    <div className="px-2 py-1 divide-y divide-[var(--line-hairline)]">
      {yesterdayList.map((task) => (
        <div
          key={task.id}
          className="flex items-center gap-2.5 px-1.5 py-2 text-[12.5px] rounded-md hover:bg-[var(--surface-hover)] transition-colors group"
        >
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--signal-warning)] shrink-0" />
          <button
            type="button"
            onClick={() => setSelectedTaskId(task.id)}
            title="点击查看任务详情"
            className="flex-1 text-left truncate text-[var(--ink-subtask)] group-hover:text-[var(--ink-primary)] hover:underline underline-offset-2 transition-colors cursor-pointer"
          >
            {task.title}
          </button>
          <span className="shrink-0 text-[11px] text-[var(--signal-warning)]">昨日遗留</span>
          <button
            type="button"
            onClick={() => addToMyDay(task)}
            className="shrink-0 inline-flex items-center gap-0.5 text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--chip-surface)] text-[var(--ink-primary)] hover:bg-[var(--surface-active)] transition-colors cursor-pointer"
          >
            <Plus size={11} />加入
          </button>
        </div>
      ))}
    </div>
  ) : (
    <div className="px-2 py-1 divide-y divide-[var(--line-hairline)]">
      {visibleSuggestions.map((task) => {
        const reason = suggestionReason(task, today);
        return (
          <div
            key={task.id}
            className="flex items-center gap-2.5 px-1.5 py-2 text-[12.5px] rounded-md hover:bg-[var(--surface-hover)] transition-colors group"
          >
            <span
              className={cn(
                'w-1.5 h-1.5 rounded-full shrink-0',
                reason.overdue ? 'bg-[var(--signal-danger)]' : 'bg-[var(--signal-warning)]',
              )}
            />
            <button
              type="button"
              onClick={() => setSelectedTaskId(task.id)}
              title="点击查看任务详情"
              className="flex-1 text-left truncate text-[var(--ink-subtask)] group-hover:text-[var(--ink-primary)] hover:underline underline-offset-2 transition-colors cursor-pointer"
            >
              {task.title}
            </button>
            <span
              className={cn(
                'shrink-0 text-[11px] tabular-nums',
                reason.overdue ? 'text-[var(--signal-danger)]' : 'text-[var(--signal-warning)]',
              )}
            >
              {reason.label}
            </span>
            <button
              type="button"
              onClick={() => addToMyDay(task)}
              className="shrink-0 inline-flex items-center gap-0.5 text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--chip-surface)] text-[var(--ink-primary)] hover:bg-[var(--surface-active)] transition-colors cursor-pointer"
            >
              <Plus size={11} />加入
            </button>
            <button
              type="button"
              onClick={() => addDismissed(task.id)}
              className="shrink-0 text-[11px] px-1.5 py-0.5 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              暂不
            </button>
          </div>
        );
      })}
      {suggestionList.length === 0 && (
        <div className="py-3 px-2 text-[11.5px] text-[var(--ink-tertiary)]">
          今天或之前到期的未完成任务会出现在这里；也可以切换到 AI 建议从全部任务中挑选。
        </div>
      )}
    </div>
  );

  const rulePlanningFooter =
    activePlanTab === 'rule' && (suggestionList.length > SUGGESTION_COLLAPSED_COUNT || dismissedIds.size > 0) ? (
      <div className="shrink-0 px-3.5 py-1.5 flex items-center justify-between border-t border-[var(--line-hairline)] bg-[var(--surface-recessed)]/30">
        {suggestionList.length > SUGGESTION_COLLAPSED_COUNT ? (
          <button
            type="button"
            onClick={() => setExpandSuggestions(!expandSuggestions)}
            className="flex items-center gap-0.5 text-[11px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
          >
            {expandSuggestions ? '收起列表' : `展开其余 ${suggestionList.length - SUGGESTION_COLLAPSED_COUNT} 项`}
            {expandSuggestions ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          </button>
        ) : (
          <span />
        )}
        {dismissedIds.size > 0 && (
          <button
            type="button"
            onClick={clearDismissed}
            className="text-[11px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors tabular-nums cursor-pointer"
          >
            重新推荐 &middot; {dismissedIds.size} 项
          </button>
        )}
      </div>
    ) : null;

  const collapsedPlanBar = (
    <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40 hover:border-[var(--line-subtle)] px-3 py-2 flex items-center gap-2 transition-colors">
      <button
        type="button"
        onClick={() => setPlanOpenOverride(true)}
        aria-label="展开建议区块"
        className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer group"
      >
        <ChevronRight size={13} className="text-[var(--ink-tertiary)] group-hover:text-[var(--ink-primary)] shrink-0 transition-colors" />
        <span className="text-[12px] font-medium text-[var(--ink-secondary)] group-hover:text-[var(--ink-primary)] transition-colors shrink-0">
          今日规划
        </span>
        <span className="flex items-center gap-1.5 text-[11px] tabular-nums flex-wrap">
          {yesterdayList.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-md font-medium bg-[var(--signal-warning-soft)] text-[var(--signal-warning)]">
              昨日未完成 · {yesterdayList.length}
            </span>
          )}
          <span className="px-1.5 py-0.5 rounded-md bg-[var(--chip-surface)] text-[var(--ink-secondary)]">
            建议 · {suggestionList.length}
          </span>
        </span>
      </button>
      <button
        type="button"
        onClick={() => {
          setPlanTabOverride('ai');
          setPlanOpenOverride(true);
        }}
        className="shrink-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)] hover:opacity-90 transition-opacity cursor-pointer"
      >
        <Sparkles size={11} />
        AI 规划
      </button>
    </div>
  );

  const taskViewContent = (
    <HideMyDayBadgeContext.Provider value={true}>
      {filteredTasks.length > 0 && (
        <TaskViewBody
          mode={taskViewMode}
          tasks={filteredTasks}
          topLevel={topLevel}
          createDefaults={{ my_day_date: today, due_date: today }}
        />
      )}
      {topLevel.length > 0 && filteredTasks.length === 0 && statusFilter !== 'all' && (
        <FilteredTaskEmptyState filter={statusFilter} onShowAll={() => setStatusFilter('all')} />
      )}
      {topLevel.length === 0 && !showNewTask && (
        <EmptyState
          icon={<Sun size={36} />}
          title="今天没有任务"
          description='从上方今日规划挑选任务加入，或点击右上角新建任务'
        />
      )}
    </HideMyDayBadgeContext.Provider>
  );

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageChrome scrolled={isFlow && scrolled} maxWidthClass={maxWidthClass} className="pb-3">
        <PageTitle
          title="我的一天"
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
        <div className="flex items-center justify-between gap-3 flex-wrap mt-1">
          <p className="text-[12px] text-[var(--ink-tertiary)] tabular-nums">
            <span>{formatFriendlyDate(now)}</span>
            <span className="mx-2 text-[var(--line-strong)]">·</span>
            <span>{dailyQuote(now)}</span>
          </p>

          {/* 多栏画布模式（看板/四象限/一体式）：规划抽屉开关常驻顶栏，类似日历「待排期」抽屉，零挤压下方画布 */}
          {!isFlow && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPlanOpenOverride(!planOpen)}
                aria-label={planOpen ? '收起建议区块' : '展开建议区块'}
                aria-pressed={planOpen}
                className={cn(
                  'h-[26px] inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer tabular-nums',
                  planOpen
                    ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] border-[var(--line-strong)]'
                    : 'bg-[var(--surface-elevated)] text-[var(--ink-secondary)] border-[var(--line-hairline)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <PanelRight size={12} />
                <span>今日规划</span>
                {yesterdayList.length > 0 && (
                  <span className="text-[10.5px] text-[var(--signal-warning)]">昨日 · {yesterdayList.length}</span>
                )}
                <span className="text-[10.5px] opacity-75">建议 · {suggestionList.length}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlanTabOverride('ai');
                  setPlanOpenOverride(true);
                }}
                className="h-[26px] inline-flex items-center gap-1 px-2 rounded-lg text-[11px] font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)] hover:opacity-90 transition-opacity cursor-pointer"
              >
                <Sparkles size={11} />
                AI 规划
              </button>
            </div>
          )}
        </div>

        {showNewTask && (
          <div className="mt-3">
            <TaskQuickAdd
              defaultDueDate={today}
              defaultMyDay={today}
              onCreated={() => setShowNewTask(false)}
              onCancel={() => setShowNewTask(false)}
            />
          </div>
        )}
      </PageChrome>

      {isFlow ? (
        /* 列表 / 便签墙：单一窗口右缘滚动视口，零多层嵌套滚动 */
        <PageScrollViewport
          scrollRef={scrollRef}
          onScroll={onScroll}
          maxWidthClass={maxWidthClass}
          className="pt-2 pb-8"
        >
          {/* ── 顶部统一「今日规划」区（合并昨日未完成 / 规则推荐 / AI 建议） ── */}
          <div className="mb-4">
            {!planOpen ? (
              collapsedPlanBar
            ) : (
              <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40 overflow-hidden">
                <div className="px-3.5 py-2 flex items-center gap-2 flex-wrap border-b border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50">
                  <button
                    type="button"
                    onClick={() => setPlanOpenOverride(false)}
                    aria-label="收起建议区块"
                    className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer shrink-0"
                  >
                    <ChevronRight size={13} className="rotate-90 text-[var(--ink-tertiary)]" />
                    <span>今日规划</span>
                  </button>

                  {planningTabsBar}
                  {ruleInfoIcon}

                  <div className="flex-1" />

                  {activePlanTab === 'yesterday' && yesterdayList.length > 0 && (
                    <button
                      type="button"
                      onClick={() => addAllToMyDay(yesterdayList)}
                      className="text-[11px] px-2 py-0.5 rounded-md text-[var(--ink-primary)] bg-[var(--surface-elevated)] border border-[var(--line-subtle)] hover:bg-[var(--surface-hover)] transition-colors font-medium cursor-pointer"
                    >
                      全部加入今天
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setPlanOpenOverride(false)}
                    className="text-[11px] px-1.5 py-0.5 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                  >
                    收起
                  </button>
                </div>

                {planningBodyContent}
                {rulePlanningFooter}
              </div>
            )}
          </div>

          {/* 今日重点:AI 采纳的本机结果,独立于建议模式展示 */}
          <MyDayFocusPlan today={today} hiddenTaskIds={hiddenTaskIds} />

          {/* 当上方规划卡片展开且今日已有任务时，给出清晰分段标题划清主次 */}
          {planOpen && filteredTasks.length > 0 && (
            <div className="flex items-center gap-2 mb-2 px-0.5">
              <span className="text-[11.5px] font-medium tracking-wide text-[var(--ink-tertiary)] tabular-nums">
                今日清单 &middot; {filteredTasks.length}
              </span>
            </div>
          )}

          {taskViewContent}
        </PageScrollViewport>
      ) : (
        /* 看板 / 四象限 / 一体式：画布占满全部剩余高度 + 右侧独立「今日规划抽屉」侧栏（零垂直挤压、零双层滚动） */
        <PageCanvasBody className="pt-1.5">
          <div className="shrink-0">
            <MyDayFocusPlan today={today} hiddenTaskIds={hiddenTaskIds} />
          </div>
          <div className="flex-1 min-h-0 flex gap-4 overflow-hidden">
            <div className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden">
              {taskViewContent}
            </div>

            {planOpen && (
              <aside
                aria-label="今日规划抽屉"
                className="w-[348px] shrink-0 rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] flex flex-col overflow-hidden mb-4"
              >
                <div className="shrink-0 px-3 py-2.5 border-b border-[var(--line-hairline)] space-y-2 bg-[var(--surface-recessed)]/45">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[12.5px] font-semibold text-[var(--ink-primary)]">今日规划</span>
                      {ruleInfoIcon}
                    </div>
                    <div className="flex items-center gap-1">
                      {activePlanTab === 'yesterday' && yesterdayList.length > 0 && (
                        <button
                          type="button"
                          onClick={() => addAllToMyDay(yesterdayList)}
                          className="text-[11px] px-2 py-0.5 rounded-md text-[var(--ink-primary)] bg-[var(--surface-elevated)] border border-[var(--line-subtle)] hover:bg-[var(--surface-hover)] transition-colors font-medium cursor-pointer"
                        >
                          全部加入今天
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setPlanOpenOverride(false)}
                        className="text-[11px] px-1.5 py-0.5 rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
                      >
                        收起
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center">{planningTabsBar}</div>
                </div>

                <div className="flex-1 min-h-0 overflow-y-auto scroll-panel">
                  {planningBodyContent}
                </div>
                {rulePlanningFooter}
              </aside>
            )}
          </div>
        </PageCanvasBody>
      )}

      {ruleTipPos && (
        <Portal>
          <div
            className="fixed z-50 px-2.5 py-1.5 rounded-lg text-[11px] popover-surface border border-[var(--line-subtle)] text-[var(--ink-primary)] shadow-[var(--popover-shadow)] whitespace-nowrap pointer-events-none"
            style={{ top: ruleTipPos.top, left: ruleTipPos.left }}
          >
            推荐规则：今天或之前到期、未完成的任务，按优先级排序
          </div>
        </Portal>
      )}
    </div>
  );
}
