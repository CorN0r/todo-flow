import { useMemo, useState, useCallback } from 'react';
import { parseTaskInput, type TagCandidate } from '../lib/nlp';
import { getRepositories } from '../domain/repositories/current';
import type { CreateTaskInput, Task } from '../types/task';

export interface UseTaskNlpInputOptions {
  /** 页面上下文默认截止日期（无 NLP 且未手动修改时生效） */
  contextDueDate?: string;
  /** 仅写时间无日期时的附着基准日（通常同 defaultDueDate） */
  baseDate?: string;
  /** 页面上下文默认标签 ID 列表 */
  contextTagIds?: string[];
  /** 可匹配标签列表 */
  tags?: TagCandidate[];
}

/**
 * 统一的任务 NLP 输入状态机：
 * - 三层优先级合并：manualOverride ?? nlpDerived ?? contextDefault
 * - 支持单项 span 点击撤销还原为纯文本（suppressedKeys）
 * - 支持多标签自动并入上下文标签
 */
export function useTaskNlpInput({
  contextDueDate = '',
  baseDate,
  contextTagIds,
  tags = [],
}: UseTaskNlpInputOptions = {}) {
  const [title, setTitleState] = useState('');
  const [manualDueDate, setManualDueDate] = useState<string | undefined>(undefined);
  const [manualTagIds, setManualTagIds] = useState<string[] | undefined>(undefined);
  const [manualPriority, setManualPriority] = useState<number | undefined>(undefined);
  const [manualRecurrence, setManualRecurrence] = useState<string | undefined>(undefined);
  const [manualReminder, setManualReminder] = useState<string | undefined>(undefined);
  const [suppressedKeys, setSuppressedKeys] = useState<string[]>([]);

  const stableContextTags = useMemo(() => contextTagIds ?? [], [contextTagIds]);
  const suppressedSet = useMemo(() => new Set(suppressedKeys), [suppressedKeys]);

  const nlp = useMemo(
    () =>
      parseTaskInput(title, tags, {
        baseDate,
        suppressedKeys: suppressedSet,
      }),
    [title, tags, baseDate, suppressedSet],
  );

  const effectiveDueDate =
    manualDueDate !== undefined ? manualDueDate : (nlp.dueDate ?? contextDueDate);
  const dueDateFromNlp = manualDueDate === undefined && nlp.dueDate !== null;

  const effectivePriority =
    manualPriority !== undefined ? manualPriority : (nlp.priority ?? 0);
  const priorityFromNlp = manualPriority === undefined && nlp.priority != null;

  const effectiveRecurrence =
    manualRecurrence !== undefined ? manualRecurrence : (nlp.recurrence ?? '');
  const recurrenceFromNlp = manualRecurrence === undefined && nlp.recurrence !== null;

  const effectiveReminder = useMemo(() => {
    if (manualReminder !== undefined) return manualReminder;
    if (!nlp.reminderOffset) return '';
    if (!effectiveDueDate && !nlp.reminderOffset.startsWith('custom:')) return '';
    return nlp.reminderOffset;
  }, [manualReminder, nlp.reminderOffset, effectiveDueDate]);
  const reminderFromNlp = manualReminder === undefined && !!effectiveReminder;

  const effectiveTagIds = useMemo(() => {
    if (manualTagIds !== undefined) return manualTagIds;
    if (nlp.tagIds.length === 0) return stableContextTags;
    const merged = [...stableContextTags];
    for (const id of nlp.tagIds) {
      if (!merged.includes(id)) merged.push(id);
    }
    return merged;
  }, [manualTagIds, stableContextTags, nlp.tagIds]);

  const nlpTagIdSet = useMemo(() => new Set(nlp.tagIds), [nlp.tagIds]);
  const effectiveTitle = nlp.title || title.trim();

  const canPersistReminder =
    !!effectiveReminder && (!!effectiveDueDate || effectiveReminder.startsWith('custom:'));

  const setTitle = useCallback((next: string) => {
    setTitleState(next);
    if (!next.trim()) {
      setSuppressedKeys([]);
    }
  }, []);

  const suppressSpan = useCallback((key: string) => {
    setSuppressedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]));
  }, []);

  const reset = useCallback(() => {
    setTitleState('');
    setManualDueDate(undefined);
    setManualTagIds(undefined);
    setManualPriority(undefined);
    setManualRecurrence(undefined);
    setManualReminder(undefined);
    setSuppressedKeys([]);
  }, []);

  return {
    title,
    setTitle,
    nlp,
    effectiveTitle,
    effectiveDueDate,
    dueDateFromNlp,
    effectivePriority,
    priorityFromNlp,
    effectiveRecurrence,
    recurrenceFromNlp,
    effectiveReminder,
    reminderFromNlp,
    canPersistReminder,
    effectiveTagIds,
    nlpTagIdSet,
    manualTagIds,
    setManualDueDate,
    setManualTagIds,
    setManualPriority,
    setManualRecurrence,
    setManualReminder,
    suppressSpan,
    reset,
  };
}

export interface InlineNlpOptions {
  baseDate?: string;
  existingTags?: TagCandidate[];
  defaults?: Partial<CreateTaskInput>;
}

/**
 * 轻量行内快录（日历 / 计划 / 看板 / 命令面板）共用构造器：
 * 保持纯文本输入时不添加多余 undefined 键，仅在 NLP 识别出对应字段时合并写入。
 */
export function buildInlineNlpSubmission(
  rawInput: string,
  { baseDate, existingTags = [], defaults = {} }: InlineNlpOptions = {},
): {
  input: CreateTaskInput;
  reminderOffset?: string;
  parsed: ReturnType<typeof parseTaskInput>;
} {
  const parsed = parseTaskInput(rawInput, existingTags, { baseDate });
  const finalTitle = (parsed.title || rawInput).trim();

  const input: CreateTaskInput = {
    ...defaults,
    title: finalTitle,
  };

  const finalDueDate = parsed.dueDate ?? defaults.due_date ?? (parsed.recurrence ? baseDate : undefined);
  if (finalDueDate) {
    input.due_date = finalDueDate;
  }

  if (parsed.priority != null && parsed.priority > 0) {
    input.priority = parsed.priority;
  }

  if (parsed.recurrence) {
    input.recurrence = parsed.recurrence;
  }

  if (parsed.tagIds.length > 0) {
    const mergedTags = [...(defaults.tag_ids ?? [])];
    for (const id of parsed.tagIds) {
      if (!mergedTags.includes(id)) mergedTags.push(id);
    }
    input.tag_ids = mergedTags;
  }

  const reminderOffset =
    parsed.reminderOffset && (finalDueDate || parsed.reminderOffset.startsWith('custom:'))
      ? parsed.reminderOffset
      : undefined;

  if (reminderOffset) {
    input.reminder = reminderOffset;
  }

  return { input, reminderOffset, parsed };
}

interface InlineMutateLike {
  mutate: (
    input: CreateTaskInput,
    options?: { onSuccess?: (task: Task) => void },
  ) => void;
}

/**
 * 统一提交行内 NLP 快录任务：
 * - 无提醒时仅传单参 mutate(input)，保持对普通文本创建的零额外副作用；
 * - 命中具体时刻或显式提醒时，在 onSuccess 中写入 task_reminders 表。
 */
export function submitInlineNlpTask(
  createTask: InlineMutateLike,
  rawInput: string,
  options: InlineNlpOptions = {},
) {
  const { input, reminderOffset } = buildInlineNlpSubmission(rawInput, options);
  if (reminderOffset) {
    createTask.mutate(input, {
      onSuccess: (created) => {
        if (created?.id) {
          getRepositories()
            .reminders?.create({
              taskId: created.id,
              offset: reminderOffset,
              dueDate: input.due_date,
            })
            .catch(() => {});
        }
      },
    });
  } else {
    createTask.mutate(input);
  }
}
