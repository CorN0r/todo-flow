import { useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Bell, CalendarDays, Check, Flag, Pencil, Plus, Repeat, Sun, Trash2, X } from 'lucide-react';
import {
  useClearTaskReminders,
  useCreateTask,
  useCreateTaskReminder,
  useDeleteTask,
  useTask,
  useUpdateTask,
} from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { cn } from '../../lib/cn';
import { stripHtml } from '../../lib/html';
import { getSubtaskProgress } from '../../lib/subtask';
import { parseRecurrence, serializeRecurrence } from '../../lib/recurrence';
import { invalidateTask } from '../../lib/queryKeys';
import type { Task } from '../../domain/models/task';
import type { TagWithCount } from '../../types/tag';
import { MobileBottomSheet, MobileChip, MobileEmptyState, MobileSyncBadge } from './MobilePrimitives';

type RecurrenceChoice = '' | 'daily' | 'weekly' | 'monthly' | 'yearly';
type ReminderChoice = '' | 'at_due_time' | '5m' | '1h' | '1d';

interface DetailForm {
  title: string;
  description: string;
  priority: number;
  dueDate: string;
  tagIds: string[];
  reminder: ReminderChoice;
  recurrence: RecurrenceChoice;
  isCompleted: boolean;
  myDay: boolean;
}

const T = {
  taskDetail: '任务详情',
  loading: '正在加载',
  missing: '任务不存在',
  title: '标题',
  description: '描述',
  save: '保存修改',
  saving: '保存中',
  deleteTask: '删除任务',
  complete: '完成任务',
  reopen: '重新打开',
  dueDate: '到期日',
  noDate: '无日期',
  noTag: '无标签',
  today: '今天',
  tomorrow: '明天',
  priority: '优先级',
  reminder: '提醒',
  tag: '标签',
  recurrence: '重复',
  myDay: '加入我的一天',
  syncState: '同步状态',
  subtasks: '子任务',
  addSubtask: '新增子任务',
  subtaskPlaceholder: '写下子任务',
  twoLevelLimit: '子任务不能再继续添加下一层',
  noSubtasks: '还没有子任务',
  localFirstHint: '本地保存后会继续排队同步',
};

const priorityOptions = [
  { value: 0, label: '无' },
  { value: 1, label: '低' },
  { value: 2, label: '中' },
  { value: 3, label: '高' },
  { value: 4, label: '紧急' },
];

const reminderOptions: { value: ReminderChoice; label: string }[] = [
  { value: '', label: '无提醒' },
  { value: 'at_due_time', label: '到期时' },
  { value: '5m', label: '提前 5 分钟' },
  { value: '1h', label: '提前 1 小时' },
  { value: '1d', label: '提前 1 天' },
];

const recurrenceOptions: { value: RecurrenceChoice; label: string }[] = [
  { value: '', label: '不重复' },
  { value: 'daily', label: '每天' },
  { value: 'weekly', label: '每周' },
  { value: 'monthly', label: '每月' },
  { value: 'yearly', label: '每年' },
];

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function tomorrowISO() {
  return new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function flattenTags(tags: TagWithCount[]): TagWithCount[] {
  return tags.flatMap((tag) => [tag, ...flattenTags(tag.children ?? [])]);
}

function recurrenceToChoice(value?: string | null): RecurrenceChoice {
  const parsed = parseRecurrence(value ?? '');
  if (!parsed || parsed.interval !== 1) return '';
  return parsed.type;
}

function choiceToRecurrence(value: RecurrenceChoice) {
  if (!value) return '';
  return serializeRecurrence({ type: value, interval: 1 });
}

function formFromTask(task: Task): DetailForm {
  return {
    title: task.title,
    description: task.description ?? '',
    priority: task.priority,
    dueDate: task.due_date ?? '',
    tagIds: task.tag_ids ?? [],
    reminder: (task.reminder ?? '') as ReminderChoice,
    recurrence: recurrenceToChoice(task.recurrence),
    isCompleted: task.is_completed,
    myDay: task.my_day_date === todayISO(),
  };
}

function fieldLabelClass() {
  return 'mb-2 block text-[var(--mobile-font-caption)] font-medium leading-5 text-[var(--mobile-color-text-muted)]';
}

function fieldClass() {
  return 'min-h-12 w-full rounded-[var(--mobile-radius-md)] border border-[var(--mobile-color-border)] bg-[var(--mobile-color-surface)] px-4 text-[var(--mobile-font-body)] leading-6 text-[var(--mobile-color-text)] outline-none focus:border-[var(--mobile-color-primary)]';
}

export function MobileTaskDetailSheet({
  taskId,
  open,
  onClose,
}: {
  taskId: string | null;
  open: boolean;
  onClose: () => void;
}) {
  const { data: detail, isLoading, isError } = useTask(open ? taskId : null);
  const { data: tags = [] } = useTags();
  const task = detail?.task;
  const children = detail?.children ?? [];
  const allTags = useMemo(() => flattenTags(tags), [tags]);

  if (!open || !taskId) return null;

  return (
    <MobileBottomSheet title={T.taskDetail} open onClose={onClose}>
      <div className="mobile-detail-enter space-y-5 pb-2" data-motion="mobile-task-detail">
        {isLoading && <MobileEmptyState title={T.loading} />}
        {(isError || (!isLoading && !task)) && <MobileEmptyState title={T.missing} />}

        {task && (
          <TaskDetailForm
            key={`${task.id}:${task.updated_at ?? ''}`}
            task={task}
            childrenTasks={children}
            allTags={allTags}
            onClose={onClose}
          />
        )}
      </div>
    </MobileBottomSheet>
  );
}

interface TaskDetailFormProps {
  task: Task;
  childrenTasks: Task[];
  allTags: TagWithCount[];
  onClose: () => void;
}

function TaskDetailForm({ task, childrenTasks, allTags, onClose }: TaskDetailFormProps) {
  const queryClient = useQueryClient();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const createTask = useCreateTask();
  const createReminder = useCreateTaskReminder();
  const clearReminders = useClearTaskReminders();
  const [form, setForm] = useState<DetailForm>(() => formFromTask(task));
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [subtaskDescription, setSubtaskDescription] = useState('');
  const [editingSubtaskId, setEditingSubtaskId] = useState<string | null>(null);
  const [editSubtaskTitle, setEditSubtaskTitle] = useState('');
  const [editSubtaskDesc, setEditSubtaskDesc] = useState('');
  const [editSubtaskDue, setEditSubtaskDue] = useState('');

  const syncStatus = (task as Task & { sync_status?: string | null }).sync_status;
  const canAddSubtask = !task.parent_task_id;
  const subtaskProgress = useMemo(() => getSubtaskProgress(childrenTasks), [childrenTasks]);
  const isBusy = updateTask.isPending || deleteTask.isPending || createTask.isPending || clearReminders.isPending || createReminder.isPending;

  const updateForm = (patch: Partial<DetailForm>) => {
    setForm((current) => ({ ...current, ...patch }));
  };

  const save = async () => {
    if (!form.title.trim()) return;
    await updateTask.mutateAsync({
      id: task.id,
      title: form.title.trim(),
      description: form.description,
      is_completed: form.isCompleted,
      priority: form.priority,
      due_date: form.dueDate || null,
      tag_ids: form.tagIds,
      reminder: form.reminder || null,
      recurrence: choiceToRecurrence(form.recurrence),
      my_day_date: form.myDay ? todayISO() : null,
    });

    if ((task.reminder ?? '') !== form.reminder) {
      await clearReminders.mutateAsync(task.id);
      if (form.reminder) {
        await createReminder.mutateAsync({
          taskId: task.id,
          offset: form.reminder,
          dueDate: form.dueDate || undefined,
        });
      }
    }
  };

  const toggleComplete = async () => {
    const next = !form.isCompleted;
    updateForm({ isCompleted: next });
    await updateTask.mutateAsync({ id: task.id, is_completed: next });
  };

  const removeTask = async () => {
    await deleteTask.mutateAsync(task.id);
    onClose();
  };

  const addSubtask = async () => {
    const title = subtaskTitle.trim();
    if (!canAddSubtask || !title) return;
    const desc = subtaskDescription.trim();
    await createTask.mutateAsync({
      title,
      ...(desc ? { description: desc } : {}),
      parent_task_id: task.id,
    });
    setSubtaskTitle('');
    setSubtaskDescription('');
    await invalidateTask(queryClient, task.id);
  };

  const startEditSubtask = (child: Task) => {
    setEditingSubtaskId(child.id);
    setEditSubtaskTitle(child.title);
    setEditSubtaskDesc(stripHtml(child.description ?? ''));
    setEditSubtaskDue(child.due_date?.slice(0, 10) ?? '');
  };

  const saveEditSubtask = async (child: Task) => {
    const nextTitle = editSubtaskTitle.trim();
    if (!nextTitle) return;
    await updateTask.mutateAsync({
      id: child.id,
      title: nextTitle,
      description: editSubtaskDesc.trim(),
      due_date: editSubtaskDue || null,
    });
    setEditingSubtaskId(null);
    await invalidateTask(queryClient, task.id);
  };

  const toggleSubtask = async (child: Task) => {
    await updateTask.mutateAsync({ id: child.id, is_completed: !child.is_completed });
    await invalidateTask(queryClient, task.id);
  };

  const deleteSubtask = async (child: Task) => {
    if (editingSubtaskId === child.id) setEditingSubtaskId(null);
    await deleteTask.mutateAsync(child.id);
    await invalidateTask(queryClient, task.id);
  };

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[var(--mobile-radius-md)] border border-[var(--mobile-color-border)] bg-[var(--mobile-color-surface)] px-3 py-2">
        <span className="text-[var(--mobile-font-caption)] font-medium leading-5 text-[var(--mobile-color-text-muted)]">
          {T.syncState}
        </span>
        <div className="flex min-h-8 items-center gap-2">
          <MobileSyncBadge status={syncStatus ?? 'pending'} />
          <span className="text-[11px] leading-4 text-[var(--mobile-color-text-subtle)]">{T.localFirstHint}</span>
        </div>
      </div>

      <button
        type="button"
        onClick={toggleComplete}
        className={cn(
          'flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--mobile-radius-md)] border px-4 text-[var(--mobile-font-body)] font-semibold leading-6 transition-colors',
          form.isCompleted
            ? 'border-[var(--mobile-color-success)] bg-[var(--mobile-color-success)] text-white'
            : 'border-[var(--mobile-color-border)] bg-[var(--mobile-color-surface)] text-[var(--mobile-color-text)]',
        )}
      >
        <Check aria-hidden className="h-5 w-5" />
        {form.isCompleted ? T.reopen : T.complete}
      </button>

      <label className="block">
        <span className={fieldLabelClass()}>{T.title}</span>
        <input
          aria-label={T.title}
          value={form.title}
          onChange={(event) => updateForm({ title: event.target.value })}
          className={fieldClass()}
        />
      </label>

      <div>
        <p className={fieldLabelClass()}>{T.dueDate}</p>
        <div className="flex flex-wrap gap-2">
          <MobileChip active={!form.dueDate} onClick={() => updateForm({ dueDate: '' })}>
            <CalendarDays aria-hidden className="h-4 w-4" />
            {T.noTag}
          </MobileChip>
          <MobileChip active={form.dueDate === todayISO()} onClick={() => updateForm({ dueDate: todayISO() })}>
            {T.today}
          </MobileChip>
          <MobileChip active={form.dueDate === tomorrowISO()} onClick={() => updateForm({ dueDate: tomorrowISO() })}>
            {T.tomorrow}
          </MobileChip>
        </div>
        <input
          aria-label={T.dueDate}
          type="date"
          value={form.dueDate}
          onChange={(event) => updateForm({ dueDate: event.target.value })}
          className={cn(fieldClass(), 'mt-2 [color-scheme:light] dark:[color-scheme:dark]')}
        />
      </div>

      <div>
        <p className={fieldLabelClass()}>{T.priority}</p>
        <div className="flex flex-wrap gap-2">
          {priorityOptions.map((option) => (
            <MobileChip key={option.value} active={form.priority === option.value} onClick={() => updateForm({ priority: option.value })}>
              <Flag aria-hidden className="h-4 w-4" />
              {option.label}
            </MobileChip>
          ))}
        </div>
      </div>

      <div>
        <p className={fieldLabelClass()}>{T.reminder}</p>
        <div className="flex flex-wrap gap-2">
          {reminderOptions.map((option) => (
            <MobileChip key={option.value || 'none'} active={form.reminder === option.value} onClick={() => updateForm({ reminder: option.value })}>
              <Bell aria-hidden className="h-4 w-4" />
              {option.label}
            </MobileChip>
          ))}
        </div>
      </div>

      <div>
        <p className={fieldLabelClass()}>{T.tag}</p>
        <div className="flex flex-wrap gap-2">
          {allTags.map((tag) => {
            const selected = form.tagIds.includes(tag.id);
            return (
              <MobileChip key={tag.id} active={selected}
                onClick={() => updateForm({
                  tagIds: selected
                    ? form.tagIds.filter((id) => id !== tag.id)
                    : [...form.tagIds, tag.id],
                })}>
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: tag.color }} />
                {tag.name}
              </MobileChip>
            );
          })}
        </div>
      </div>

      <div>
        <p className={fieldLabelClass()}>{T.recurrence}</p>
        <div className="flex flex-wrap gap-2">
          {recurrenceOptions.map((option) => (
            <MobileChip key={option.value || 'none'} active={form.recurrence === option.value} onClick={() => updateForm({ recurrence: option.value })}>
              <Repeat aria-hidden className="h-4 w-4" />
              {option.label}
            </MobileChip>
          ))}
        </div>
      </div>

      <label className="flex min-h-12 items-center justify-between gap-3 rounded-[var(--mobile-radius-md)] border border-[var(--mobile-color-border)] bg-[var(--mobile-color-surface)] px-4">
        <span className="inline-flex min-w-0 items-center gap-2 break-words text-[var(--mobile-font-body)] leading-6 text-[var(--mobile-color-text)]">
          <Sun aria-hidden className="h-4 w-4 shrink-0 text-[var(--mobile-color-warning)]" />
          {T.myDay}
        </span>
        <input
          type="checkbox"
          checked={form.myDay}
          onChange={(event) => updateForm({ myDay: event.target.checked })}
          className="h-5 w-5 shrink-0 accent-[var(--mobile-color-primary)]"
        />
      </label>

      <label className="block">
        <span className={fieldLabelClass()}>{T.description}</span>
        <textarea
          aria-label={T.description}
          value={form.description}
          onChange={(event) => updateForm({ description: event.target.value })}
          className={cn(fieldClass(), 'min-h-28 resize-none py-3')}
        />
      </label>

      <section className="space-y-3 rounded-[var(--mobile-radius-lg)] border border-[var(--mobile-color-border)] bg-[var(--mobile-color-surface)] p-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-[var(--mobile-font-body)] font-semibold leading-6 text-[var(--mobile-color-text)]">{T.subtasks}</h3>
          <span className="text-[var(--mobile-font-caption)] leading-5 tabular-nums text-[var(--mobile-color-text-muted)]">
            {childrenTasks.length > 0 ? subtaskProgress.label : 0}
          </span>
        </div>

        {childrenTasks.length === 0 && (
          <p className="text-[var(--mobile-font-caption)] leading-5 text-[var(--mobile-color-text-muted)]">{T.noSubtasks}</p>
        )}

        <div className="space-y-2">
          {childrenTasks.map((child) => {
            const descText = stripHtml(child.description ?? '');
            const isEditingChild = editingSubtaskId === child.id;
            if (isEditingChild) {
              return (
                <div
                  key={child.id}
                  className="space-y-2 rounded-[var(--mobile-radius-md)] border border-[var(--mobile-color-primary)] bg-[var(--mobile-color-surface-raised)] p-2.5"
                >
                  <input
                    aria-label="子任务标题"
                    value={editSubtaskTitle}
                    onChange={(event) => setEditSubtaskTitle(event.target.value)}
                    placeholder={T.subtaskPlaceholder}
                    className={fieldClass()}
                  />
                  <textarea
                    aria-label="子任务执行说明"
                    value={editSubtaskDesc}
                    onChange={(event) => setEditSubtaskDesc(event.target.value)}
                    placeholder="添加执行说明（可选）"
                    rows={2}
                    className={cn(fieldClass(), 'min-h-20 resize-none py-2.5')}
                  />
                  <input
                    aria-label="子任务截止日期"
                    type="date"
                    value={editSubtaskDue}
                    onChange={(event) => setEditSubtaskDue(event.target.value)}
                    className={cn(fieldClass(), '[color-scheme:light] dark:[color-scheme:dark]')}
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingSubtaskId(null)}
                      className="inline-flex min-h-10 items-center gap-1 rounded-[var(--mobile-radius-sm)] border border-[var(--mobile-color-border)] px-3 text-[var(--mobile-font-caption)] font-medium text-[var(--mobile-color-text-muted)]"
                    >
                      <X aria-hidden className="h-4 w-4" />
                      取消
                    </button>
                    <button
                      type="button"
                      disabled={!editSubtaskTitle.trim()}
                      onClick={() => saveEditSubtask(child)}
                      className="inline-flex min-h-10 items-center gap-1 rounded-[var(--mobile-radius-sm)] bg-[var(--mobile-color-primary)] px-3 text-[var(--mobile-font-caption)] font-semibold text-white disabled:opacity-45"
                    >
                      <Check aria-hidden className="h-4 w-4" />
                      保存子任务
                    </button>
                  </div>
                </div>
              );
            }
            return (
              <div
                key={child.id}
                className={cn(
                  'flex min-h-11 items-start gap-2 rounded-[var(--mobile-radius-md)] bg-[var(--mobile-color-surface-raised)] px-2 py-2',
                  (child.is_completed || child.is_suspended || child.is_abandoned) && 'opacity-70',
                )}
              >
                <button
                  type="button"
                  aria-label={child.is_completed ? T.reopen : T.complete}
                  onClick={() => toggleSubtask(child)}
                  className={cn(
                    'flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-full border',
                    child.is_completed
                      ? 'border-[var(--mobile-color-success)] bg-[var(--mobile-color-success)] text-white'
                      : 'border-[var(--mobile-color-border)] text-transparent',
                  )}
                >
                  <Check aria-hidden className="h-4 w-4" />
                </button>
                <span className="min-w-0 flex-1 flex flex-col gap-0.5 py-1">
                  <span
                    className={cn(
                      'break-words text-[var(--mobile-font-body)] leading-6',
                      (child.is_completed || child.is_abandoned) && 'line-through text-[var(--mobile-color-text-subtle)]',
                      child.is_suspended && !child.is_abandoned && 'italic text-[var(--mobile-color-text-subtle)]',
                    )}
                  >
                    {child.title}
                  </span>
                  {descText && (
                    <span className="whitespace-pre-wrap break-words text-[var(--mobile-font-caption)] leading-5 text-[var(--mobile-color-text-muted)]">
                      {descText}
                    </span>
                  )}
                  {child.due_date && (
                    <span className="inline-flex items-center gap-1 text-[11px] leading-4 tabular-nums text-[var(--mobile-color-text-subtle)]">
                      <CalendarDays aria-hidden className="h-3 w-3" />
                      {child.due_date}
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  aria-label={`编辑子任务 ${child.title}`}
                  onClick={() => startEditSubtask(child)}
                  className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-[var(--mobile-radius-sm)] text-[var(--mobile-color-text-muted)]"
                >
                  <Pencil aria-hidden className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label={T.deleteTask}
                  onClick={() => deleteSubtask(child)}
                  className="flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded-[var(--mobile-radius-sm)] text-[var(--mobile-color-danger)]"
                >
                  <Trash2 aria-hidden className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>

        {canAddSubtask ? (
          <div className="space-y-2">
            <div className="flex gap-2">
              <input
                aria-label={T.addSubtask}
                value={subtaskTitle}
                onChange={(event) => setSubtaskTitle(event.target.value)}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing || event.keyCode === 229) return;
                  if (event.key === 'Enter') {
                    event.preventDefault();
                    addSubtask();
                  }
                }}
                placeholder={T.subtaskPlaceholder}
                className={fieldClass()}
              />
              <button
                type="button"
                aria-label={T.addSubtask}
                onClick={addSubtask}
                disabled={!subtaskTitle.trim()}
                className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-[var(--mobile-radius-md)] bg-[var(--mobile-color-primary)] text-white disabled:opacity-45"
              >
                <Plus aria-hidden className="h-5 w-5" />
              </button>
            </div>
            <textarea
              aria-label="新增子任务执行说明"
              value={subtaskDescription}
              onChange={(event) => setSubtaskDescription(event.target.value)}
              placeholder="执行说明（可选）"
              rows={2}
              className={cn(fieldClass(), 'min-h-16 resize-none py-2.5')}
            />
          </div>
        ) : (
          <p className="text-[var(--mobile-font-caption)] leading-5 text-[var(--mobile-color-text-muted)]">{T.twoLevelLimit}</p>
        )}
      </section>

      <button
        type="button"
        disabled={isBusy || !form.title.trim()}
        onClick={save}
        className="flex min-h-12 w-full items-center justify-center rounded-[var(--mobile-radius-md)] bg-[var(--mobile-color-primary)] px-4 text-[var(--mobile-font-body)] font-semibold leading-6 text-white active:bg-[var(--mobile-color-primary-pressed)] disabled:opacity-45"
      >
        {isBusy ? T.saving : T.save}
      </button>

      <button
        type="button"
        disabled={isBusy}
        onClick={removeTask}
        className="flex min-h-12 w-full items-center justify-center gap-2 rounded-[var(--mobile-radius-md)] border border-[var(--mobile-color-danger)] px-4 text-[var(--mobile-font-body)] font-semibold leading-6 text-[var(--mobile-color-danger)] disabled:opacity-45"
      >
        <Trash2 aria-hidden className="h-5 w-5" />
        {T.deleteTask}
      </button>
    </>
  );
}
