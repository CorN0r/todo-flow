import { useState, useCallback, useEffect, useRef, useMemo, Suspense, lazy, type CSSProperties } from 'react';
import { motion } from 'motion/react';
import { X, Flag, Trash2, Sun, SunDim, Pin, Repeat, Tag, Check } from 'lucide-react';
import { cn } from '../../lib/cn';
import { todayISO, formatLocalTime } from '../../lib/date';
import { priorityColors, priorityLabels } from '../../lib/priority';
import { useUpdateTask, useDeleteTask, useCreateTask, useToggleMyDay } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useUIStore } from '../../stores/uiStore';
import { toast } from 'sonner';
import { Portal } from '../shared/Portal';
import type { Task, UpdateTaskInput } from '../../types/task';
import type { Tag as TagType } from '../../types/tag';
import { formatRecurrence, parseRecurrence, serializeRecurrence, type RecurrenceConfig } from '../../lib/recurrence';
import { DatePicker } from '../shared/DatePicker';

const RichTextEditor = lazy(() => import('../shared/RichTextEditor').then((m) => ({ default: m.RichTextEditor })));

const tagsEqual = (a: string[], b: string[]) => a.length === b.length && a.every((t) => b.includes(t));

interface ExpandedNoteProps {
  task: Task;
  colors: {
    bg: string;
    border: string;
    darkBg: string;
    darkBorder: string;
    accent?: string;
    darkAccent?: string;
    divider?: string;
    darkDivider?: string;
    glassBg?: string;
    glassBorder?: string;
    tape?: string;
    darkTape?: string;
    topGlow?: string;
    darkTopGlow?: string;
  };
  colorIdx: number;
  rotation: number;
  onClose: () => void;
  isDark: boolean;
}

export function ExpandedNote({ task, colors, rotation, onClose, isDark }: ExpandedNoteProps) {
  const theme = useUIStore((s) => s.theme);
  const isGlass = theme === 'glass';
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const createTask = useCreateTask();
  const toggleMyDay = useToggleMyDay();
  const { data: tags } = useTags();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [localTitle, setLocalTitle] = useState(task.title);
  const [localDescription, setLocalDescription] = useState(task.description);
  const [localPriority, setLocalPriority] = useState(task.priority);
  const [localDueDate, setLocalDueDate] = useState(task.due_date || '');
  const [localTagIds, setLocalTagIds] = useState<string[]>(task.tag_ids || []);
  const [localRecurrence, setLocalRecurrence] = useState(task.recurrence || '');
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const tagBtnRef = useRef<HTMLButtonElement>(null);
  const lastSyncedRef = useRef({ tag_ids: task.tag_ids || [], due_date: task.due_date || '', recurrence: task.recurrence || '' });

  useEffect(() => {
    const prev = lastSyncedRef.current;
    setLocalTagIds((cur) => tagsEqual(cur, prev.tag_ids) ? [...(task.tag_ids || [])] : cur);
    setLocalDueDate((cur) => cur === prev.due_date ? (task.due_date || '') : cur);
    setLocalRecurrence((cur) => cur === prev.recurrence ? (task.recurrence || '') : cur);
    lastSyncedRef.current = { tag_ids: task.tag_ids || [], due_date: task.due_date || '', recurrence: task.recurrence || '' };
  }, [task.id, task.tag_ids, task.due_date, task.recurrence]);

  const tagMap = useMemo(() => {
    if (!tags) return new Map();
    return new Map(tags.map((t) => [t.id, t]));
  }, [tags]);
  const localTags = (localTagIds || []).map((id) => tagMap.get(id)).filter((t): t is TagType => !!t);
  const noteBg = isDark ? colors.darkBg : colors.bg;
  const noteBorder = isGlass ? (colors.glassBorder || colors.darkBorder) : (isDark ? colors.darkBorder : colors.border);
  const noteDivider = isDark ? (colors.darkDivider || 'var(--line-hairline)') : (colors.divider || 'var(--line-hairline)');
  const fallbackAccent = (isDark ? colors.darkAccent : colors.accent) || colors.accent;
  const noteTape = (isDark ? colors.darkTape : colors.tape)
    || (fallbackAccent ? `color-mix(in srgb, ${fallbackAccent} 62%, transparent)` : (isDark ? 'rgba(255, 255, 255, 0.24)' : 'rgba(20, 20, 19, 0.14)'));
  const tapeEdge = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.45)';
  const topGlow = isDark ? colors.darkTopGlow : colors.topGlow;
  const bgLayers = [topGlow, isGlass ? colors.glassBg : undefined].filter(Boolean).join(', ');
  const tapeTilt = rotation || -1.5;
  const scrollVars = {
    '--note-scroll-thumb': isDark ? 'rgba(255, 255, 255, 0.20)' : 'rgba(60, 50, 32, 0.20)',
    '--note-scroll-thumb-hover': isDark ? 'rgba(255, 255, 255, 0.38)' : 'rgba(60, 50, 32, 0.38)',
  } as CSSProperties;
  const chipTint = isDark
    ? 'bg-white/[0.09] hover:bg-white/[0.15]'
    : 'bg-black/[0.045] hover:bg-black/[0.08]';
  const quietActionTint = isDark
    ? 'text-[var(--ink-primary)]/70 hover:text-[var(--ink-primary)] hover:bg-white/[0.09]'
    : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-black/[0.05]';

  const handleUpdate = useCallback((patch: { [K in keyof UpdateTaskInput]?: UpdateTaskInput[K] }) => {
    updateTask.mutate({ id: task.id, ...patch });
  }, [task.id, updateTask]);

  const toggleTag = useCallback((tagId: string) => {
    setLocalTagIds((prev) => {
      const next = prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId];
      handleUpdate({ tag_ids: next });
      return next;
    });
  }, [handleUpdate]);

  const cycleRecurrence = useCallback(() => {
    const types: (RecurrenceConfig['type'] | '')[] = ['', 'daily', 'weekly', 'monthly'];
    const config = parseRecurrence(localRecurrence || '');
    const currentType = config?.type || '';
    const currentIndex = types.indexOf(currentType);
    const nextType = types[(currentIndex + 1) % types.length];
    const nextRec = nextType ? serializeRecurrence({ type: nextType, interval: 1 }) : '';
    setLocalRecurrence(nextRec);
    handleUpdate({ recurrence: nextRec });
  }, [localRecurrence, handleUpdate]);

  const handleDelete = () => {
    if ((task.children?.length || 0) > 0) {
      setShowDeleteConfirm(true);
      return;
    }
    doDelete();
  };

  const doDelete = () => {
    onClose();
    const deleted = task;
    const deletedChildren = task.children || [];
    deleteTask.mutate(task.id, {
      onSuccess: () => {
        toast.success(() => (
          <span>任务已删除 &middot; <button onClick={async () => { const parent = await createTask.mutateAsync({ title: deleted.title, description: deleted.description, priority: deleted.priority, due_date: deleted.due_date || undefined, tag_ids: deleted.tag_ids, parent_task_id: deleted.parent_task_id || undefined }); for (const child of deletedChildren) { await createTask.mutateAsync({ title: child.title, description: child.description, parent_task_id: parent.id }); } toast.dismiss(); }} className="font-semibold underline underline-offset-2 px-1 text-xs">撤销</button></span>
        ), { duration: 8000 });
      },
    });
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.14 }}
      className="fixed inset-0 z-[250] flex items-center justify-center p-6"
      onClick={onClose}
    >
      <div className="absolute inset-0 bg-[var(--scrim)] backdrop-blur-[2px]" />

      <motion.div
        initial={{ scale: 0.96, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.96, opacity: 0 }}
        transition={{ duration: 0.18, ease: [0.23, 1, 0.32, 1] }}
        className="relative z-10 w-full max-w-xl pt-3"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Full-scale translucent Washi masking tape straddling the top edge */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[2px] z-20 w-[104px] h-[22px] washi-tape"
          style={{
            transform: `translateX(-50%) rotate(${tapeTilt}deg)`,
            background: noteTape,
            borderTop: `1px solid ${tapeEdge}`,
            borderBottom: `1px solid ${tapeEdge}`,
            boxShadow: isDark ? '0 4px 10px rgba(0, 0, 0, 0.28)' : '0 3px 8px rgba(30, 24, 14, 0.14)',
          }}
        />

        <div
          className="w-full max-h-[82vh] flex flex-col rounded-2xl border overflow-hidden"
          style={{
            backgroundColor: noteBg,
            backgroundImage: bgLayers || undefined,
            borderColor: noteBorder,
            boxShadow: isDark
              ? '0 28px 64px -12px rgba(0, 0, 0, 0.64), inset 0 1px 0 rgba(255, 255, 255, 0.14)'
              : '0 24px 60px -12px rgba(28, 24, 16, 0.22), 0 4px 16px rgba(28, 24, 16, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.68)',
          }}
        >
        {/* Fixed Header */}
        <div className="shrink-0 flex items-center justify-between px-6 pt-5 pb-2.5">
          <div className="flex items-center gap-2">
            <button onClick={() => { handleUpdate({ is_completed: !task.is_completed }); }}
              className={cn(
                'w-5 h-5 rounded-full border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors pressable',
                task.is_completed
                  ? 'bg-[var(--action-primary)] border-[var(--action-primary)] text-[var(--action-primary-ink)]'
                  : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
              )}>
              {task.is_completed && <svg width="10" height="10" viewBox="0 0 12 12" fill="none"><path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg>}
            </button>
            <button onClick={() => { toggleMyDay(task, task.my_day_date !== todayISO()); }}
              className={cn(
                'inline-flex items-center gap-1 text-[12px] px-2 py-1 rounded-md transition-colors',
                task.my_day_date === todayISO()
                  ? 'text-[var(--signal-warning)] bg-[var(--signal-warning-soft)] font-medium'
                  : quietActionTint,
              )}>
              {task.my_day_date === todayISO() ? <SunDim size={12.5} /> : <Sun size={12.5} />}我的一天
            </button>
            <button onClick={() => { handleUpdate({ is_pinned: !task.is_pinned }); }}
              className={cn(
                'inline-flex items-center gap-1 text-[12px] px-2 py-1 rounded-md transition-colors',
                task.is_pinned
                  ? cn('text-[var(--ink-primary)] font-medium', chipTint)
                  : quietActionTint,
              )}>
              <Pin size={12} />{task.is_pinned ? '已置顶' : '置顶'}
            </button>
          </div>
          <button onClick={onClose} className={cn('p-1.5 rounded-lg transition-colors', quietActionTint)} aria-label="关闭">
            <X size={16} />
          </button>
        </div>

        {/* Fixed Title */}
        <div className="shrink-0 px-6 mb-3">
          <input value={localTitle} onChange={(e) => setLocalTitle(e.target.value)}
            onBlur={() => { if (localTitle.trim() !== task.title) handleUpdate({ title: localTitle.trim() }); }}
            className={cn(
              'w-full text-[20px] font-semibold tracking-[-0.02em] bg-transparent outline-none pb-0.5 break-all text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)]',
              task.is_completed && 'line-through opacity-55',
            )}
            placeholder="任务标题" />
        </div>

        {/* Fixed Attributes strip */}
        <div
          className="shrink-0 px-6 pb-3.5 border-b flex flex-wrap items-center gap-1.5"
          style={{ borderColor: noteDivider }}
        >
          <button onClick={() => { const next = (localPriority + 1) % 5; setLocalPriority(next); handleUpdate({ priority: next }); }}
            className={cn(
              'inline-flex items-center gap-1 text-[12px] px-2 py-1 rounded-md font-medium transition-colors cursor-pointer',
              chipTint,
              localPriority > 0 ? priorityColors[localPriority] : (isDark ? 'text-[var(--ink-primary)]/75' : 'text-[var(--ink-secondary)]'),
            )}>
            <Flag size={11.5} />{priorityLabels[localPriority]}
          </button>

          {localTags.map((t) => (
            <span key={t.id} onClick={() => {
              const rect = tagBtnRef.current?.getBoundingClientRect();
              setMenuPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
              setShowTagPicker(true);
            }}
              className={cn(
                'inline-flex items-center gap-1.5 text-[12px] px-2 py-1 rounded-md font-medium text-[var(--ink-primary)] cursor-pointer transition-colors',
                chipTint,
              )}>
              <span className="w-[6px] h-[6px] rounded-full opacity-90" style={{ backgroundColor: t.color }} />
              {t.name}
              <span onClick={(e) => { e.stopPropagation(); const next = localTagIds.filter((id) => id !== t.id); setLocalTagIds(next); handleUpdate({ tag_ids: next }); }}
                className="opacity-55 hover:opacity-100 transition-opacity cursor-pointer"><X size={11} /></span>
            </span>
          ))}
          <button ref={tagBtnRef} onClick={() => {
            const rect = tagBtnRef.current?.getBoundingClientRect();
            setMenuPos(rect ? { top: rect.bottom + 6, left: rect.left } : null);
            setShowTagPicker(!showTagPicker);
          }}
            className={cn('inline-flex items-center gap-1 text-[12px] px-2 py-1 rounded-md transition-colors', quietActionTint)}>
            <Tag size={11.5} />{localTags.length > 0 ? '添加' : '标签'}
          </button>
          {showTagPicker && (
            <Portal>
              <div className="fixed inset-0 z-[260]" onClick={() => setShowTagPicker(false)} />
              <div className="fixed z-[270] popover-surface border rounded-xl p-1 min-w-[164px]"
                style={menuPos ?? { top: 0, left: 0 }}>
                {tags?.map((t) => {
                  const active = localTagIds.includes(t.id);
                  return (
                    <button key={t.id} onClick={() => { toggleTag(t.id); }}
                      className={cn(
                        'w-full text-left px-2.5 py-1.5 rounded-lg text-[13px] flex items-center gap-2 transition-colors',
                        active ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium' : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                      )}>
                      <span className="w-[7px] h-[7px] rounded-full opacity-85" style={{ backgroundColor: t.color }} />{t.name}
                      {active && <Check size={13} className="ml-auto text-[var(--ink-primary)]" />}
                    </button>
                  );
                })}
              </div>
            </Portal>
          )}

          <DatePicker
            value={localDueDate}
            onChange={(val) => { setLocalDueDate(val); handleUpdate({ due_date: val }); }}
            iconOnly="label"
            triggerClassName={localDueDate ? chipTint : quietActionTint}
          />

          <button onClick={cycleRecurrence} className={cn(
            'inline-flex items-center gap-1 text-[12px] px-2 py-1 rounded-md transition-colors cursor-pointer',
            localRecurrence ? cn('text-[var(--ink-primary)] font-medium', chipTint) : quietActionTint,
          )}>
            <Repeat size={11.5} />{formatRecurrence(localRecurrence)}
          </button>
        </div>

        {/* Scrollable Description — inset floating scrollbar strictly between dividers */}
        <div
          className="flex-1 min-h-0 overflow-y-auto note-scroll px-6 py-3.5"
          style={scrollVars}
        >
          <Suspense fallback={<div className="h-28 flex items-center justify-center text-[12px] text-[var(--ink-tertiary)]">加载编辑器…</div>}>
            <RichTextEditor
              key={task.id}
              value={localDescription}
              onChange={(html) => { setLocalDescription(html); handleUpdate({ description: html }); }}
              placeholder="添加描述..."
              variant="sticky"
            />
          </Suspense>
        </div>

        {/* Fixed Footer */}
        <div
          className={cn(
            'shrink-0 px-6 py-3 flex items-center justify-between border-t',
            isDark ? 'bg-black/[0.14]' : 'bg-black/[0.02]',
          )}
          style={{ borderColor: noteDivider }}
        >
          <span className={cn('text-[11px] tabular-nums', isDark ? 'text-[var(--ink-primary)]/65' : 'text-[var(--ink-tertiary)]')}>
            创建于 {formatLocalTime(task.created_at)}
          </span>
          <button onClick={handleDelete}
            className={cn(
              'flex items-center gap-1 text-[12px] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors px-2 py-1 rounded-md',
              isDark ? 'text-[var(--ink-primary)]/70' : 'text-[var(--ink-tertiary)]',
            )}>
            <Trash2 size={12.5} />删除
          </button>
        </div>
        </div>
      </motion.div>

      {showDeleteConfirm && (
        <Portal>
          <div className="fixed inset-0 z-[300] bg-[var(--scrim)] flex items-center justify-center" onClick={() => setShowDeleteConfirm(false)}>
            <div className="popover-surface border rounded-xl p-6 mx-4 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
              <p className="text-[14.5px] text-[var(--ink-primary)] mb-1.5 font-semibold">确认删除</p>
              <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed mb-5">此任务包含 {task.children?.length || 0} 个子任务，删除后将一并移除，不可恢复。</p>
              <div className="flex justify-end gap-2">
                <button onClick={() => setShowDeleteConfirm(false)}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">取消</button>
                <button onClick={() => { setShowDeleteConfirm(false); doDelete(); }}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--signal-danger)] text-white hover:opacity-90 transition-opacity font-medium">删除</button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </motion.div>
  );
}
