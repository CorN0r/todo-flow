import { useState, useEffect, useRef, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Search, X, Filter, ChevronDown, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { getRepositories } from '../domain/repositories/current';
import type { TaskFilters } from '../domain/models/task';
import { useTags } from '../hooks/useTags';
import { TaskList } from '../components/tasks/TaskList';
import { EmptyState } from '../components/shared/EmptyState';
import { LoadingSkeleton } from '../components/shared/LoadingSkeleton';
import { Portal } from '../components/shared/Portal';
import { PageChrome, PageScrollViewport } from '../components/layout/PageShell';
import { useScrollShadow } from '../hooks/useScrollState';
import { priorityLabels } from '../lib/priority';
import { cn } from '../lib/cn';
import type { Task } from '../types/task';
import type { TagWithCount } from '../types/tag';

type CompletionFilter = 'all' | 'incomplete' | 'completed';

interface Filters {
  query: string;
  tagId: string | null;
  completion: CompletionFilter;
  priority: number | null;
  dateFrom: string;
  dateTo: string;
  myDay: boolean;
}

const PRIORITY_OPTIONS = [
  { value: null, label: '全部优先级' },
  { value: 4, label: '紧急' },
  { value: 3, label: '高' },
  { value: 2, label: '中' },
  { value: 1, label: '低' },
  { value: 0, label: '无优先级' },
];

function flattenTags(tags: TagWithCount[]): TagWithCount[] {
  const result: TagWithCount[] = [];
  function walk(list: TagWithCount[], depth: number) {
    for (const t of list) {
      result.push({ ...t, name: '  '.repeat(depth) + t.name });
      if (t.children) walk(t.children, depth + 1);
    }
  }
  walk(tags, 0);
  return result;
}

export function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuery = searchParams.get('q') || '';

  const [filters, setFilters] = useState<Filters>({
    query: initialQuery,
    tagId: null,
    completion: 'all',
    priority: null,
    dateFrom: '',
    dateTo: '',
    myDay: false,
  });

  const [results, setResults] = useState<Task[]>([]);
  const [parentTitleMap, setParentTitleMap] = useState<Map<string, string>>(new Map());
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [tagDropdownOpen, setTagDropdownOpen] = useState(false);
  const [priorityDropdownOpen, setPriorityDropdownOpen] = useState(false);
  const [tagDropdownPos, setTagDropdownPos] = useState<{ top: number; left: number } | null>(null);
  const [priorityDropdownPos, setPriorityDropdownPos] = useState<{ top: number; left: number } | null>(null);
  const tagBtnRef = useRef<HTMLButtonElement>(null);
  const priorityBtnRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const searchIdRef = useRef(0);

  const { data: tags } = useTags();
  const flatTags = tags ? flattenTags(tags) : [];
  const selectedTagName = filters.tagId
    ? flatTags.find((t) => t.id === filters.tagId)?.name?.replace(/ /g, '') || '未知标签'
    : null;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const doSearch = useCallback(async (f: Filters) => {
    const id = ++searchIdRef.current;
    setLoading(true);
    setHasSearched(true);

    const params: Record<string, string> = {};
    if (f.query) params.q = f.query;
    setSearchParams(params);

    try {
      const queryFilters: TaskFilters = {
        include_children: true,
      };
      if (f.query) queryFilters.search_query = f.query;
      if (f.tagId) queryFilters.tag_ids = [f.tagId];
      if (f.completion === 'incomplete') queryFilters.is_completed = false;
      if (f.completion === 'completed') queryFilters.is_completed = true;
      if (f.priority !== null) queryFilters.priority = f.priority;
      if (f.dateFrom) queryFilters.due_date_from = f.dateFrom;
      if (f.dateTo) queryFilters.due_date_to = f.dateTo;
      if (f.myDay) queryFilters.my_day_date = new Date().toISOString().slice(0, 10);

      const tasks = await getRepositories().tasks.list(queryFilters);
      if (id !== searchIdRef.current) return;

      const titleMap = new Map<string, string>();
      for (const t of tasks) {
        if (!t.parent_task_id) titleMap.set(t.id, t.title);
      }
      const missingParentIds = [
        ...new Set(
          tasks
            .map((t) => t.parent_task_id)
            .filter((pid): pid is string => typeof pid === 'string' && pid.length > 0 && !titleMap.has(pid)),
        ),
      ];
      if (missingParentIds.length > 0) {
        const parents = await Promise.all(
          missingParentIds.map((pid) => getRepositories().tasks.get(pid).catch(() => null)),
        );
        if (id !== searchIdRef.current) return;
        for (const detail of parents) {
          if (detail?.task) titleMap.set(detail.task.id, detail.task.title);
        }
      }
      setParentTitleMap(titleMap);
      setResults(tasks);
    } catch (err) {
      if (id !== searchIdRef.current) return;
      console.error('[SearchPage] search failed:', err);
      toast.error(`搜索失败: ${String(err)}`);
      setResults([]);
    }
    if (id === searchIdRef.current) setLoading(false);
  }, [setSearchParams]);

  useEffect(() => {
    const timer = setTimeout(() => doSearch(filters), 300);
    return () => clearTimeout(timer);
  }, [filters, doSearch]);

  useEffect(() => {
    if (initialQuery) {
      doSearch({ ...filters, query: initialQuery }); // eslint-disable-line react-hooks/set-state-in-effect
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = <K extends keyof Filters>(key: K, value: Filters[K]) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
  };

  const resetFilters = () => {
    setFilters({
      query: '',
      tagId: null,
      completion: 'all',
      priority: null,
      dateFrom: '',
      dateTo: '',
      myDay: false,
    });
    setResults([]);
    setHasSearched(false);
  };

  const { scrollRef, scrolled, onScroll } = useScrollShadow();

  const hasActiveFilters =
    filters.tagId !== null ||
    filters.completion !== 'all' ||
    filters.priority !== null ||
    filters.dateFrom !== '' ||
    filters.dateTo !== '' ||
    filters.myDay;

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageChrome scrolled={scrolled} maxWidthClass="max-w-[920px]" className="pb-3">
        <div className="mb-4">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)]">高级搜索</h1>
        </div>

        {/* Unboxed editorial search + flat filter bar */}
        <div className="mb-3 space-y-3">
          {/* Row 1: Search keyword */}
          <div className="flex items-center gap-3 py-2.5 border-b border-[var(--line-subtle)] focus-within:border-[var(--ink-primary)] transition-colors">
            <Search size={17} className="text-[var(--ink-tertiary)] flex-shrink-0" />
            <input
              ref={inputRef}
              value={filters.query}
              onChange={(e) => setFilter('query', e.target.value)}
              placeholder="搜索任务标题或描述..."
              className="flex-1 bg-transparent text-[15px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-muted)]"
            />
            {filters.query && (
              <button onClick={() => setFilter('query', '')} className="p-1 rounded-md hover:bg-[var(--surface-hover)] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors">
                <X size={14} />
              </button>
            )}
          </div>

          {/* Row 2: Filter controls */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Tag filter */}
            <div className="relative">
              <button
                ref={tagBtnRef}
                onClick={() => {
                  const rect = tagBtnRef.current?.getBoundingClientRect();
                  setTagDropdownPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                  setTagDropdownOpen(!tagDropdownOpen);
                  setPriorityDropdownOpen(false);
                }}
                className={cn(
                  'h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-[12px] font-medium transition-colors',
                  filters.tagId
                    ? 'bg-[var(--surface-active)] border-[var(--line-strong)] text-[var(--ink-primary)]'
                    : 'bg-[var(--surface-elevated)] border-[var(--line-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <Filter size={11} />
                {selectedTagName || '标签'}
                <ChevronDown size={11} />
              </button>
              {tagDropdownOpen && (
                <Portal>
                  <div className="fixed inset-0 z-40" onClick={() => setTagDropdownOpen(false)} />
                  <div
                    className="fixed z-50 popover-surface border border-[var(--line-subtle)] rounded-xl shadow-[var(--popover-shadow)] py-1 min-w-[180px] max-h-[260px] overflow-y-auto scroll-popover"
                    style={tagDropdownPos ?? { top: 0, left: 0 }}
                  >
                    <button
                      onClick={() => { setFilter('tagId', null); setTagDropdownOpen(false); }}
                      className={cn(
                        'block w-full text-left px-3 py-2 text-[13px] transition-colors',
                        !filters.tagId ? 'bg-[var(--surface-active)] text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                      )}
                    >
                      全部标签
                    </button>
                    {flatTags.map((t) => (
                      <button
                        key={t.id}
                        onClick={() => { setFilter('tagId', t.id); setTagDropdownOpen(false); }}
                        className={cn(
                          'block w-full text-left px-3 py-2 text-[13px] transition-colors',
                          filters.tagId === t.id ? 'bg-[var(--surface-active)] text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                        )}
                      >
                        <span className="inline-flex items-center gap-2">
                          <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: t.color }} />
                          {t.name.replace(/ /g, '')}
                        </span>
                      </button>
                    ))}
                  </div>
                </Portal>
              )}
            </div>

            {/* Completion filter */}
            <div className="flex items-center rounded-lg bg-[var(--surface-recessed)] p-0.5">
              {([
                ['all', '全部'],
                ['incomplete', '未完成'],
                ['completed', '已完成'],
              ] as [CompletionFilter, string][]).map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setFilter('completion', val)}
                  className={cn(
                    'h-[26px] px-2.5 rounded-md text-[12px] font-medium transition-colors',
                    filters.completion === val
                      ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs'
                      : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Priority filter */}
            <div className="relative">
              <button
                ref={priorityBtnRef}
                onClick={() => {
                  const rect = priorityBtnRef.current?.getBoundingClientRect();
                  setPriorityDropdownPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
                  setPriorityDropdownOpen(!priorityDropdownOpen);
                  setTagDropdownOpen(false);
                }}
                className={cn(
                  'h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-[12px] font-medium transition-colors',
                  filters.priority !== null
                    ? 'bg-[var(--surface-active)] border-[var(--line-strong)] text-[var(--ink-primary)]'
                    : 'bg-[var(--surface-elevated)] border-[var(--line-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <Filter size={11} />
                {filters.priority !== null ? priorityLabels[filters.priority] : '优先级'}
                <ChevronDown size={11} />
              </button>
              {priorityDropdownOpen && (
                <Portal>
                  <div className="fixed inset-0 z-40" onClick={() => setPriorityDropdownOpen(false)} />
                  <div
                    className="fixed z-50 popover-surface border border-[var(--line-subtle)] rounded-xl shadow-[var(--popover-shadow)] py-1 min-w-[140px]"
                    style={priorityDropdownPos ?? { top: 0, left: 0 }}
                  >
                    {PRIORITY_OPTIONS.map((opt) => (
                      <button
                        key={String(opt.value)}
                        onClick={() => { setFilter('priority', opt.value); setPriorityDropdownOpen(false); }}
                        className={cn(
                          'block w-full text-left px-3 py-2 text-[13px] transition-colors',
                          filters.priority === opt.value ? 'bg-[var(--surface-active)] text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </Portal>
              )}
            </div>

            {/* Date range */}
            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={filters.dateFrom}
                onChange={(e) => setFilter('dateFrom', e.target.value)}
                className={cn(
                  'h-[30px] w-[130px] px-2.5 rounded-lg border text-[12px] outline-none transition-colors focus:border-[var(--line-strong)] tabular-nums',
                  'bg-[var(--surface-elevated)] border-[var(--line-hairline)] text-[var(--ink-secondary)]',
                  '[color-scheme:light] dark:[color-scheme:dark]',
                )}
                placeholder="开始日期"
              />
              <span className="text-[12px] text-[var(--ink-muted)]">—</span>
              <input
                type="date"
                value={filters.dateTo}
                onChange={(e) => setFilter('dateTo', e.target.value)}
                className={cn(
                  'h-[30px] w-[130px] px-2.5 rounded-lg border text-[12px] outline-none transition-colors focus:border-[var(--line-strong)] tabular-nums',
                  'bg-[var(--surface-elevated)] border-[var(--line-hairline)] text-[var(--ink-secondary)]',
                  '[color-scheme:light] dark:[color-scheme:dark]',
                )}
                placeholder="结束日期"
              />
            </div>

            {/* My Day toggle */}
            <button
              onClick={() => setFilter('myDay', !filters.myDay)}
              className={cn(
                'h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-lg border text-[12px] font-medium transition-colors',
                filters.myDay
                  ? 'bg-[var(--surface-active)] border-[var(--line-strong)] text-[var(--ink-primary)]'
                  : 'bg-[var(--surface-elevated)] border-[var(--line-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
            >
              我的一天
            </button>

            {/* Reset */}
            {hasActiveFilters && (
              <button
                onClick={resetFilters}
                className="h-[30px] inline-flex items-center gap-1 px-2.5 rounded-lg text-[12px] font-medium text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors"
              >
                <RotateCcw size={12} />
                重置
              </button>
            )}
          </div>
        </div>

        {/* Results summary */}
        {hasSearched && !loading && (
          <p className="text-[12px] text-[var(--ink-tertiary)] tabular-nums">
            {filters.query || hasActiveFilters ? <>找到 {results.length} 条结果</> : null}
          </p>
        )}
      </PageChrome>

      {/* Results: edge-anchored full-width viewport, cards centered inside */}
      <PageScrollViewport
        scrollRef={scrollRef}
        onScroll={onScroll}
        maxWidthClass="max-w-[920px]"
        className="pt-2 pb-8"
      >
        {loading ? (
          <LoadingSkeleton count={5} />
        ) : hasSearched && results.length > 0 ? (
          <TaskList tasks={results} parentTitleMap={parentTitleMap} />
        ) : hasSearched && (filters.query || hasActiveFilters) ? (
          <EmptyState
            icon={<Search size={36} />}
            title="未找到匹配任务"
            description="尝试调整筛选条件或更换关键词"
          />
        ) : !hasSearched ? (
          <div className="max-w-2xl mx-auto pt-8">
            <EmptyState
              icon={<Search size={36} />}
              title="高级搜索"
              description="使用上方筛选条件搜索任务，支持按关键词、标签、优先级、日期范围等组合筛选"
            />
          </div>
        ) : null}
      </PageScrollViewport>
    </div>
  );
}
