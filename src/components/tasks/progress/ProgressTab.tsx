import { useEffect, useMemo, useState } from 'react';
import { Pencil, Trash2, X, Check, MessageSquareText, History, ChevronLeft, ChevronRight, CornerDownRight } from 'lucide-react';

import { cn } from '../../../lib/cn';
import { todayISO, formatLocalTime } from '../../../lib/date';
import { DatePicker } from '../../shared/DatePicker';
import { useProgressDraftStore } from '../../../stores/progressDraftStore';
import {
  useCreateProgressRecord,
  useDeleteProgressRecord,
  useProgressEvents,
  useProgressRecords,
  useUpdateProgressRecord,
} from '../../../hooks/useProgress';
import { TRANSITION_LABELS, SOURCE_LABELS } from '../../../types/progress';
import type { ProgressRecord } from '../../../types/progress';

const MAX_CONTENT_CHARS = 2000;

export function ProgressTab({ taskId }: { taskId: string }) {
  const today = todayISO();
  const draft = useProgressDraftStore((s) => s.drafts[taskId]);
  const setDraft = useProgressDraftStore((s) => s.setDraft);
  const clearDraft = useProgressDraftStore((s) => s.clearDraft);
  const renewOperationId = useProgressDraftStore((s) => s.renewOperationId);

  useEffect(() => {
    useProgressDraftStore.getState().ensureDraft(taskId, todayISO());
  }, [taskId]);

  const createRecord = useCreateProgressRecord();
  const updateRecord = useUpdateProgressRecord();
  const deleteRecord = useDeleteProgressRecord();

  const [includeChildren, setIncludeChildren] = useState(false);
  const [view, setView] = useState<'records' | 'events'>('records');
  const filterKey = `${includeChildren ? 1 : 0}|${view}`;
  const [pageState, setPageState] = useState<{ key: string; page: number }>({ key: '', page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (next: number | ((prev: number) => number)) =>
    setPageState((prev) => ({
      key: filterKey,
      page: typeof next === 'function' ? next(prev.key === filterKey ? prev.page : 1) : next,
    }));

  const recordsQuery = useProgressRecords(taskId, includeChildren, view === 'records' ? page : 1);
  const eventsQuery = useProgressEvents(taskId, includeChildren, view === 'events' ? page : 1);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const charCount = (draft?.content ?? '').trim().length;
  const canSave = charCount > 0 && charCount <= MAX_CONTENT_CHARS && !createRecord.isPending;

  const handleSave = () => {
    if (!canSave || !draft) return;
    createRecord.mutate(
      {
        taskId,
        content: draft.content,
        recordDate: draft.recordDate,
        operationId: draft.operationId,
      },
      {
        onSuccess: () => clearDraft(taskId),
        onError: () => renewOperationId(taskId),
      },
    );
  };

  const records = recordsQuery.data;
  const events = eventsQuery.data;
  const activePage = view === 'records' ? records : events;
  const totalPages = activePage ? Math.max(1, Math.ceil(activePage.total / activePage.page_size)) : 1;

  return (
    <div className="space-y-5">
      {/* Input surface */}
      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50 p-3 space-y-2 focus-within:border-[var(--line-strong)] transition-colors">
        <textarea
          value={draft?.content ?? ''}
          onChange={(e) => setDraft(taskId, { content: e.target.value.slice(0, MAX_CONTENT_CHARS * 2) })}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); handleSave(); }
          }}
          rows={2}
          placeholder="随手记一句进展，例如：初稿完成，成本数据还在等同事回复"
          className="w-full text-[13px] leading-relaxed bg-transparent outline-none resize-none text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)]"
        />
        <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-[var(--line-hairline)]">
          <DatePicker
            value={draft?.recordDate ?? today}
            onChange={(val) => setDraft(taskId, { recordDate: val || today })}
            maxDate={today}
            allowClear={false}
            hideClear
            formatTriggerLabel={(val) => (val === today ? `今天 · ${val.slice(5)}` : val.slice(5))}
            triggerClassName="!px-2 !py-1 !rounded-md !text-[11.5px] !border-0 !bg-[var(--surface-recessed)] hover:!bg-[var(--surface-hover)] !text-[var(--ink-secondary)] hover:!text-[var(--ink-primary)] !font-medium !gap-1.5"
          />
          <span className="text-[11px] text-[var(--ink-tertiary)]/75">Ctrl+Enter 保存</span>
          {charCount >= MAX_CONTENT_CHARS * 0.8 && (
            <span className={cn('text-[11px] tabular-nums', charCount > MAX_CONTENT_CHARS ? 'text-[var(--signal-danger)] font-medium' : 'text-[var(--ink-tertiary)]')}>
              {charCount}/{MAX_CONTENT_CHARS}
            </span>
          )}
          <span className="flex-1" />
          <button
            type="button"
            onClick={handleSave}
            disabled={!canSave}
            className={cn(
              'inline-flex items-center gap-1 text-[12px] font-medium px-3 py-1 rounded-md transition-colors pressable',
              canSave
                ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] cursor-pointer'
                : 'bg-[var(--surface-recessed)] text-[var(--ink-muted)] cursor-not-allowed',
            )}
          >
            <Check size={12.5} />保存进展
          </button>
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="inline-flex rounded-lg bg-[var(--surface-recessed)] p-0.5">
          <button type="button" onClick={() => setView('records')}
            className={cn('inline-flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1 rounded-md transition-colors cursor-pointer',
              view === 'records' ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-[var(--card-shadow)]' : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]')}>
            <MessageSquareText size={12} />手写记录
          </button>
          <button type="button" onClick={() => setView('events')}
            className={cn('inline-flex items-center gap-1.5 text-[12px] font-medium px-2.5 py-1 rounded-md transition-colors cursor-pointer',
              view === 'events' ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-[var(--card-shadow)]' : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]')}>
            <History size={12} />状态事件
          </button>
        </div>
        <button
          type="button"
          role="checkbox"
          aria-checked={includeChildren}
          onClick={() => setIncludeChildren((prev) => !prev)}
          className={cn(
            'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] border transition-colors cursor-pointer select-none',
            includeChildren
              ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)] border-transparent font-medium'
              : 'bg-transparent text-[var(--ink-secondary)] border-[var(--line-subtle)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
          )}
        >
          <span
            className={cn(
              'w-3.5 h-3.5 rounded-[4px] flex items-center justify-center transition-colors',
              includeChildren
                ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)]'
                : 'border-[1.5px] border-[var(--line-strong)]',
            )}
          >
            {includeChildren && <Check size={9.5} strokeWidth={2.5} />}
          </span>
          <span>含子任务</span>
        </button>
      </div>

      {/* Timeline */}
      {view === 'records' ? (
        <RecordsTimeline
          query={recordsQuery}
          editingId={editingId}
          editContent={editContent}
          onEditStart={(record) => { setEditingId(record.id); setEditContent(record.content); }}
          onEditContent={setEditContent}
          onEditCancel={() => setEditingId(null)}
          onEditSave={(record) => {
            updateRecord.mutate(
              { recordId: record.id, content: editContent, recordDate: record.record_date, expectedVersion: record.version, operationId: `edit-${record.id}-${Date.now()}` },
              { onSuccess: () => setEditingId(null) },
            );
          }}
          confirmDeleteId={confirmDeleteId}
          onAskDelete={(id) => setConfirmDeleteId(id)}
          onCancelDelete={() => setConfirmDeleteId(null)}
          onConfirmDelete={(record) => {
            deleteRecord.mutate(
              { recordId: record.id, expectedVersion: record.version, taskId: record.task_id },
              { onSuccess: () => setConfirmDeleteId(null) },
            );
          }}
          updating={updateRecord.isPending}
          deleting={deleteRecord.isPending}
        />
      ) : (
        <EventsTimeline query={eventsQuery} />
      )}

      {/* Pagination */}
      {activePage && activePage.total > activePage.page_size && (
        <div className="flex items-center justify-center gap-3 text-[12px] text-[var(--ink-secondary)] tabular-nums">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}
            className="p-1 rounded-md hover:bg-[var(--surface-hover)] disabled:opacity-30 disabled:cursor-not-allowed" aria-label="上一页">
            <ChevronLeft size={14} />
          </button>
          <span>第 {page} / {totalPages} 页 · 共 {activePage.total} 条</span>
          <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}
            className="p-1 rounded-md hover:bg-[var(--surface-hover)] disabled:opacity-30 disabled:cursor-not-allowed" aria-label="下一页">
            <ChevronRight size={14} />
          </button>
        </div>
      )}
    </div>
  );
}

function backfillBadge(record: ProgressRecord): boolean {
  return record.record_date < record.created_at.slice(0, 10);
}

function RecordsTimeline({
  query, editingId, editContent, onEditStart, onEditContent, onEditCancel, onEditSave,
  confirmDeleteId, onAskDelete, onCancelDelete, onConfirmDelete, updating, deleting,
}: {
  query: ReturnType<typeof useProgressRecords>;
  editingId: string | null;
  editContent: string;
  onEditStart: (record: ProgressRecord) => void;
  onEditContent: (content: string) => void;
  onEditCancel: () => void;
  onEditSave: (record: ProgressRecord) => void;
  confirmDeleteId: string | null;
  onAskDelete: (id: string) => void;
  onCancelDelete: () => void;
  onConfirmDelete: (record: ProgressRecord) => void;
  updating: boolean;
  deleting: boolean;
}) {
  const items = useMemo(() => query.data?.items ?? [], [query.data]);

  if (query.isLoading) {
    return <p className="text-[12px] text-[var(--ink-tertiary)] text-center py-6">加载中…</p>;
  }
  if (items.length === 0) {
    return (
      <div className="py-8 text-center">
        <p className="text-[12.5px] text-[var(--ink-tertiary)]">还没有手写进展；不记录也完全不影响任务使用。</p>
      </div>
    );
  }
  return (
    <div className="divide-y divide-[var(--line-hairline)]">
      {items.map((record) => (
        <div key={record.id} className="py-3 first:pt-1 group">
          <div className="flex items-center gap-2 text-[11.5px] text-[var(--ink-tertiary)] mb-1.5 flex-wrap">
            <span className="font-medium tabular-nums text-[var(--ink-secondary)]">{record.record_date}</span>
            {backfillBadge(record) && (
              <span className="px-1.5 py-px rounded bg-[var(--signal-warning-soft)] text-[var(--signal-warning)] text-[10.5px] font-medium">补记</span>
            )}
            {record.is_subtask && (
              <span className="inline-flex items-center gap-0.5 text-[var(--accent-ink)]">
                <CornerDownRight size={11} />
                {record.task_deleted ? '子任务(已删除)' : `子任务 · ${record.task_title ?? ''}`}
              </span>
            )}
            {!record.is_subtask && record.task_deleted && <span>任务已删除</span>}
            <span className="flex-1" />
            <span className="tabular-nums">记录于 {formatLocalTime(record.created_at)}</span>
            {editingId !== record.id && (
              <span className="inline-flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                <button onClick={() => onEditStart(record)} title="编辑"
                  className="p-1 rounded text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]">
                  <Pencil size={12} />
                </button>
                {confirmDeleteId === record.id ? (
                  <span className="inline-flex items-center gap-1">
                    <button onClick={() => onConfirmDelete(record)} disabled={deleting}
                      className="text-[11px] px-1.5 py-0.5 rounded bg-[var(--action-danger)] text-[var(--action-danger-ink)] disabled:opacity-50">
                      {deleting ? '删除中' : '确认删除'}
                    </button>
                    <button onClick={onCancelDelete} className="text-[11px] px-1.5 py-0.5 rounded text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)]">
                      取消
                    </button>
                  </span>
                ) : (
                  <button onClick={() => onAskDelete(record.id)} title="删除"
                    className="p-1 rounded text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)]">
                    <Trash2 size={12} />
                  </button>
                )}
              </span>
            )}
          </div>
          {editingId === record.id ? (
            <div className="space-y-2">
              <textarea
                value={editContent}
                onChange={(e) => onEditContent(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); onEditSave(record); }
                }}
                rows={3}
                autoFocus
                className="w-full text-[13px] px-2.5 py-2 rounded-lg bg-[var(--surface-recessed)]/60 border border-[var(--line-strong)] outline-none resize-none text-[var(--ink-primary)]"
              />
              <div className="flex items-center gap-2">
                <span className={cn('text-[11px] tabular-nums', editContent.trim().length > MAX_CONTENT_CHARS ? 'text-[var(--signal-danger)]' : 'text-[var(--ink-tertiary)]')}>
                  {editContent.trim().length}/{MAX_CONTENT_CHARS}
                </span>
                <span className="flex-1" />
                <button onClick={onEditCancel} className="text-[12px] px-2.5 py-1 rounded-md text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] inline-flex items-center gap-1">
                  <X size={12} />取消
                </button>
                <button onClick={() => onEditSave(record)} disabled={updating || !editContent.trim() || editContent.trim().length > MAX_CONTENT_CHARS}
                  className="text-[12px] px-2.5 py-1 rounded-md bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 inline-flex items-center gap-1 font-medium">
                  <Check size={12} />{updating ? '保存中' : '保存修改'}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-[13.5px] leading-relaxed text-[var(--ink-primary)] whitespace-pre-wrap break-words">{record.content}</p>
          )}
        </div>
      ))}
    </div>
  );
}

function EventsTimeline({ query }: { query: ReturnType<typeof useProgressEvents> }) {
  const items = query.data?.items ?? [];
  if (query.isLoading) {
    return <p className="text-[12px] text-[var(--ink-tertiary)] text-center py-6">加载中…</p>;
  }
  if (items.length === 0) {
    return (
      <div className="py-8 text-center">
        <p className="text-[12.5px] text-[var(--ink-tertiary)]">暂无本机状态事件（完成、重开、挂起等操作会自动留痕）。</p>
      </div>
    );
  }
  return (
    <div className="divide-y divide-[var(--line-hairline)]">
      {items.map((event) => (
        <div key={event.id} className="flex items-center gap-3 py-2.5">
          <span className={cn(
            'w-[6px] h-[6px] rounded-full flex-shrink-0',
            event.transition === 'complete' ? 'bg-[var(--signal-success)]' : event.transition === 'reopen' ? 'bg-[var(--signal-warning)]' : 'bg-[var(--ink-muted)]',
          )} />
          <div className="flex-1 min-w-0">
            <p className={cn('text-[13px] truncate', event.task_deleted ? 'text-[var(--ink-tertiary)]' : 'text-[var(--ink-primary)]')}>
              {event.task_deleted ? `${event.title_snapshot}(任务已删除)` : event.title_snapshot}
              {event.task_id !== event.root_task_id && <span className="text-[var(--accent-ink)]"> · 子任务</span>}
            </p>
            <p className="text-[11px] tabular-nums text-[var(--ink-tertiary)] mt-0.5">
              {event.occurred_at.slice(0, 16)} · {SOURCE_LABELS[event.source] ?? event.source}
            </p>
          </div>
          <span className="text-[12px] font-medium text-[var(--ink-secondary)] flex-shrink-0">
            {TRANSITION_LABELS[event.transition] ?? event.transition}
          </span>
        </div>
      ))}
    </div>
  );
}
