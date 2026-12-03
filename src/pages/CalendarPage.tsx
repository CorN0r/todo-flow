import { useEffect, useMemo, useRef, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  EyeOff,
  Repeat,
  PanelRight,
  SlidersHorizontal,
  Check,
  Calendar,
  CornerDownRight,
} from 'lucide-react';
import { useCalendarStore, type ViewMode } from '../stores/calendarStore';
import { useUIStore } from '../stores/uiStore';
import { useTasks } from '../hooks/useTasks';
import { useTags } from '../hooks/useTags';
import { MonthView } from '../components/calendar/MonthView';
import { WeekView } from '../components/calendar/WeekView';
import { DayView } from '../components/calendar/DayView';
import { TaskQuickAdd } from '../components/tasks/TaskQuickAdd';
import { Portal } from '../components/shared/Portal';
import { PageChrome } from '../components/layout/PageShell';
import { menuSurface } from '../components/workspace/popupSurface';
import { flattenTags } from '../lib/tagTree';
import { startOfWeek, endOfWeek, format, todayISO } from '../lib/date';
import { cn } from '../lib/cn';

const WEEKDAYS_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function parseRouteViewMode(pathname: string): ViewMode {
  const last = pathname.split('/').filter(Boolean).pop();
  if (last === 'week' || last === 'day' || last === 'month') return last;
  return 'month';
}

function formatHeaderTitle(currentDate: Date, viewMode: ViewMode, weekStartsOn: 0 | 1): string {
  if (viewMode === 'month') {
    return `${currentDate.getFullYear()}年${currentDate.getMonth() + 1}月`;
  }
  if (viewMode === 'week') {
    const ws = startOfWeek(currentDate, { weekStartsOn });
    const we = endOfWeek(currentDate, { weekStartsOn });
    if (ws.getFullYear() !== we.getFullYear()) {
      return `${ws.getFullYear()}年${ws.getMonth() + 1}月${ws.getDate()}日 – ${we.getFullYear()}年${we.getMonth() + 1}月${we.getDate()}日`;
    }
    return `${ws.getMonth() + 1}月${ws.getDate()}日 – ${we.getMonth() + 1}月${we.getDate()}日`;
  }
  return `${currentDate.getFullYear()}年${currentDate.getMonth() + 1}月${currentDate.getDate()}日 · ${WEEKDAYS_CN[currentDate.getDay()]}`;
}

export function CalendarPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const {
    currentDate,
    weekStartsOn,
    hideCompleted,
    showGhosts,
    showSubtasks,
    backlogOpen,
    tagFilterId,
    goNext,
    goPrev,
    goToday,
    setViewMode,
    toggleWeekStartsOn,
    toggleHideCompleted,
    toggleShowGhosts,
    toggleShowSubtasks,
    toggleBacklogOpen,
    setTagFilterId,
  } = useCalendarStore();

  const showQuickAdd = useUIStore((s) => s.showQuickAdd);
  const setShowQuickAdd = useUIStore((s) => s.setShowQuickAdd);

  const viewMode = parseRouteViewMode(location.pathname);

  // 拉取一次未完成根任务：同时驱动「待排期抽屉」与跨月周期任务的「重复虚影」
  const { data: activeTasks = [] } = useTasks({ is_completed: false, include_children: false });
  const { data: tagTree } = useTags();
  const flatTags = useMemo(() => flattenTags(tagTree), [tagTree]);
  const activeTag = useMemo(
    () => (tagFilterId ? flatTags.find((t) => t.id === tagFilterId) ?? null : null),
    [flatTags, tagFilterId],
  );

  const [displayMenuOpen, setDisplayMenuOpen] = useState(false);
  const [displayMenuPos, setDisplayMenuPos] = useState({ top: 0, left: 0 });
  const displayBtnRef = useRef<HTMLButtonElement>(null);

  const today = todayISO();
  const backlogCount = useMemo(() => {
    let count = 0;
    for (const t of activeTasks) {
      if (t.parent_task_id || t.is_completed || t.is_abandoned || t.is_archived) continue;
      if (tagFilterId && !t.tag_ids.includes(tagFilterId)) continue;
      if (!t.due_date || t.due_date.slice(0, 10) < today) count += 1;
    }
    return count;
  }, [activeTasks, tagFilterId, today]);

  // 键盘导航：←/→ 切周期，T 回今天，M/W/D 切视图
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev(viewMode);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goNext(viewMode);
      } else if (e.key === 't' || e.key === 'T') {
        e.preventDefault();
        goToday();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setViewMode('month');
        navigate('/calendar/month');
      } else if (e.key === 'w' || e.key === 'W') {
        e.preventDefault();
        setViewMode('week');
        navigate('/calendar/week');
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        setViewMode('day');
        navigate('/calendar/day');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, goToday, navigate, setViewMode, viewMode]);

  const stepUnit = viewMode === 'month' ? '月' : viewMode === 'week' ? '周' : '天';
  const defaultQuickAddDate = format(currentDate, 'yyyy-MM-dd');
  const hasActiveFilter = hideCompleted || !!activeTag;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageChrome className="pb-3">
        <div className="flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-3">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)] tabular-nums leading-tight whitespace-nowrap">
            {formatHeaderTitle(currentDate, viewMode, weekStartsOn)}
          </h1>

          <div className="flex items-center rounded-lg border border-[var(--line-hairline)] bg-[var(--surface-elevated)] overflow-hidden">
            <button
              type="button"
              onClick={() => goPrev(viewMode)}
              title={`上一${stepUnit} (←)`}
              aria-label={`上一${stepUnit}`}
              className="p-1.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              onClick={goToday}
              title="回到今天 (T)"
              className="text-[12px] font-medium px-2.5 py-1 border-x border-[var(--line-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              今天
            </button>
            <button
              type="button"
              onClick={() => goNext(viewMode)}
              title={`下一${stepUnit} (→)`}
              aria-label={`下一${stepUnit}`}
              className="p-1.5 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <ChevronRight size={15} />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <button
            ref={displayBtnRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={displayMenuOpen}
            onClick={() => {
              const rect = displayBtnRef.current?.getBoundingClientRect();
              if (rect) {
                setDisplayMenuPos({
                  top: rect.bottom + 6,
                  left: Math.max(8, Math.min(rect.right - 228, window.innerWidth - 236)),
                });
              }
              setDisplayMenuOpen((v) => !v);
            }}
            className={cn(
              'h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] font-medium border transition-colors cursor-pointer',
              hasActiveFilter
                ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)] border-[var(--accent-ink)]/30'
                : 'bg-[var(--surface-elevated)] text-[var(--ink-secondary)] border-[var(--line-hairline)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
            )}
          >
            <SlidersHorizontal size={12.5} />
            <span>{activeTag ? activeTag.name : '显示'}</span>
            {hasActiveFilter && !activeTag && (
              <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-ink)]" />
            )}
          </button>

          {viewMode !== 'day' && (
            <button
              type="button"
              onClick={toggleBacklogOpen}
              aria-pressed={backlogOpen}
              className={cn(
                'h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg text-[12px] font-medium border transition-colors cursor-pointer tabular-nums',
                backlogOpen
                  ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] border-[var(--line-strong)]'
                  : 'bg-[var(--surface-elevated)] text-[var(--ink-secondary)] border-[var(--line-hairline)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
              title="展开/收起待排期与逾期任务抽屉，可拖入日历排期"
            >
              <PanelRight size={13} />
              <span>待排期</span>
              {backlogCount > 0 && (
                <span className="text-[11px] opacity-80">{backlogCount}</span>
              )}
            </button>
          )}

          <div className="flex bg-[var(--surface-recessed)] rounded-lg p-0.5">
            {([
              ['month', '月', 'M'],
              ['week', '周', 'W'],
              ['day', '天', 'D'],
            ] as [ViewMode, string, string][]).map(([mode, label, shortcut]) => (
              <button
                key={mode}
                type="button"
                title={`${label}视图 (${shortcut})`}
                onClick={() => {
                  setViewMode(mode);
                  navigate(`/calendar/${mode}`);
                }}
                className={cn(
                  'px-3 py-1 text-[12px] rounded-md transition-colors cursor-pointer',
                  viewMode === mode
                    ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] font-medium shadow-xs'
                    : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowQuickAdd(!showQuickAdd)}
            className="h-[30px] inline-flex items-center gap-1.5 px-3 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] text-[12.5px] font-medium pressable shadow-[var(--card-shadow)] cursor-pointer"
          >
            <Plus size={13.5} strokeWidth={2} />
            新建任务
          </button>
        </div>
      </div>

      {showQuickAdd && (
        <div className="mt-3">
          <TaskQuickAdd
            defaultDueDate={defaultQuickAddDate}
            onCreated={() => setShowQuickAdd(false)}
            onCancel={() => setShowQuickAdd(false)}
          />
        </div>
      )}
      </PageChrome>

      <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
        <Routes>
          <Route index element={<Navigate to="month" replace />} />
          <Route path="month" element={<MonthView activeTasks={activeTasks} />} />
          <Route path="week" element={<WeekView activeTasks={activeTasks} />} />
          <Route path="day" element={<DayView activeTasks={activeTasks} />} />
        </Routes>
      </div>

      {displayMenuOpen && (
        <Portal>
          <div className="fixed inset-0 z-[190]" onClick={() => setDisplayMenuOpen(false)} />
          <div
            role="menu"
            aria-label="日历显示选项"
            className={cn(
              'fixed z-[200] rounded-xl py-1.5 px-1.5 w-[228px] max-h-[380px] overflow-y-auto scroll-popover',
              menuSurface(),
            )}
            style={displayMenuPos}
          >
            <div className="px-2 py-1 text-[11px] font-medium text-[var(--ink-tertiary)]">
              视图偏好
            </div>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={hideCompleted}
              onClick={toggleHideCompleted}
              className="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg text-[12.5px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <EyeOff size={13} className="text-[var(--ink-tertiary)] shrink-0" />
              <span className="flex-1">隐藏已完成任务</span>
              {hideCompleted && <Check size={13} className="text-[var(--accent-ink)]" />}
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={showGhosts}
              onClick={toggleShowGhosts}
              className="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg text-[12.5px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <Repeat size={13} className="text-[var(--ink-tertiary)] shrink-0" />
              <span className="flex-1">周期任务未来虚影</span>
              {showGhosts && <Check size={13} className="text-[var(--accent-ink)]" />}
            </button>
            <button
              type="button"
              role="menuitemcheckbox"
              aria-checked={showSubtasks}
              onClick={toggleShowSubtasks}
              className="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg text-[12.5px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <CornerDownRight size={13} className="text-[var(--ink-tertiary)] shrink-0" />
              <span className="flex-1">显示带日期的子任务</span>
              {showSubtasks && <Check size={13} className="text-[var(--accent-ink)]" />}
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={toggleWeekStartsOn}
              className="w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg text-[12.5px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <Calendar size={13} className="text-[var(--ink-tertiary)] shrink-0" />
              <span className="flex-1">每周起始日</span>
              <span className="text-[11.5px] text-[var(--ink-tertiary)]">
                {weekStartsOn === 1 ? '周一' : '周日'}
              </span>
            </button>

            {flatTags.length > 0 && (
              <>
                <div className="my-1.5 border-t border-[var(--line-hairline)]" />
                <div className="px-2 py-1 text-[11px] font-medium text-[var(--ink-tertiary)]">
                  按标签筛选
                </div>
                <button
                  type="button"
                  role="menuitemradio"
                  aria-checked={tagFilterId === null}
                  onClick={() => {
                    setTagFilterId(null);
                    setDisplayMenuOpen(false);
                  }}
                  className={cn(
                    'w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg text-[12.5px] transition-colors cursor-pointer',
                    tagFilterId === null
                      ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                      : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                  )}
                >
                  <span className="w-2 h-2 rounded-full bg-[var(--ink-muted)]" />
                  <span className="flex-1">全部标签</span>
                  {tagFilterId === null && <Check size={13} />}
                </button>
                {flatTags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitemradio"
                    aria-checked={tagFilterId === t.id}
                    onClick={() => {
                      setTagFilterId(t.id);
                      setDisplayMenuOpen(false);
                    }}
                    className={cn(
                      'w-full text-left flex items-center gap-2 px-2 py-1.5 rounded-lg text-[12.5px] transition-colors cursor-pointer',
                      tagFilterId === t.id
                        ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                        : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                    )}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: t.color }}
                    />
                    <span className="flex-1 truncate">{t.name}</span>
                    {tagFilterId === t.id && <Check size={13} />}
                  </button>
                ))}
              </>
            )}
          </div>
        </Portal>
      )}
    </div>
  );
}
