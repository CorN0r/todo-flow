import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, ChevronLeft, ChevronRight, ShieldCheck, AlertTriangle, ShieldAlert,
  BarChart3, ScrollText, NotebookPen, Sparkles, RefreshCw, RefreshCcwDot, X, Check,
  CornerDownRight, Loader2, Tag as TagIcon,
} from 'lucide-react';
import { toast } from 'sonner';

import { cn } from '../lib/cn';
import { todayISO } from '../lib/date';
import { flattenTags } from '../lib/tagTree';
import { queryKeys } from '../lib/queryKeys';
import { useTags } from '../hooks/useTags';
import { useUIStore } from '../stores/uiStore';
import { useReviewStore, runReviewGenerate, genReviewRequestId } from '../stores/reviewStore';
import { useElapsedSeconds } from '../components/ai/useElapsedSeconds';
import { Portal } from '../components/shared/Portal';
import { PageChrome, PageScrollViewport } from '../components/layout/PageShell';
import { useScrollShadow } from '../hooks/useScrollState';
import { aiGetReviewContextStatus, getReviewFacts, getSavedReview, reviewListMaterial } from '../lib/db';
import { aiFailureMessage } from '../lib/aiErrors';
import { TRANSITION_LABELS } from '../types/progress';
import type {
  PreparedReviewContext, ReviewSections, SavedReview, TaskFact,
} from '../types/progress';

type PeriodKind = 'day' | 'week';

function parseISODate(iso: string): Date {
  return new Date(`${iso}T00:00:00`);
}

function toISO(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function weekStartOf(iso: string): string {
  const d = parseISODate(iso);
  const day = (d.getDay() + 6) % 7; // 周一=0
  d.setDate(d.getDate() - day);
  return toISO(d);
}

function shiftDate(iso: string, days: number): string {
  const d = parseISODate(iso);
  d.setDate(d.getDate() + days);
  return toISO(d);
}

const SECTION_TITLES: { key: keyof ReviewSections; label: string }[] = [
  { key: 'summary', label: '总结' },
  { key: 'observations', label: '复盘观察' },
  { key: 'suggestions', label: '下一步建议' },
  { key: 'questions', label: '待确认问题' },
];

export function ReviewPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const navState = location.state as {
    kind?: PeriodKind;
    anchorDate?: string;
    returnTo?: string;
    returnTab?: string;
    returnPeriod?: string;
  } | null;

  const handleBack = () => {
    navigate(navState?.returnTo || '/dashboard', {
      state:
        navState?.returnTab || navState?.returnPeriod
          ? { tab: navState.returnTab, period: navState.returnPeriod }
          : undefined,
    });
  };

  // 打开一个任务:落到“全部任务”并显示全部状态。详情面板只对当前清单里的任务保持打开,
  // 回顾里的事项不一定在“我的一天”里,也不一定是未完成的
  const openTask = (taskId: string) => {
    useUIStore.getState().setSelectedTaskId(taskId);
    navigate('/date/all', { state: { statusFilter: 'all' } });
  };
  const queryClient = useQueryClient();
  const { data: tagTree } = useTags();
  const tags = useMemo(() => flattenTags(tagTree), [tagTree]);

  const [kind, setKind] = useState<PeriodKind>(() =>
    navState?.kind === 'week' || navState?.kind === 'day' ? navState.kind : 'day',
  );
  const [anchorDate, setAnchorDate] = useState<string>(() =>
    navState?.anchorDate && /^\d{4}-\d{2}-\d{2}$/.test(navState.anchorDate)
      ? navState.anchorDate
      : todayISO(),
  );
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [tagMenuOpen, setTagMenuOpen] = useState(false);
  const [tagMenuPos, setTagMenuPos] = useState<{ top: number; left: number } | null>(null);
  const tagBtnRef = useRef<HTMLButtonElement>(null);

  const [section, setSection] = useState<'facts' | 'material' | 'draft'>('facts');
  const [materialKind, setMaterialKind] = useState<'records' | 'events'>('records');

  const scopeStart = kind === 'day' ? anchorDate : weekStartOf(anchorDate);
  const scopeEnd = kind === 'day' ? anchorDate : shiftDate(scopeStart, 6);
  const tagKey = useMemo(() => [...selectedTags].sort().join(','), [selectedTags]);
  const scopeKey = `${kind}:${scopeStart}${tagKey ? `|${tagKey}` : ''}`;

  // 材料分页与范围成对保存:范围/类型变化时派生回到第一页(不在 effect 里 setState)
  const materialKey = `${kind}|${anchorDate}|${tagKey}|${materialKind}`;
  const [materialPageState, setMaterialPageState] = useState<{ key: string; page: number }>({ key: '', page: 1 });
  const materialPage = materialPageState.key === materialKey ? materialPageState.page : 1;
  const setMaterialPage = (page: number) => setMaterialPageState({ key: materialKey, page });

  const facts = useQuery({
    queryKey: queryKeys.reviews.facts(kind, scopeStart, tagKey),
    queryFn: () => getReviewFacts(kind, scopeStart, selectedTags),
  });
  const saved = useQuery({
    queryKey: queryKeys.reviews.saved(kind, scopeStart, tagKey),
    queryFn: () => getSavedReview(kind, scopeStart, selectedTags),
  });
  const contextStatus = useQuery({
    queryKey: queryKeys.reviews.contextStatus(kind, scopeStart, tagKey),
    queryFn: () => aiGetReviewContextStatus(kind, scopeStart, selectedTags),
  });
  const material = useQuery({
    queryKey: queryKeys.reviews.material(kind, scopeStart, tagKey, materialKind, materialPage),
    queryFn: () => reviewListMaterial(kind, scopeStart, selectedTags, materialKind, materialPage, 20),
  });

  const step = kind === 'day' ? 1 : 7;

  const coverage = facts.data?.coverage_status;
  const { scrollRef, scrolled, onScroll, resetScroll } = useScrollShadow();

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* ── 固定顶壳：返回 + 标题/范围控制 + 内容分区 Tab ── */}
      <PageChrome scrolled={scrolled} maxWidthClass="max-w-[920px]" className="pb-0" innerClassName="space-y-3.5">
        <button
          type="button"
          onClick={handleBack}
          className="inline-flex items-center gap-1.5 -ml-1.5 px-2 py-1 rounded-md text-[12px] font-medium text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
        >
          <ArrowLeft size={13.5} />
          返回数据面板
        </button>
        <div className="flex items-center gap-3 flex-wrap">
          <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)]">回顾</h1>
          <div className="inline-flex rounded-lg bg-[var(--surface-recessed)] p-0.5">
            <button onClick={() => setKind('day')}
              className={cn('text-[12px] font-medium px-3 py-1 rounded-md transition-colors',
                kind === 'day' ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]')}>日回顾</button>
            <button onClick={() => setKind('week')}
              className={cn('text-[12px] font-medium px-3 py-1 rounded-md transition-colors',
                kind === 'week' ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]')}>周回顾</button>
          </div>
          <span className="flex-1" />
          <button ref={tagBtnRef} onClick={() => {
            const rect = tagBtnRef.current?.getBoundingClientRect();
            setTagMenuPos(rect ? { top: rect.bottom + 6, left: Math.min(rect.left, window.innerWidth - 240) } : null);
            setTagMenuOpen(!tagMenuOpen);
          }}
            className="inline-flex items-center gap-1.5 text-[12px] px-2.5 py-1.5 rounded-lg text-[var(--ink-secondary)] border border-[var(--line-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)] transition-colors">
            <TagIcon size={12} />{selectedTags.length === 0 ? '全部标签' : `${selectedTags.length} 个标签`}
          </button>
        </div>

        <div className="flex items-center gap-2 flex-wrap text-[13px]">
          <button onClick={() => setAnchorDate(shiftDate(anchorDate, -step))} aria-label="上一周期"
            className="p-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--ink-secondary)] transition-colors">
            <ChevronLeft size={15} />
          </button>
          {kind === 'day' ? (
            <input type="date" value={anchorDate} max={todayISO()}
              onChange={(e) => e.target.value && setAnchorDate(e.target.value)}
              className="text-[13px] font-medium tabular-nums px-2.5 py-1 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] outline-none focus:border-[var(--line-strong)] transition-colors" />
          ) : (
            <span className="font-medium text-[var(--ink-primary)] tabular-nums px-1">
              {scopeStart} ~ {scopeEnd}
            </span>
          )}
          <button onClick={() => setAnchorDate(shiftDate(anchorDate, step))} disabled={anchorDate >= todayISO() && kind === 'day'}
            aria-label="下一周期"
            className="p-1.5 rounded-lg border border-[var(--line-hairline)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-hover)] text-[var(--ink-secondary)] disabled:opacity-30 transition-colors">
            <ChevronRight size={15} />
          </button>
          <button onClick={() => setAnchorDate(todayISO())}
            className="text-[12px] px-2.5 py-1 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] font-medium transition-colors">
            今天
          </button>
          <span className="flex-1" />
          {facts.data && (
            <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
              统计截止 {facts.data.event_cutoff_at.slice(5, 16)} · 资料准备 {facts.data.prepared_at.slice(5, 16)} · UTC{facts.data.timezone_offset}
            </span>
          )}
        </div>

        {/* ── 内容分区 ── */}
        <div role="tablist" aria-label="回顾内容" className="flex items-center gap-5 border-b border-[var(--line-hairline)]">
          {([['facts', '事实', BarChart3], ['material', '记录与事件', ScrollText], ['draft', '回顾文稿', NotebookPen]] as const).map(([key, label, Icon]) => (
            <button key={key} role="tab" aria-selected={section === key} onClick={() => { setSection(key); resetScroll(); }}
              className={cn('inline-flex items-center gap-1.5 text-[13px] font-medium pb-2.5 -mb-px border-b-[1.5px] transition-colors',
                section === key ? 'text-[var(--ink-primary)] border-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)] border-transparent hover:text-[var(--ink-primary)]')}>
              <Icon size={13} />{label}
            </button>
          ))}
        </div>
      </PageChrome>

      {/* ── 独立全宽滚动视口 ── */}
      <PageScrollViewport
        scrollRef={scrollRef}
        onScroll={onScroll}
        maxWidthClass="max-w-[920px]"
        className="pt-4 pb-10"
        contentClassName="space-y-5"
      >
        {/* 覆盖说明（左侧 2px 极简语义发丝边） */}
        {facts.data && (
          <div className={cn(
            'flex items-start gap-2.5 rounded-r-lg border-l-2 bg-[var(--surface-recessed)]/55 px-3.5 py-2.5 text-[12px] leading-relaxed',
            coverage === 'complete'
              ? 'border-l-[var(--signal-success)] text-[var(--ink-secondary)]'
              : coverage === 'partial'
                ? 'border-l-[var(--signal-warning)] text-[var(--ink-secondary)]'
                : 'border-l-[var(--signal-danger)] text-[var(--ink-secondary)]',
          )}>
            {coverage === 'complete' ? (
              <ShieldCheck size={14} className="mt-0.5 shrink-0 text-[var(--signal-success)]" />
            ) : coverage === 'partial' ? (
              <AlertTriangle size={14} className="mt-0.5 shrink-0 text-[var(--signal-warning)]" />
            ) : (
              <ShieldAlert size={14} className="mt-0.5 shrink-0 text-[var(--signal-danger)]" />
            )}
            <div>
              {coverage === 'complete' && '本机资料覆盖完整;结论仅基于本机可确认事实。'}
              {coverage === 'partial' && '资料部分可用:该周期包含留存关闭、清理或导入造成的缺口,以下为已记录事件的已知结果,不代表全量。'}
              {coverage === 'missing' && '历史资料缺失:该周期早于本机可靠历史起点,无法作为完整总结;空列表不代表当时没有活动。'}
              {facts.data.coverage.baseline_start && coverage !== 'complete' && (
                <span className="block text-[11px] text-[var(--ink-tertiary)] mt-0.5">本机事实自 {facts.data.coverage.baseline_start} 起可查。</span>
              )}
            </div>
          </div>
        )}

      {section === 'facts' && <FactsSection factsQuery={facts} onOpenTask={openTask} />}

      {section === 'material' && (
        <MaterialSection
          data={material.data}
          isLoading={material.isLoading}
          materialKind={materialKind}
          onKindChange={setMaterialKind}
          page={materialPage}
          onPageChange={setMaterialPage}
          onOpenTask={openTask}
        />
      )}

      {section === 'draft' && (
        <DraftSection
          kind={kind}
          scopeStart={scopeStart}
          scopeEnd={scopeEnd}
          scopeKey={scopeKey}
          tagKey={tagKey}
          selectedTags={selectedTags}
          saved={saved.data ?? null}
          contextStatus={contextStatus.data ?? null}
          onSaved={() => {
            queryClient.invalidateQueries({ queryKey: queryKeys.reviews.saved(kind, scopeStart, tagKey) });
          }}
        />
      )}
      </PageScrollViewport>

      {/* 标签选择弹出 */}
      {tagMenuOpen && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setTagMenuOpen(false)} />
          <div className="fixed z-50 popover-surface border border-[var(--line-subtle)] rounded-xl shadow-[var(--popover-shadow)] py-1 min-w-[208px] max-h-[300px] overflow-y-auto scroll-popover"
            style={tagMenuPos ?? { top: 0, left: 0 }}>
            <button onClick={() => { setSelectedTags([]); setTagMenuOpen(false); }}
              className="w-full text-left px-3 py-2 text-[13px] hover:bg-[var(--surface-hover)] text-[var(--ink-primary)] flex items-center gap-2 transition-colors">
              <span className="w-2 h-2 rounded-full bg-[var(--ink-muted)]" />全部标签
              {selectedTags.length === 0 && <Check size={13} className="ml-auto text-[var(--ink-primary)]" />}
            </button>
            {(tags ?? []).map((t) => {
              const active = selectedTags.includes(t.id);
              return (
                <button key={t.id} onClick={() => setSelectedTags((prev) => active ? prev.filter((id) => id !== t.id) : [...prev, t.id])}
                  className="w-full text-left px-3 py-2 text-[13px] hover:bg-[var(--surface-hover)] flex items-center gap-2 text-[var(--ink-primary)] transition-colors">
                  <span className="w-2 h-2 rounded-full" style={{ backgroundColor: t.color }} />{t.name}
                  {active && <Check size={13} className="ml-auto text-[var(--ink-primary)]" />}
                </button>
              );
            })}
            <div className="px-3 py-2 text-[11px] text-[var(--ink-tertiary)] border-t border-[var(--line-hairline)] leading-relaxed">
              选择多个标签时按任一匹配;范围默认按保存时的标签快照归类。
            </div>
          </div>
        </Portal>
      )}
    </div>
  );
}

// ─────────────────────────── 事实 ───────────────────────────

function FactsSection({ factsQuery, onOpenTask }: {
  factsQuery: ReturnType<typeof useQuery<import('../types/progress').ReviewFacts>>;
  onOpenTask: (taskId: string) => void;
}) {
  if (factsQuery.isLoading) return <p className="text-[13px] text-[var(--ink-tertiary)] text-center py-8">加载中…</p>;
  const facts = factsQuery.data;
  if (!facts) return <p className="text-[13px] text-[var(--ink-tertiary)] text-center py-8">暂无数据</p>;

  const stats = [
    { label: '根任务完成', value: facts.completed_root.length, hint: '期内有真实完成事件且当前仍为完成' },
    { label: '子任务完成', value: facts.completed_subtask.length, hint: '与根任务分列,不相加' },
    { label: '完成后重开', value: facts.completed_then_reopened.length, hint: '期内完成过,截至统计截止又处于未完成' },
    { label: '挂起', value: facts.suspended_count, hint: '挂起事件次数' },
    { label: '恢复进行', value: facts.resumed_count, hint: '从挂起恢复次数' },
    { label: '放弃', value: facts.abandoned_count, hint: '放弃不计为完成' },
    { label: '进展记录', value: facts.record_count, hint: '范围内手写记录条数(按记录日期归属)' },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {stats.map((s) => (
          <div key={s.label} title={s.hint}
            className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] px-3.5 py-3">
            <p className="text-[22px] font-semibold tabular-nums tracking-[-0.025em] text-[var(--ink-primary)] leading-none">{s.value}</p>
            <p className="text-[11.5px] text-[var(--ink-tertiary)] mt-1.5">{s.label}</p>
          </div>
        ))}
      </div>

      <FactList title="本期完成 · 根任务" items={facts.completed_root} onOpenTask={onOpenTask} empty="本期内没有可确认完成的根任务" />
      <FactList title="本期完成 · 子任务" items={facts.completed_subtask} onOpenTask={onOpenTask} empty="本期内没有可确认完成的子任务" submark />
      <FactList title="完成后重新打开" items={facts.completed_then_reopened} onOpenTask={onOpenTask} empty="没有完成后又重开的事项" />
    </div>
  );
}

function FactList({ title, items, onOpenTask, empty, submark }: {
  title: string; items: TaskFact[]; onOpenTask: (taskId: string) => void; empty: string; submark?: boolean;
}) {
  return (
    <div>
      <p className="section-label mb-2">{title}</p>
      {items.length === 0 ? (
        <p className="text-[12px] text-[var(--ink-muted)] py-1.5">{empty}</p>
      ) : (
        <div className="divide-y divide-[var(--line-hairline)] border-t border-b border-[var(--line-hairline)]">
          {items.map((fact) => (
            <button key={fact.task_id} disabled={fact.task_deleted}
              onClick={() => onOpenTask(fact.task_id)}
              className={cn(
                'w-full flex items-center gap-2.5 px-2 py-2.5 text-left transition-colors rounded-md',
                fact.task_deleted
                  ? 'opacity-55 cursor-not-allowed'
                  : 'hover:bg-[var(--surface-hover)]',
              )}>
              {submark && <CornerDownRight size={12} className="text-[var(--ink-tertiary)] shrink-0" />}
              <span className={cn('text-[13px] flex-1 truncate', fact.task_deleted ? 'text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]')}>
                {fact.task_deleted ? `${fact.title}(任务已删除)` : fact.title}
              </span>
              <span className="text-[11px] text-[var(--ink-muted)] tabular-nums shrink-0">{fact.occurred_at.slice(5, 16)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ─────────────────────────── 材料浏览 ───────────────────────────

function MaterialSection({ data, isLoading, materialKind, onKindChange, page, onPageChange, onOpenTask }: {
  data: import('../types/progress').ProgressPage | import('../types/progress').StateEventPage | undefined;
  isLoading: boolean;
  materialKind: 'records' | 'events';
  onKindChange: (kind: 'records' | 'events') => void;
  page: number;
  onPageChange: (page: number) => void;
  onOpenTask: (taskId: string) => void;
}) {
  const items = (data?.items ?? []) as unknown[];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / (data?.page_size ?? 20)));

  return (
    <div className="space-y-4">
      <div className="inline-flex rounded-lg bg-[var(--surface-recessed)] p-0.5">
        <button onClick={() => onKindChange('records')}
          className={cn('text-[12px] font-medium px-3 py-1 rounded-md transition-colors',
            materialKind === 'records' ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]')}>手写记录</button>
        <button onClick={() => onKindChange('events')}
          className={cn('text-[12px] font-medium px-3 py-1 rounded-md transition-colors',
            materialKind === 'events' ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs' : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]')}>状态事件</button>
      </div>

      {isLoading && <p className="text-[12px] text-[var(--ink-tertiary)] text-center py-6">加载中…</p>}
      {!isLoading && items.length === 0 && (
        <div className="rounded-xl border border-dashed border-[var(--line-subtle)] py-8 text-center">
          <p className="text-[12.5px] text-[var(--ink-tertiary)]">
            {materialKind === 'records' ? '该范围内没有手写进展;没有记录不代表没有推进。' : '该范围内没有状态事件。'}
          </p>
        </div>
      )}

      {items.length > 0 && (
        <div className="divide-y divide-[var(--line-hairline)] border-t border-b border-[var(--line-hairline)]">
          {materialKind === 'records'
            ? (items as import('../types/progress').ProgressRecord[]).map((r) => (
                <div key={r.id} className="py-3">
                  <div className="flex items-center gap-2 text-[11px] text-[var(--ink-tertiary)] mb-1 flex-wrap tabular-nums">
                    <span className="font-medium text-[var(--ink-secondary)]">{r.record_date}</span>
                    {r.record_date < r.created_at.slice(0, 10) && (
                      <span className="px-1.5 py-0.5 rounded-md bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] font-medium">补记</span>
                    )}
                    <button disabled={r.task_deleted} onClick={() => onOpenTask(r.task_id)}
                      className={cn('inline-flex items-center gap-0.5', r.task_deleted ? 'text-[var(--ink-muted)] cursor-not-allowed' : 'text-[var(--accent-ink)] hover:underline')}>
                      {r.is_subtask && <CornerDownRight size={11} />}
                      {r.task_deleted ? '任务已删除' : (r.task_title ?? '任务')}
                    </button>
                    <span className="flex-1" />
                    <span className="text-[var(--ink-muted)]">记录于 {r.created_at.slice(0, 16)}</span>
                  </div>
                  <p className="text-[13.5px] text-[var(--ink-primary)] whitespace-pre-wrap break-words leading-relaxed">{r.content}</p>
                </div>
              ))
            : (items as import('../types/progress').TaskStateEvent[]).map((e) => (
                <div key={e.id} className="flex items-center gap-3 py-2.5">
                  <span className={cn('w-1.5 h-1.5 rounded-full shrink-0',
                    e.transition === 'complete' ? 'bg-[var(--signal-success)]' : e.transition === 'reopen' ? 'bg-[var(--signal-warning)]' : 'bg-[var(--ink-muted)]')} />
                  <div className="flex-1 min-w-0">
                    <p className={cn('text-[13px] truncate', e.task_deleted ? 'text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]')}>
                      {e.task_deleted ? `${e.title_snapshot}(任务已删除)` : e.title_snapshot}
                    </p>
                    <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">{e.occurred_at.slice(0, 16)}</p>
                  </div>
                  <span className="text-[12px] font-medium text-[var(--ink-secondary)] shrink-0">{TRANSITION_LABELS[e.transition] ?? e.transition}</span>
                </div>
              ))}
        </div>
      )}

      {total > (data?.page_size ?? 20) && (
        <div className="flex items-center justify-center gap-3 text-[12px] text-[var(--ink-secondary)] tabular-nums">
          <button onClick={() => onPageChange(Math.max(1, page - 1))} disabled={page <= 1}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] disabled:opacity-30 transition-colors" aria-label="上一页">
            <ChevronLeft size={14} />
          </button>
          <span>第 {page} / {totalPages} 页 · 共 {total} 条</span>
          <button onClick={() => onPageChange(Math.min(totalPages, page + 1))} disabled={page >= totalPages}
            className="p-1.5 rounded-lg hover:bg-[var(--surface-hover)] disabled:opacity-30 transition-colors" aria-label="下一页">
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

// ─────────────────────────── 回顾文稿 ───────────────────────────

function DraftSection({ kind, scopeStart, scopeEnd, scopeKey, tagKey, selectedTags, saved, contextStatus, onSaved }: {
  kind: PeriodKind;
  scopeStart: string;
  scopeEnd: string;
  scopeKey: string;
  tagKey: string;
  selectedTags: string[];
  saved: SavedReview | null;
  contextStatus: import('../types/progress').ReviewContextStatus | null;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  // 手写稿与保存稿版本成对保存:保存稿变化时派生回服务器值(不在 effect 里 setState)
  const savedRev = saved?.revision ?? -1;
  const [manualState, setManualState] = useState<{ id: string | undefined; rev: number; text: string }>({ id: undefined, rev: -1, text: '' });
  const manualText = manualState.id === saved?.id && manualState.rev === savedRev
    ? manualState.text
    : (saved?.manual_text ?? '');
  const setManualText = (text: string) => setManualState({ id: saved?.id, rev: savedRev, text });
  const [saveOpId, setSaveOpId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [preparing, setPreparing] = useState(false);
  // 预览与回顾重点按范围成对保存:换范围时派生重置(会话本身在 store 内按范围隔离)
  const [preparedState, setPreparedState] = useState<{ scope: string; ctx: PreparedReviewContext | null }>({ scope: '', ctx: null });
  const prepared = preparedState.scope === scopeKey ? preparedState.ctx : null;
  const setPrepared = (ctx: PreparedReviewContext | null) => setPreparedState({ scope: scopeKey, ctx });
  const [noteState, setNoteState] = useState<{ scope: string; text: string }>({ scope: '', text: '' });
  const note = noteState.scope === scopeKey ? noteState.text : '';
  const setNote = (text: string) => setNoteState({ scope: scopeKey, text });

  const session = useReviewStore((s) => s.sessions[scopeKey]);
  const generating = session?.status === 'generating';
  const elapsed = useElapsedSeconds(generating, session?.startedAt);
  // 进度尾巴按 request_id 归属:换请求/取消后派生清空
  const [tailState, setTailState] = useState<{ requestId: string; text: string }>({ requestId: '', text: '' });
  const progressTail = generating && tailState.requestId === session?.requestId ? tailState.text : '';

  // 生成中接续进度流(按 request_id 过滤)
  useEffect(() => {
    if (!generating || !session?.requestId) return;
    let unlisten: (() => void) | null = null;
    let disposed = false;
    void import('@tauri-apps/api/event').then(({ listen }) => {
      listen<{ request_id: string; delta?: string; status?: string }>('ai-request-progress', (event) => {
        if (event.payload.request_id !== session.requestId) return;
        if (event.payload.delta) {
          setTailState((prev) => ({
            requestId: session.requestId,
            text: (prev.requestId === session.requestId ? prev.text : '') + event.payload.delta!,
          }));
        }
      }).then((fn) => { if (disposed) fn(); else unlisten = fn; });
    });
    return () => { disposed = true; unlisten?.(); };
  }, [generating, session?.requestId]);

  const handlePrepare = async () => {
    setPreparing(true);
    try {
      const db = await import('../lib/db');
      const ctx = await db.aiPrepareReviewContext(kind, scopeStart, selectedTags, note);
      setPrepared(ctx);
      toast.success('资料已按当前范围准备为快照');
    } catch (error) {
      toast.error(aiFailureMessage(error), { duration: 6000 });
    } finally {
      setPreparing(false);
    }
  };

  const handleGenerate = () => {
    runReviewGenerate(scopeKey, genReviewRequestId(), {
      period_kind: kind,
      start_date: scopeStart,
      tag_ids: selectedTags,
    });
  };

  const handleSaveManual = async () => {
    setSaving(true);
    const opId = saveOpId ?? `save-${crypto.randomUUID()}`;
    try {
      const db = await import('../lib/db');
      await db.saveReview({
        period_kind: kind,
        start_date: scopeStart,
        tag_ids: selectedTags,
        manual_text: manualText,
        ai: null,
        expected_revision: saved?.revision ?? 0,
        operation_id: opId,
      });
      setSaveOpId(null);
      onSaved();
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      toast.success('回顾文稿已保存');
    } catch (error) {
      setSaveOpId(opId);
      toast.error(errorMessage(error), { duration: 6000 });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAi = async () => {
    if (!session || session.status !== 'done') return;
    setSaving(true);
    const opId = saveOpId ?? `save-ai-${crypto.randomUUID()}`;
    try {
      const db = await import('../lib/db');
      await db.saveReview({
        period_kind: kind,
        start_date: scopeStart,
        tag_ids: selectedTags,
        manual_text: manualText,
        ai: {
          sections: session.sections,
          model_snapshot: session.modelSnapshot ?? '',
          event_cutoff_at: session.event_cutoff_at,
          prepared_at: session.prepared_at,
          prepared_at_local_date: session.prepared_at_local_date,
          timezone_offset: session.timezone_offset,
          coverage_note: session.coverage_note,
          source_refs: session.source_refs,
        },
        expected_revision: saved?.revision ?? 0,
        operation_id: opId,
      });
      setSaveOpId(null);
      onSaved();
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      toast.success('已按生成时快照保存回顾文稿');
    } catch (error) {
      setSaveOpId(opId);
      toast.error(errorMessage(error), { duration: 6000 });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      const db = await import('../lib/db');
      await db.deleteReview(kind, scopeStart, selectedTags);
      onSaved();
      queryClient.invalidateQueries({ queryKey: ['reviews'] });
      toast.success('已删除该范围的回顾文稿');
    } catch (error) {
      toast.error(errorMessage(error), { duration: 6000 });
    }
  };

  const hasAiSaved = !!saved?.ai_sections;

  return (
    <div className="space-y-6">
      {/* 手写回顾 */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-2">
          <label className="section-label">手写回顾</label>
          <span className="flex-1" />
          {saved && <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">已保存 · 版本 {saved.revision} · {saved.updated_at.slice(0, 16)}</span>}
        </div>
        <textarea
          value={manualText}
          onChange={(e) => setManualText(e.target.value)}
          rows={5}
          placeholder="直接写下这一天的总结或复盘;没有材料也可以写,保存只属于本范围的一份当前稿。"
          className="w-full text-[13.5px] leading-relaxed px-3.5 py-2.5 rounded-xl bg-[var(--surface-recessed)]/45 border border-[var(--line-hairline)] focus:border-[var(--line-strong)] focus:bg-[var(--surface-elevated)] outline-none resize-y text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
        />
        <div className="flex items-center gap-2">
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
            {kind === 'day' ? '日回顾' : '周回顾'} {scopeStart}~{scopeEnd}
            {tagKey ? ` · ${selectedTags.length} 个标签` : ' · 全部标签'}
          </span>
          <span className="flex-1" />
          {saved && (
            <button onClick={handleDelete} className="text-[12px] px-2.5 py-1 rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors">
              删除文稿
            </button>
          )}
          <button onClick={handleSaveManual} disabled={saving}
            className={cn('text-[12px] font-medium px-3.5 py-1.5 rounded-lg transition-colors inline-flex items-center gap-1.5 pressable',
              saving ? 'bg-[var(--surface-recessed)] text-[var(--ink-muted)]' : 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)]')}>
            {saving && <Loader2 size={12} className="animate-spin" />}保存文稿
          </button>
        </div>
      </div>

      {/* 已保存的 AI 稿 */}
      {hasAiSaved && saved && (
        <SavedAiReview saved={saved} />
      )}

      {/* AI 生成 */}
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] p-4 space-y-3.5">
        <div className="flex items-center gap-2 flex-wrap">
          <Sparkles size={13} className="text-[var(--accent-ink)]" />
          <label className="section-label">AI 总结与复盘(可选)</label>
          <span className="flex-1" />
          {contextStatus?.prepared && contextStatus.sources_changed && (
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] font-medium">
              <RefreshCcwDot size={11} />资料已有更新
            </span>
          )}
        </div>
        <p className="text-[11.5px] text-[var(--ink-tertiary)] leading-relaxed">
          流程:准备资料(固定快照并预览实际来源) → 确认范围 → 生成 → 检查来源与编辑 → 保存。生成前不会发起任何模型请求;不配置模型也能手写与保存回顾。
        </p>

        {/* 步骤 1:准备 */}
        <div className="flex items-center gap-2 flex-wrap">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 300))}
            placeholder="回顾重点(可选,至多 300 字)"
            className="flex-1 min-w-[200px] text-[12.5px] px-3 py-1.5 rounded-lg bg-[var(--surface-recessed)] border border-[var(--line-hairline)] focus:border-[var(--line-strong)] focus:bg-[var(--surface-elevated)] outline-none text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
          />
          <button onClick={handlePrepare} disabled={preparing || generating}
            className="text-[12px] font-medium px-3 py-1.5 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors pressable">
            {preparing ? <Loader2 size={12} className="animate-spin" /> : <RefreshCw size={12} />}
            {prepared ? '重新准备' : '准备资料'}
          </button>
        </div>

        {/* 步骤 2:来源预览 */}
        {prepared && (
          <PreparedPreview ctx={prepared} />
        )}

        {/* 步骤 3:生成 */}
        {prepared && !generating && session?.status !== 'done' && (
          <div className="flex items-center gap-2.5">
            <button onClick={handleGenerate}
              className="text-[12px] font-medium px-3.5 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] inline-flex items-center gap-1.5 transition-colors pressable">
              <Sparkles size={12} />生成回顾
            </button>
            <span className="text-[11px] text-[var(--ink-muted)]">同一范围同时只会有一个生成请求;离开页面再回来可接续。</span>
          </div>
        )}
        {generating && (
          <div className="flex items-center gap-2 text-[12px] text-[var(--ink-secondary)] tabular-nums">
            <Loader2 size={13} className="animate-spin text-[var(--accent-ink)]" />
            <span>已等待 {elapsed} 秒</span>
            {progressTail && <span className="text-[var(--ink-tertiary)] truncate max-w-[280px]">已生成 {progressTail.length} 字</span>}
            <span className="flex-1" />
            <button onClick={async () => {
              useReviewStore.getState().fail(scopeKey, '已取消');
              try {
                const db = await import('../lib/db');
                if (session?.requestId) await db.aiCancelRequest(session.requestId);
              } catch { /* 取消失败不影响本地状态 */ }
            }} className="text-[12px] px-2.5 py-1 rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors">
              取消
            </button>
          </div>
        )}
        {session?.status === 'error' && (
          <p className="text-[12px] text-[var(--signal-danger)]">生成失败:{session.error};已保存稿与手写内容不受影响,可重试或继续手写。</p>
        )}

        {/* 步骤 4:结果编辑 */}
        {session?.status === 'done' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 flex-wrap text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>AI 内容 · 模型 {session.modelSnapshot}</span>
              <span>· 快照 {session.prepared_at.slice(0, 16)}</span>
              <span className="flex-1" />
              {contextStatus?.prepared && contextStatus.sources_changed && (
                <span className="text-[var(--signal-warning)]">资料已有更新:可重新准备,或直接按此快照保存</span>
              )}
            </div>
            {SECTION_TITLES.map(({ key, label }) => (
              <div key={key}>
                <p className="section-label mb-1.5">{label}</p>
                <div className="space-y-1.5">
                  {session.sections[key].length === 0 && <p className="text-[12px] text-[var(--ink-muted)]">(无)</p>}
                  {session.sections[key].map((item, index) => (
                    <div key={index} className="rounded-lg border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40 px-3 py-2 space-y-1.5">
                      <textarea
                        value={item.text}
                        onChange={(e) => useReviewStore.getState().setItemText(scopeKey, key, index, e.target.value)}
                        rows={2}
                        className="w-full text-[13px] bg-transparent outline-none resize-y text-[var(--ink-primary)] leading-relaxed"
                      />
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {item.refs.map((ref) => {
                          const source = prepared?.sources.find((s) => s.ref_id === ref)
                            ?? saved?.source_status.find((s) => s.ref_id === ref);
                          return (
                            <span key={ref} title={source?.title ?? ref}
                              className="text-[10.5px] px-1.5 py-0.5 rounded-md bg-[var(--surface-active)] text-[var(--ink-secondary)] font-mono">
                              {ref}
                            </span>
                          );
                        })}
                        <span className="flex-1" />
                        <button onClick={() => useReviewStore.getState().removeItem(scopeKey, key, index)}
                          className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--signal-danger)] inline-flex items-center gap-0.5 transition-colors">
                          <X size={11} />移除
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
            <div className="flex items-center gap-2 flex-wrap">
              <button onClick={handleSaveAi} disabled={saving}
                className="text-[12px] font-medium px-3.5 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-45 inline-flex items-center gap-1.5 transition-colors pressable">
                {saving && <Loader2 size={12} className="animate-spin" />}保存 AI 回顾文稿
              </button>
              <button onClick={handleGenerate} className="text-[12px] px-3 py-1.5 rounded-lg border border-[var(--line-subtle)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors">
                重新生成
              </button>
              <span className="text-[11px] text-[var(--ink-muted)]">保存不会改动任何任务或今日安排;重新生成不会自动替换已保存稿。</span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function PreparedPreview({ ctx }: { ctx: PreparedReviewContext }) {
  const { totals } = ctx;
  return (
    <div className="rounded-lg bg-[var(--surface-recessed)]/65 border border-[var(--line-hairline)] px-3 py-2.5 space-y-2">
      <div className="flex items-center gap-2.5 flex-wrap text-[11px] text-[var(--ink-secondary)] tabular-nums">
        <span className="font-medium text-[var(--ink-primary)]">将带入:</span>
        <span>任务分组 {totals.included_root_groups}/{totals.total_root_groups}</span>
        <span>子任务事实 {totals.included_subtask_facts}/{totals.total_subtask_facts}</span>
        <span>记录 {totals.included_records}/{totals.total_records}</span>
        {totals.truncated_records > 0 && (
          <span className="text-[var(--signal-warning)]">单条截断 {totals.truncated_records} 条(全文仍在本机)</span>
        )}
        {(totals.total_root_groups > totals.included_root_groups || totals.total_records > totals.included_records) && (
          <span className="text-[var(--signal-warning)]">存在遗漏:可缩小日期或标签范围后重新准备</span>
        )}
      </div>
      <div className="max-h-48 overflow-y-auto scroll-popover pr-1 space-y-1.5">
        {ctx.groups.map((g) => (
          <div key={g.ref_id} className="text-[11px] text-[var(--ink-secondary)]">
            <span className="font-mono font-medium text-[var(--accent-ink)]">[{g.ref_id}]</span> {g.title}
            {[...g.root_facts, ...g.subtask_facts].map((f, i) => (
              <span key={f.ref_id + i} className="ml-2 text-[var(--ink-tertiary)]">
                {f.title}·{TRANSITION_LABELS[f.transition] ?? f.transition}({f.date})
              </span>
            ))}
          </div>
        ))}
        {ctx.records.map((r) => (
          <div key={r.ref_id} className="text-[11px] text-[var(--ink-secondary)] truncate">
            <span className="font-mono font-medium text-[var(--accent-ink)]">[{r.ref_id}]</span> {r.task_title}({r.record_date})
            {r.truncated && <span className="text-[var(--signal-warning)]">(截断)</span>}: {r.excerpt.slice(0, 80)}
          </div>
        ))}
        {ctx.groups.length === 0 && ctx.records.length === 0 && (
          <p className="text-[11px] text-[var(--ink-muted)]">该范围内没有任何任务事实或进展记录;生成不会发送空请求,可直接手写回顾。</p>
        )}
      </div>
    </div>
  );
}

function SavedAiReview({ saved }: { saved: SavedReview }) {
  const sections = saved.ai_sections;
  if (!sections) return null;
  const unavailable = saved.source_status.filter((s) => !s.available);
  return (
    <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] p-4 space-y-3">
      <div className="flex items-center gap-2 flex-wrap text-[11px] text-[var(--ink-muted)] tabular-nums">
        <Sparkles size={12} className="text-[var(--accent-ink)]" />
        <span className="font-medium text-[var(--ink-secondary)]">已保存的 AI 回顾</span>
        {saved.ai_model_snapshot && <span>· {saved.ai_model_snapshot}</span>}
        {saved.event_cutoff_at && <span>· 统计截止 {saved.event_cutoff_at.slice(0, 16)}</span>}
        {saved.prepared_at && <span>· 资料准备 {saved.prepared_at.slice(0, 16)}</span>}
        {saved.timezone_offset && <span>· UTC{saved.timezone_offset}</span>}
      </div>
      {saved.coverage_note && <p className="text-[11px] text-[var(--ink-tertiary)]">{saved.coverage_note}</p>}
      {unavailable.length > 0 && (
        <p className="text-[11px] text-[var(--signal-warning)]">
          {unavailable.length} 个来源已不可用(记录或任务被删除):文稿保留,可自行编辑或删除。
        </p>
      )}
      {SECTION_TITLES.map(({ key, label }) => (
        <div key={key}>
          <p className="section-label mb-1">{label}</p>
          <div className="space-y-1">
            {sections[key].length === 0 && <p className="text-[12px] text-[var(--ink-muted)]">(无)</p>}
            {sections[key].map((item, i) => (
              <div key={i} className="text-[13.5px] text-[var(--ink-primary)] leading-relaxed">
                <span>{item.text}</span>
                <span className="ml-1.5 text-[10.5px] font-mono text-[var(--accent-ink)]">{item.refs.join(' ')}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

function errorMessage(error: unknown): string {
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return '操作失败,请稍后重试';
}
