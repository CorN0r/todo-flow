import type { Attachment } from '../../types/attachment';
import { todayISO } from '../../lib/date';
import type { Habit, HabitLog, HabitWithStats } from '../../types/habit';
import type { Tag, TagWithCount } from '../../types/tag';
import type { Task, TaskReminder } from '../../types/task';
import type { TaskNote } from '../models/note';
import type { WorkspaceInfo } from '../models/workspace';
import type { AiModelRepository } from '../repositories';
import type { AppRepositories } from '../repositories';
import type {
  CreateSyncConflictInput,
  CreateSyncOperationInput,
  SyncConflict,
  SyncEntityStatus,
  SyncOperation,
  SyncOperationStatus,
} from '../models/sync';

export interface MemoryRepositoryState {
  tasks: Task[];
  reminders: TaskReminder[];
  tags: Tag[];
  habits: Habit[];
  habitLogs: HabitLog[];
  attachments: Attachment[];
  taskNotes: TaskNote[];
  settings: Record<string, string>;
  syncMeta: Record<string, string>;
  syncOperations: SyncOperation[];
  syncConflicts: SyncConflict[];
  /** 工作区清单;测试里默认只有一个"默认工作区" */
  workspaces: WorkspaceInfo[];
  aiConnections: import('../models/ai').AiConnectionInfo[];
  aiModels: import('../models/ai').AiModelInfo[];
  aiDefaultModel: string | null;
  aiProposals: Map<string, import('../models/ai').BreakdownProposal>;
  aiProposalTaskIds: Map<string, string>;
  myDayContexts: Map<string, import('../models/ai').MyDayContextPreview>;
  myDayProposals: Map<string, import('../models/ai').MyDayPlanProposal>;
  myDayPlans: Map<string, import('../models/ai').MyDayPlanView>;
  intakeProposals: Map<string, import('../models/ai').IntakeProposal>;
}

export type MemoryRepositorySeed = Partial<{
  tasks: Task[];
  reminders: TaskReminder[];
  tags: Tag[];
  habits: Habit[];
  habitLogs: HabitLog[];
  attachments: Attachment[];
  taskNotes: TaskNote[];
  settings: Record<string, string>;
  syncMeta: Record<string, string>;
  syncOperations: SyncOperation[];
  syncConflicts: SyncConflict[];
}>;

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function now() {
  return new Date().toISOString();
}

function today() {
  return todayISO();
}

function createId(prefix: string, state: MemoryRepositoryState) {
  const total =
    state.tasks.length +
    state.reminders.length +
    state.tags.length +
    state.habits.length +
    state.habitLogs.length +
    state.attachments.length +
    state.syncOperations.length +
    state.syncConflicts.length +
    1;
  return `${prefix}-${total}`;
}

function toTaskWithChildren(task: Task, tasks: Task[], includeChildren: boolean): Task {
  const children = tasks.filter((candidate) => candidate.parent_task_id === task.id);
  return {
    ...clone(task),
    children_count: children.length,
    children: includeChildren ? children.map((child) => toTaskWithChildren(child, tasks, includeChildren)) : undefined,
  };
}

function toTagTree(tags: Tag[], parentId: string | null = null): TagWithCount[] {
  return tags
    .filter((tag) => tag.parent_tag_id === parentId)
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((tag) => ({
      ...clone(tag),
      task_count: 0,
      incomplete_count: 0,
      children: toTagTree(tags, tag.id),
    }));
}

function habitStats(habit: Habit, logs: HabitLog[]): HabitWithStats {
  const habitLogs = logs.filter((log) => log.habit_id === habit.id);
  const doneToday = habitLogs.some((log) => log.log_date === today() && log.count > 0);
  return {
    ...clone(habit),
    current_streak: doneToday ? 1 : 0,
    best_streak: habitLogs.length > 0 ? 1 : 0,
    completion_rate: habitLogs.length > 0 ? 100 : 0,
    is_done_today: doneToday,
  };
}

function deriveStatus(operations: SyncOperation[], conflicts: SyncConflict[]): SyncEntityStatus {
  if (conflicts.some((conflict) => !conflict.resolved_at)) return 'conflicted';
  if (operations.some((operation) => operation.operation === 'delete' && operation.status !== 'acked')) return 'deleted';
  if (operations.some((operation) => operation.status === 'failed')) return 'failed';
  if (operations.some((operation) => operation.status === 'syncing')) return 'syncing';
  if (operations.some((operation) => operation.status === 'pending')) return 'pending';
  return 'clean';
}

function createMemoryAiRepository(state: MemoryRepositoryState): AiModelRepository {
  // AI 模型接入替身:配置/验证状态在内存中流转;拆解返回固定样例(测试与 Web 预览用)
  return {
    async getPresets() {
      return [
        { id: 'zhipu', name: '智谱 GLM(Coding 套餐)', protocol: 'openai_chat', base_url: 'https://open.bigmodel.cn/api/coding/paas/v4', note: 'memory 替身' },
        { id: 'openai', name: 'OpenAI', protocol: 'openai_chat', base_url: 'https://api.openai.com/v1', note: 'memory 替身' },
        { id: 'custom', name: '自定义兼容服务', protocol: 'openai_chat', base_url: '', note: 'memory 替身' },
      ];
    },
    async listConnections() {
      return clone(state.aiConnections);
    },
    async createConnection(input) {
      const id = createId('ai-conn', state);
      const created: import('../models/ai').AiConnectionInfo = {
        id,
        name: input.name,
        protocol: input.protocol,
        base_url: input.base_url.replace(/\/+$/, ''),
        preset_id: input.preset_id ?? null,
        credential_version: 1,
        revision: 1,
        enabled: true,
        timeout_secs: input.timeout_secs ?? null,
        created_at: now(),
        updated_at: now(),
        credential_present: true,
      };
      state.aiConnections.push(created);
      return clone(created);
    },
    async updateConnection(input) {
      const conn = state.aiConnections.find((c) => c.id === input.id);
      if (!conn) throw { code: 'config_missing', message: '连接不存在' };
      if (input.name !== undefined) conn.name = input.name;
      if (input.base_url !== undefined) conn.base_url = input.base_url.replace(/\/+$/, '');
      if (input.api_key !== undefined) {
        conn.credential_version += 1;
        conn.revision += 1;
        state.aiModels
          .filter((m) => m.connection_id === conn.id)
          .forEach((m) => m.verifications.forEach((v) => (v.status = 'expired')));
      }
      conn.updated_at = now();
      return clone(conn);
    },
    async deleteConnection(id) {
      state.aiConnections = state.aiConnections.filter((c) => c.id !== id);
      state.aiModels = state.aiModels.filter((m) => m.connection_id !== id);
      if (state.aiConnections.length === 0) state.aiDefaultModel = null;
    },
    async setConnectionEnabled(id, enabled) {
      const conn = state.aiConnections.find((c) => c.id === id);
      if (conn) conn.enabled = enabled;
    },
    async setConnectionTimeout(id, timeoutSecs) {
      const conn = state.aiConnections.find((c) => c.id === id);
      if (conn) {
        conn.timeout_secs = timeoutSecs;
        conn.revision += 1;
      }
    },
    async listModels() {
      return clone(state.aiModels);
    },
    async createModel(connectionId, modelId, displayName) {
      const created: import('../models/ai').AiModelInfo = {
        id: createId('ai-model', state),
        connection_id: connectionId,
        model_id: modelId,
        display_name: displayName || modelId,
        created_at: now(),
        updated_at: now(),
        verifications: [],
      };
      state.aiModels.push(created);
      return clone(created);
    },
    async updateModel(id, modelId, displayName) {
      const model = state.aiModels.find((m) => m.id === id);
      if (!model) throw { code: 'config_missing', message: '模型不存在' };
      if (modelId && modelId !== model.model_id) {
        model.model_id = modelId;
        model.verifications.forEach((v) => (v.status = 'expired'));
      }
      if (displayName) model.display_name = displayName;
      model.updated_at = now();
      return clone(model);
    },
    async deleteModel(id) {
      state.aiModels = state.aiModels.filter((m) => m.id !== id);
      if (state.aiDefaultModel === id) state.aiDefaultModel = null;
    },
    async getDefaultModel() {
      return state.aiDefaultModel;
    },
    async setDefaultModel(modelEntryId) {
      state.aiDefaultModel = modelEntryId;
    },
    async credentialExists(connectionId) {
      return state.aiConnections.some((c) => c.id === connectionId && c.credential_present);
    },
    async fetchModels(connectionId) {
      const conn = state.aiConnections.find((c) => c.id === connectionId);
      if (!conn) throw { code: 'config_missing', message: '连接不存在' };
      return ['memory-model-a', 'memory-model-b'];
    },
    async verifyModel(modelEntryId, kind) {
      const model = state.aiModels.find((m) => m.id === modelEntryId);
      if (!model) throw { code: 'config_missing', message: '模型不存在' };
      const verification: import('../models/ai').AiVerification = {
        id: createId('ai-verify', state),
        model_entry_id: modelEntryId,
        kind,
        status: 'passed',
        fingerprint: 'memory',
        detail: null,
        verified_at: now(),
      };
      model.verifications = model.verifications.filter((v) => v.kind !== kind);
      model.verifications.push(verification);
      return clone(verification);
    },
    async cancelRequest() {},
    async polishDescription(taskId: string, requestId: string, note?: string) {
      void taskId;
      void note;
      return {
        request_id: requestId,
        model_snapshot: 'memory 替身 (memory-model-a)',
        text: `【润色】任务 ${taskId} 的执行说明:
第一步明确目标;第二步执行;第三步检查。`,
      };
    },
    async generateBreakdown(taskId, userNote, requestId) {
      void userNote;
      const proposal: import('../models/ai').BreakdownProposal = {
        proposal_id: createId('ai-proposal', state),
        request_id: requestId ?? createId('ai-req', state),
        model_snapshot: 'memory 替身 (memory-model-a)',
        assumptions: userNote ? [] : ['默认按三个工作日安排'],
        items: [
          { title: '梳理任务目标', instructions: '写下完成标准和关键产出。' },
          { title: '拆分第一步', instructions: `确定可以立即开始的第一个动作。${userNote ? `(${userNote})` : ''}` },
          { title: '安排检查点', instructions: '为每一步设定完成后的检查方式。' },
        ],
        used_stream: false,
        json_fallback: false,
        context_fingerprint: `memory-${taskId}`,
      };
      state.aiProposals.set(proposal.proposal_id, proposal);
      state.aiProposalTaskIds.set(proposal.proposal_id, taskId);
      return clone(proposal);
    },
    async applyBreakdown(proposalId, _operationId, items) {
      const proposal = state.aiProposals.get(proposalId);
      if (!proposal) throw { code: 'apply_conflict', message: '预览已过期,请重新生成' };      const parentId = state.aiProposalTaskIds.get(proposalId);
      const created: string[] = [];
      for (const item of items) {
        const timestamp = now();
        const id = createId('task', state);
        state.tasks.push({
          id,
          title: item.title,
          description: item.instructions,
          is_completed: false,
          is_archived: false,
          is_suspended: false,
          is_abandoned: false,
          is_pinned: false,
          priority: 0,
          due_date: null,
          reminder: null,
          tag_ids: [],
          parent_task_id: parentId ?? null,
          sort_order: 0,
          recurrence: null,
          my_day_date: null,
          children_count: undefined,
          source: 'agent',
          created_at: timestamp,
          updated_at: timestamp,
        } as Task);
        created.push(id);
      }
      state.aiProposals.delete(proposalId);
      state.aiProposalTaskIds.delete(proposalId);
      return { created_task_ids: created, already_applied: false };
    },
    async generateIntake(input) {
      const hasText = Boolean(input.rawText?.trim()) || (input.documents?.some((d) => d.content.trim().length > 0) ?? false);
      const hasImages = (input.images?.length ?? 0) > 0;
      if (!hasText && !hasImages) {
        throw { code: 'validation', message: '请输入待整理内容,或导入 Markdown 文档 / 图片' };
      }
      const proposal: import('../models/ai').IntakeProposal = {
        proposal_id: createId('intake-proposal', state),
        request_id: input.requestId ?? createId('intake-req', state),
        model_snapshot: 'memory 替身 (memory-model-a)',
        assumptions: hasImages ? ['已结合附带图片识别行动项'] : [],
        tasks: [
          {
            title: input.rawText?.trim().slice(0, 24) || input.documents?.[0]?.name || '图片整理任务',
            description: input.userNote ? `整理偏好：${input.userNote}` : '根据输入自动整理生成',
            priority: 2,
            due_date: today(),
            tag_ids: [],
            subtasks: [
              { title: '确认关键目标与边界', instructions: '对照原始记录核对细节', due_date: null },
              { title: '执行第一步行动', instructions: '优先推进阻塞项', due_date: null },
            ],
          },
        ],
        used_stream: false,
        json_fallback: false,
        stripped_inline_images: 0,
      };
      state.intakeProposals.clear();
      state.intakeProposals.set(proposal.proposal_id, proposal);
      return clone(proposal);
    },
    async applyIntake(proposalId, _operationId, tasks) {
      const proposal = state.intakeProposals.get(proposalId);
      if (!proposal) throw { code: 'apply_conflict', message: '预览已过期,请重新生成' };
      const createdRootIds: string[] = [];
      const createdSubtaskIds: string[] = [];
      for (const item of tasks) {
        const timestamp = now();
        const rootId = createId('task', state);
        state.tasks.push({
          id: rootId,
          title: item.title,
          description: item.description,
          is_completed: false,
          is_archived: false,
          is_suspended: false,
          is_abandoned: false,
          is_pinned: false,
          priority: item.priority,
          due_date: item.due_date,
          reminder: null,
          tag_ids: [...item.tag_ids],
          parent_task_id: null,
          sort_order: state.tasks.length,
          recurrence: null,
          my_day_date: null,
          children_count: item.subtasks.length,
          source: 'agent',
          created_at: timestamp,
          updated_at: timestamp,
        } as Task);
        createdRootIds.push(rootId);
        for (const sub of item.subtasks) {
          const subId = createId('task', state);
          state.tasks.push({
            id: subId,
            title: sub.title,
            description: sub.instructions,
            is_completed: false,
            is_archived: false,
            is_suspended: false,
            is_abandoned: false,
            is_pinned: false,
            priority: 0,
            due_date: sub.due_date,
            reminder: null,
            tag_ids: [],
            parent_task_id: rootId,
            sort_order: state.tasks.length,
            recurrence: null,
            my_day_date: null,
            children_count: 0,
            source: 'agent',
            created_at: timestamp,
            updated_at: timestamp,
          } as Task);
          createdSubtaskIds.push(subId);
        }
      }
      state.intakeProposals.delete(proposalId);
      return {
        created_root_ids: createdRootIds,
        created_subtask_ids: createdSubtaskIds,
        already_applied: false,
      };
    },
    // 今日行动建议替身:候选来自内存任务库;生成返回固定样例;采纳写内存计划
    async prepareMyDayContext(input) {
      const date = today();
      const manual = new Set(input.manualTaskIds ?? []);
      const tagSet = new Set(input.tagIds ?? []);
      const eligible = state.tasks.filter(
        (t) =>
          !t.parent_task_id &&
          !t.is_completed &&
          !t.is_archived &&
          !t.is_suspended &&
          !t.is_abandoned &&
          (tagSet.size === 0 || t.tag_ids.some((id) => tagSet.has(id))),
      );
      const manualPicked = eligible.filter((t) => manual.has(t.id));
      const rest = eligible.filter((t) => !manual.has(t.id)).slice(0, Math.max(0, 20 - manualPicked.length));
      const picked = [...manualPicked, ...rest];
      const omitted = eligible.filter((t) => !picked.includes(t));
      const candidates: import('../models/ai').MyDayCandidate[] = picked.map((t, idx) => {
        const children = state.tasks.filter(
          (c) => c.parent_task_id === t.id && !c.is_completed && !c.is_suspended && !c.is_abandoned,
        );
        const picks = input.subtaskPicks?.find((p) => p.task_id === t.id);
        const chosen = (picks ? children.filter((c) => picks.subtask_ids.includes(c.id)) : children.slice(0, 5)).slice(0, 5);
        const chosenIds = new Set(chosen.map((c) => c.id));
        return {
          task_id: t.id,
          temp_ref: `t${String(idx + 1).padStart(2, '0')}`,
          title: t.title,
          description_text: '',
          due_date: t.due_date ?? null,
          priority: t.priority,
          is_pinned: !!t.is_pinned,
          already_in_my_day: t.my_day_date === date,
          group: manual.has(t.id) ? ('manual' as const) : ('other' as const),
          subtasks: chosen.map((c, sidx) => ({
            subtask_id: c.id,
            temp_ref: `t${String(idx + 1).padStart(2, '0')}.s${String(sidx + 1).padStart(2, '0')}`,
            title: c.title,
            instructions: '',
            is_completed: false,
          })),
          truncated_desc: false,
          omitted_subtasks: Math.max(0, children.length - chosen.length),
          omitted_subtask_details: children
            .filter((c) => !chosenIds.has(c.id))
            .map((c) => ({ subtask_id: c.id, title: c.title })),
          fingerprint: `memory-${t.id}`,
        };
      });
      const preview: import('../models/ai').MyDayContextPreview = {
        context_id: createId('myday-ctx', state),
        local_date: date,
        candidates,
        omitted_candidates: omitted.map((t) => ({
          task_id: t.id,
          title: t.title,
          due_date: t.due_date ?? null,
          priority: t.priority,
          is_pinned: !!t.is_pinned,
          already_in_my_day: t.my_day_date === date,
        })),
        eligible_total: eligible.length,
        used_count: candidates.length,
        omitted_count: Math.max(0, eligible.length - candidates.length),
        current_revision: state.myDayPlans.get(date)?.revision ?? 0,
      };
      state.myDayContexts.set(preview.context_id, preview);
      return clone(preview);
    },
    async generateMyDayPlan(input) {
      const context = state.myDayContexts.get(input.contextId);
      if (!context) throw { code: 'apply_conflict', message: '候选已过期,请重新准备' };
      const target = Math.min(input.targetCount ?? 3, context.candidates.length);
      const chosen = context.candidates.filter(
        (c) => !(input.excludedTaskIds ?? []).includes(c.task_id),
      );
      const mandatory = context.candidates.filter((c) => (input.mandatoryTaskIds ?? []).includes(c.task_id));
      const rest = chosen.filter((c) => !(input.mandatoryTaskIds ?? []).includes(c.task_id));
      const actions = [...mandatory, ...rest].slice(0, Math.max(target, mandatory.length)).map((c) => ({
        root_task_id: c.task_id,
        root_title: c.title,
        target_subtask_id: c.subtasks[0]?.subtask_id ?? null,
        subtask_title: c.subtasks[0]?.title ?? null,
        already_in_my_day: c.already_in_my_day,
        reason: `${c.title} 值得今天推进`,
        next_step: `先做 ${c.title} 的第一步`,
        stop_at: '有一个可以检查的中间结果即可停',
      }));
      if (actions.length === 0) throw { code: 'validation', message: '候选不足,无法生成建议' };
      const proposal: import('../models/ai').MyDayPlanProposal = {
        proposal_id: createId('myday-prop', state),
        request_id: input.requestId ?? createId('myday-req', state),
        model_snapshot: 'memory 替身 (memory-model-a)',
        local_date: context.local_date,
        assumptions: input.focusNote ? [] : ['按候选清单默认重要度排序'],
        actions,
        not_selected: [],
      };
      state.myDayProposals.set(proposal.proposal_id, proposal);
      return clone(proposal);
    },
    async applyMyDayPlan(input) {
      const proposal = state.myDayProposals.get(input.proposalId);
      if (!proposal) throw { code: 'apply_conflict', message: '预览已过期,请重新生成' };
      const date = proposal.local_date;
      const added: string[] = [];
      for (const action of input.actions) {
        const task = state.tasks.find((t) => t.id === action.root_task_id);
        if (!task) throw { code: 'context_changed', message: '选中任务已不存在' };
        if (task.my_day_date !== date) {
          task.my_day_date = date;
          added.push(task.id);
        }
      }
      const revision = (state.myDayPlans.get(date)?.revision ?? input.expectedRevision) + 1;
      const planId = createId('myday-plan', state);
      const view: import('../models/ai').MyDayPlanView = {
        plan_id: planId,
        local_date: date,
        revision,
        focus_text: '',
        model_snapshot: proposal.model_snapshot,
        adopted_at: now(),
        actions: input.actions.map((a, idx) => {
          const root = state.tasks.find((t) => t.id === a.root_task_id);
          const sub = a.target_subtask_id ? state.tasks.find((t) => t.id === a.target_subtask_id) : undefined;
          return {
            display_order: idx + 1,
            root_task_id: a.root_task_id,
            target_subtask_id: a.target_subtask_id,
            root_title: root?.title ?? null,
            subtask_title: sub?.title ?? null,
            reason: a.reason,
            next_step: a.next_step,
            stop_at: a.stop_at,
            status: 'ok' as const,
            can_start: true,
          };
        }),
      };
      state.myDayPlans.set(date, view);
      state.myDayProposals.delete(input.proposalId);
      return { added_task_ids: added, plan_id: planId, revision, already_applied: false };
    },
    async getMyDayPlan(date) {
      const view = state.myDayPlans.get(date);
      if (!view) return null;
      // 联查实时状态:根任务完成/移出当天 → 失效
      const actions = view.actions.map((a) => {
        const root = state.tasks.find((t) => t.id === a.root_task_id);
        let status: import('../models/ai').MyDayActionStatus = 'ok';
        if (!root) status = 'deleted';
        else if (root.is_completed) status = 'completed';
        else if (root.is_suspended) status = 'suspended';
        else if (root.is_abandoned) status = 'abandoned';
        else if (root.my_day_date !== date) status = 'removed_from_day';
        else if (a.target_subtask_id) {
          const sub = state.tasks.find((t) => t.id === a.target_subtask_id);
          if (!sub || sub.parent_task_id !== root.id) status = 'subtask_invalid';
          else if (sub.is_completed) status = 'subtask_completed';
        }
        return { ...a, status, can_start: status === 'ok' };
      });
      return clone({ ...view, actions });
    },
    async clearMyDayPlan(date, expectedRevision) {
      const view = state.myDayPlans.get(date);
      if (!view) return 0;
      const revision = view.revision === expectedRevision ? view.revision + 1 : view.revision;
      state.myDayPlans.delete(date);
      return revision;
    },
    async listInvocations() {
      return [];
    },
    async clearInvocations() {},
  };
}

export function createMemoryRepositories(seed: MemoryRepositorySeed = {}) {
  const state: MemoryRepositoryState = {
    tasks: clone(seed.tasks ?? []),
    reminders: clone(seed.reminders ?? []),
    tags: clone(seed.tags ?? []),
    habits: clone(seed.habits ?? []),
    habitLogs: clone(seed.habitLogs ?? []),
    attachments: clone(seed.attachments ?? []),
    taskNotes: clone(seed.taskNotes ?? []),
    settings: clone(seed.settings ?? {}),
    syncMeta: clone(seed.syncMeta ?? {}),
    syncOperations: clone(seed.syncOperations ?? []),
    syncConflicts: clone(seed.syncConflicts ?? []),
    workspaces: [
      { id: 'default', name: '默认工作区', is_active: true, task_count: 0, created_at: now(), last_activated_at: null },
    ],
    aiConnections: [],
    aiModels: [],
    aiDefaultModel: null,
    aiProposals: new Map(),
    aiProposalTaskIds: new Map(),
    myDayContexts: new Map(),
    myDayProposals: new Map(),
    myDayPlans: new Map(),
    intakeProposals: new Map(),
  };

  const addWorkspace = (name: string, switchAfter: boolean): WorkspaceInfo => {
    const workspace: WorkspaceInfo = {
      id: createId('ws', state),
      name,
      is_active: false,
      task_count: 0,
      created_at: now(),
      last_activated_at: null,
    };
    state.workspaces.push(workspace);
    if (switchAfter) {
      for (const item of state.workspaces) item.is_active = item === workspace;
    }
    return clone(workspace);
  };

  const repositories: AppRepositories = {
    tasks: {
      async create(input) {
        const timestamp = now();
        const task: Task = {
          id: createId('task', state),
          title: input.title,
          description: input.description ?? '',
          is_completed: false,
          is_archived: false,
          is_suspended: false,
          is_abandoned: false,
          is_pinned: false,
          priority: input.priority ?? 0,
          due_date: input.due_date ?? null,
          reminder: input.reminder ?? null,
          tag_ids: input.tag_ids ?? [],
          parent_task_id: input.parent_task_id ?? null,
          sort_order: state.tasks.length,
          recurrence: input.recurrence ?? null,
          my_day_date: input.my_day_date ?? null,
          children_count: 0,
          created_at: timestamp,
          updated_at: timestamp,
        };
        state.tasks.push(task);
        return clone(task);
      },
      async get(id) {
        const task = state.tasks.find((item) => item.id === id);
        if (!task) throw new Error(`Task not found: ${id}`);
        return {
          task: toTaskWithChildren(task, state.tasks, true),
          children: state.tasks.filter((item) => item.parent_task_id === id).map((child) => toTaskWithChildren(child, state.tasks, true)),
        };
      },
      async list(filters = {}) {
        const includeChildren = filters.include_children ?? false;
        let tasks = [...state.tasks];
        if (!filters.include_archived) tasks = tasks.filter((task) => !task.is_archived);
        if (filters.tag_ids !== undefined) tasks = tasks.filter((task) => filters.tag_ids!.some((tid) => task.tag_ids.includes(tid)));
        if (filters.is_completed !== undefined) tasks = tasks.filter((task) => task.is_completed === filters.is_completed);
        if (filters.due_date_from) tasks = tasks.filter((task) => task.due_date !== null && task.due_date >= filters.due_date_from!);
        if (filters.due_date_to) tasks = tasks.filter((task) => task.due_date !== null && task.due_date <= filters.due_date_to!);
        if (filters.search_query) {
          const query = filters.search_query.toLowerCase();
          tasks = tasks.filter((task) => task.title.toLowerCase().includes(query) || task.description.toLowerCase().includes(query));
        }
        if (filters.parent_task_id !== undefined) tasks = tasks.filter((task) => task.parent_task_id === filters.parent_task_id);
        if (filters.my_day_date !== undefined) tasks = tasks.filter((task) => task.my_day_date === filters.my_day_date);
        if (filters.priority !== undefined) tasks = tasks.filter((task) => task.priority === filters.priority);
        if (filters.is_suspended !== undefined) tasks = tasks.filter((task) => task.is_suspended === filters.is_suspended);
        if (filters.is_abandoned !== undefined) tasks = tasks.filter((task) => task.is_abandoned === filters.is_abandoned);
        return tasks.sort((a, b) => a.sort_order - b.sort_order).map((task) => toTaskWithChildren(task, state.tasks, includeChildren));
      },
      async update(input) {
        const index = state.tasks.findIndex((task) => task.id === input.id);
        if (index === -1) throw new Error(`Task not found: ${input.id}`);
        const existing = state.tasks[index];
        if (input.parent_task_id !== undefined && input.parent_task_id !== null) {
          if (input.parent_task_id === input.id) {
            throw new Error('Task cannot be its own parent');
          }
          const parent = state.tasks.find((candidate) => candidate.id === input.parent_task_id);
          if (!parent) throw new Error(`Parent task ${input.parent_task_id} not found`);
          if (parent.parent_task_id) throw new Error('Maximum subtask depth is 2 levels');
          if (state.tasks.some((candidate) => candidate.parent_task_id === input.id)) {
            throw new Error('Maximum subtask depth is 2 levels');
          }
        }
        const parentChanged =
          input.parent_task_id !== undefined && input.parent_task_id !== existing.parent_task_id;
        let nextSortOrder = existing.sort_order;
        if (parentChanged) {
          const targetParent = input.parent_task_id ?? null;
          const siblings = state.tasks.filter(
            (candidate) => candidate.parent_task_id === targetParent && candidate.id !== input.id,
          );
          nextSortOrder = siblings.reduce((max, t) => Math.max(max, t.sort_order), -1) + 1;
        }
        const updated = { ...existing, ...input, sort_order: nextSortOrder, updated_at: now() };
        state.tasks[index] = updated;
        return clone(updated);
      },
      async delete(id) {
        const ids = new Set([id]);
        for (const task of state.tasks) {
          if (ids.has(task.parent_task_id ?? '')) ids.add(task.id);
        }
        state.tasks = state.tasks.filter((task) => !ids.has(task.id));
        state.reminders = state.reminders.filter((reminder) => !ids.has(reminder.task_id));
      },
      async reorder(items) {
        const pendingParents = new Map<string, string | null>(
          items.map((item) => [item.id, item.parent_task_id]),
        );
        for (const item of items) {
          if (item.parent_task_id) {
            if (item.parent_task_id === item.id) throw new Error('Task cannot be its own parent');
            const parent = state.tasks.find((candidate) => candidate.id === item.parent_task_id);
            if (!parent) throw new Error(`Parent task ${item.parent_task_id} not found`);
            const parentEffectiveParent = pendingParents.has(parent.id)
              ? pendingParents.get(parent.id)
              : parent.parent_task_id;
            if (parentEffectiveParent) throw new Error('Maximum subtask depth is 2 levels');
            const stillHasChild = state.tasks.some((candidate) => {
              if (candidate.parent_task_id !== item.id) return false;
              const effective = pendingParents.has(candidate.id)
                ? pendingParents.get(candidate.id)
                : candidate.parent_task_id;
              return effective === item.id;
            });
            if (stillHasChild) throw new Error('Maximum subtask depth is 2 levels');
          }
        }
        for (const item of items) {
          const task = state.tasks.find((candidate) => candidate.id === item.id);
          if (task) {
            task.sort_order = item.sort_order;
            task.parent_task_id = item.parent_task_id;
            task.updated_at = now();
          }
        }
      },
      async duplicate(id) {
        const detail = await repositories.tasks.get(id);
        return repositories.tasks.create({
          title: `${detail.task.title} copy`,
          description: detail.task.description,
          tag_ids: detail.task.tag_ids,
          parent_task_id: detail.task.parent_task_id ?? undefined,
          due_date: detail.task.due_date ?? undefined,
          priority: detail.task.priority,
          reminder: detail.task.reminder ?? undefined,
          recurrence: detail.task.recurrence ?? undefined,
          my_day_date: detail.task.my_day_date,
        });
      },
      async addToMyDay(id) {
        return repositories.tasks.update({ id, my_day_date: today() });
      },
      async removeFromMyDay(id) {
        return repositories.tasks.update({ id, my_day_date: null });
      },
    },
    reminders: {
      async listForTask(taskId) {
        return clone(state.reminders.filter((reminder) => reminder.task_id === taskId));
      },
      async create({ taskId, offset, dueDate }) {
        const reminder: TaskReminder = {
          id: createId('reminder', state),
          task_id: taskId,
          offset,
          reminder_time: dueDate ?? now(),
          reminded: false,
          created_at: now(),
        };
        state.reminders.push(reminder);
        return clone(reminder);
      },
      async delete(id) {
        state.reminders = state.reminders.filter((reminder) => reminder.id !== id);
      },
      async clearForTask(taskId) {
        state.reminders = state.reminders.filter((reminder) => reminder.task_id !== taskId);
      },
    },
    tags: {
      async create(input) {
        const timestamp = now();
        const tag: Tag = {
          id: createId('tag', state),
          name: input.name,
          color: input.color ?? '#6366f1',
          icon: 'tag',
          sort_order: state.tags.length,
          parent_tag_id: input.parent_tag_id ?? null,
          created_at: timestamp,
          updated_at: timestamp,
        };
        state.tags.push(tag);
        return clone(tag);
      },
      async list() {
        return toTagTree(state.tags);
      },
      async update(id, input) {
        const index = state.tags.findIndex((tag) => tag.id === id);
        if (index === -1) throw new Error(`Tag not found: ${id}`);
        state.tags[index] = { ...state.tags[index], ...input, updated_at: now() };
        return clone(state.tags[index]);
      },
      async delete(id) {
        const ids = new Set([id]);
        for (const tag of state.tags) {
          if (ids.has(tag.parent_tag_id ?? '')) ids.add(tag.id);
        }
        state.tags = state.tags.filter((tag) => !ids.has(tag.id));
        state.tasks = state.tasks.map((task) =>
          task.tag_ids.some((tid) => ids.has(tid))
            ? { ...task, tag_ids: task.tag_ids.filter((tid) => !ids.has(tid)) }
            : task,
        );
      },
      async reorder(items) {
        for (const item of items) {
          const tag = state.tags.find((candidate) => candidate.id === item.id);
          if (tag) {
            tag.sort_order = item.sort_order;
            tag.updated_at = now();
          }
        }
      },
    },
    habits: {
      async create(input) {
        const timestamp = now();
        const habit: Habit = {
          id: createId('habit', state),
          name: input.name,
          color: input.color ?? '#10b981',
          icon: input.icon ?? 'check',
          frequency: input.frequency ?? 'daily',
          target_count: input.target_count ?? 1,
          sort_order: state.habits.length,
          created_at: timestamp,
          updated_at: timestamp,
        };
        state.habits.push(habit);
        return clone(habit);
      },
      async list() {
        return state.habits.sort((a, b) => a.sort_order - b.sort_order).map((habit) => habitStats(habit, state.habitLogs));
      },
      async update(id, input) {
        const index = state.habits.findIndex((habit) => habit.id === id);
        if (index === -1) throw new Error(`Habit not found: ${id}`);
        state.habits[index] = { ...state.habits[index], ...input, updated_at: now() };
        return clone(state.habits[index]);
      },
      async delete(id) {
        state.habits = state.habits.filter((habit) => habit.id !== id);
        state.habitLogs = state.habitLogs.filter((log) => log.habit_id !== id);
      },
      async reorder(items) {
        for (const item of items) {
          const habit = state.habits.find((candidate) => candidate.id === item.id);
          if (habit) {
            habit.sort_order = item.sort_order;
            habit.updated_at = now();
          }
        }
      },
      async toggleLog(habitId, date = today()) {
        const existingIndex = state.habitLogs.findIndex((log) => log.habit_id === habitId && log.log_date === date);
        if (existingIndex >= 0) {
          const [removed] = state.habitLogs.splice(existingIndex, 1);
          return clone({ ...removed, count: 0 });
        }
        const log: HabitLog = {
          id: createId('habit-log', state),
          habit_id: habitId,
          log_date: date,
          count: 1,
          note: '',
          created_at: now(),
        };
        state.habitLogs.push(log);
        return clone(log);
      },
    },
    attachments: {
      async uploadFile(taskId, sourcePath) {
        const attachment: Attachment = {
          id: createId('attachment', state),
          task_id: taskId,
          original_name: sourcePath.split(/[\\/]/).pop() ?? sourcePath,
          storage_name: sourcePath,
          mime_type: 'application/octet-stream',
          file_size: 0,
          thumbnail_name: null,
          created_at: now(),
        };
        state.attachments.push(attachment);
        return clone(attachment);
      },
      async uploadLink(taskId, url, title) {
        const attachment: Attachment = {
          id: createId('attachment', state),
          task_id: taskId,
          original_name: title ?? url,
          storage_name: url,
          mime_type: 'text/uri-list',
          file_size: 0,
          thumbnail_name: null,
          created_at: now(),
        };
        state.attachments.push(attachment);
        return clone(attachment);
      },
      async listForTask(taskId) {
        return clone(state.attachments.filter((attachment) => attachment.task_id === taskId));
      },
      async delete(id) {
        state.attachments = state.attachments.filter((attachment) => attachment.id !== id);
      },
      async getFilePath(id) {
        const attachment = state.attachments.find((item) => item.id === id);
        if (!attachment) throw new Error(`Attachment not found: ${id}`);
        return attachment.storage_name;
      },
    },
    taskNotes: {
      async open(taskId) {
        const existing = state.taskNotes.find((n) => n.task_id === taskId);
        if (existing) {
          existing.updated_at = now();
          return;
        }
        const note: TaskNote = {
          task_id: taskId,
          x: null,
          y: null,
          width: 280,
          height: 0,
          always_on_top: true,
          style: 'paper',
          collapsed: false,
          created_at: now(),
          updated_at: now(),
        };
        state.taskNotes.push(note);
      },
      async close(taskId) {
        state.taskNotes = state.taskNotes.filter((n) => n.task_id !== taskId);
      },
      async get(taskId) {
        return clone(state.taskNotes.find((n) => n.task_id === taskId) ?? null);
      },
      async list() {
        return clone(state.taskNotes);
      },
      async setAlwaysOnTop(taskId, on) {
        const note = state.taskNotes.find((n) => n.task_id === taskId);
        if (note) note.always_on_top = on;
      },
      async setStyle(taskId, style) {
        const note = state.taskNotes.find((n) => n.task_id === taskId);
        if (note) note.style = style;
      },
      async setCollapsed(taskId, collapsed) {
        const note = state.taskNotes.find((n) => n.task_id === taskId);
        if (note) note.collapsed = collapsed;
      },
    },
    settings: {
      async get(key) {
        return state.settings[key] ?? null;
      },
      async set(key, value) {
        state.settings[key] = value;
      },
      async getAll() {
        return clone(state.settings);
      },
      async backupDatabase() {},
      async exportCsv() {},
      async listWorkspaces() {
        // 与"全部任务"页面一致:只算顶层任务
        const liveTasks = state.tasks.filter((task) => !task.is_archived && !task.parent_task_id).length;
        return clone(state.workspaces.map((workspace) => ({ ...workspace, task_count: liveTasks })));
      },
      async createWorkspace(name, switchAfter) {
        return addWorkspace(name, switchAfter);
      },
      async addWorkspaceFromFile(_source, name, switchAfter) {
        return addWorkspace(name || '工作区', switchAfter);
      },
      async renameWorkspace(id, name) {
        const workspace = state.workspaces.find((item) => item.id === id);
        if (!workspace) throw new Error(`Workspace not found: ${id}`);
        workspace.name = name;
        return clone(workspace);
      },
      async deleteWorkspace(id) {
        if (state.workspaces.length <= 1) {
          throw new Error('至少保留一个工作区,不能删除最后一个工作区');
        }
        const index = state.workspaces.findIndex((item) => item.id === id);
        if (index < 0) throw new Error(`Workspace not found: ${id}`);
        state.workspaces.splice(index, 1);
        if (state.workspaces.every((item) => !item.is_active)) state.workspaces[0].is_active = true;
        return null;
      },
      async activateWorkspace(id) {
        const workspace = state.workspaces.find((item) => item.id === id);
        if (!workspace) throw new Error(`Workspace not found: ${id}`);
        for (const item of state.workspaces) item.is_active = item === workspace;
        workspace.last_activated_at = now();
      },
      async getStartupNotice() {
        return null;
      },
      async inspectBackup() {
        return { tasks: [], has_reviews: false };
      },
      async recoverFromBackup() {
        return { recovered: 0, replaced: 0, reviews_restored: 0 };
      },
      async getDashboardStats() {
        const roots = state.tasks.filter((task) => !task.is_archived && !task.parent_task_id);
        const total = roots.length;
        const completed = roots.filter((task) => task.is_completed && !task.is_abandoned).length;
        const incomplete = roots.filter((task) => !task.is_completed && !task.is_abandoned).length;
        const todayDate = today();
        return {
          total_tasks: total,
          completed_tasks: completed,
          incomplete_tasks: incomplete,
          overdue_tasks: roots.filter((task) => task.due_date && task.due_date.slice(0, 10) < todayDate && !task.is_completed && !task.is_abandoned).length,
          suspended_tasks: roots.filter((task) => task.is_suspended && !task.is_completed && !task.is_abandoned).length,
          abandoned_tasks: roots.filter((task) => task.is_abandoned).length,
          today_completed: roots.filter((task) => task.due_date?.slice(0, 10) === todayDate && task.is_completed && !task.is_abandoned).length,
          today_total: roots.filter((task) => task.due_date?.slice(0, 10) === todayDate).length,
          untagged_tasks: roots.filter((task) => !task.is_abandoned && task.tag_ids.length === 0).length,
          untagged_completed: roots.filter((task) => !task.is_abandoned && task.is_completed && task.tag_ids.length === 0).length,
          completion_by_date: [],
          daily_activity: [],
          tasks_by_tag: [],
          habit_logs_recent: [],
        };
      },
    },
    sync: {
      async getMeta(key) {
        return state.syncMeta[key] ?? null;
      },
      async setMeta(key, value) {
        state.syncMeta[key] = value;
      },
      async listMeta() {
        return Object.entries(state.syncMeta).map(([key, value]) => ({ key, value }));
      },
      async recordOperation(input: CreateSyncOperationInput) {
        const operation: SyncOperation = {
          op_id: input.op_id ?? createId('op', state),
          entity_type: input.entity_type,
          entity_id: input.entity_id,
          operation: input.operation,
          base_revision: input.base_revision ?? null,
          payload: input.payload,
          client_time: input.client_time ?? now(),
          device_id: input.device_id,
          status: 'pending',
          retry_count: 0,
          last_error: null,
          created_at: now(),
        };
        state.syncOperations.push(operation);
        return clone(operation);
      },
      async listOperations(status?: SyncOperationStatus) {
        return clone(state.syncOperations.filter((operation) => !status || operation.status === status));
      },
      async markOperationStatus(opId, status, lastError = null) {
        const operation = state.syncOperations.find((item) => item.op_id === opId);
        if (!operation) throw new Error(`Sync operation not found: ${opId}`);
        operation.status = status;
        operation.last_error = lastError;
        return clone(operation);
      },
      async incrementRetry(opId, lastError) {
        const operation = state.syncOperations.find((item) => item.op_id === opId);
        if (!operation) throw new Error(`Sync operation not found: ${opId}`);
        operation.retry_count += 1;
        operation.status = 'failed';
        operation.last_error = lastError;
        return clone(operation);
      },
      async saveConflict(input: CreateSyncConflictInput) {
        const conflict: SyncConflict = {
          id: input.id ?? createId('conflict', state),
          entity_type: input.entity_type,
          entity_id: input.entity_id,
          local_payload: input.local_payload,
          remote_payload: input.remote_payload,
          created_at: input.created_at ?? now(),
          resolved_at: null,
        };
        state.syncConflicts.push(conflict);
        return clone(conflict);
      },
      async listConflicts(entityType, entityId) {
        return clone(state.syncConflicts.filter((conflict) => {
          if (conflict.resolved_at) return false;
          if (entityType && conflict.entity_type !== entityType) return false;
          if (entityId && conflict.entity_id !== entityId) return false;
          return true;
        }));
      },
      async resolveConflict(id) {
        const conflict = state.syncConflicts.find((item) => item.id === id);
        if (!conflict) throw new Error(`Sync conflict not found: ${id}`);
        conflict.resolved_at = now();
        return clone(conflict);
      },
      async deriveEntityStatus(entityType, entityId) {
        const operations = state.syncOperations.filter((operation) => operation.entity_type === entityType && operation.entity_id === entityId);
        const conflicts = state.syncConflicts.filter((conflict) => conflict.entity_type === entityType && conflict.entity_id === entityId);
        return deriveStatus(operations, conflicts);
      },
    },
    ai: createMemoryAiRepository(state),
    platform: {
      kind: 'test',
      async hideToTray() {},
      async showMainFromWidget() {},
      async showWidgetContextMenu() {},
      async setWidgetBounds() {},
      async showPomodoroWindow() {},
      async hidePomodoroWindow() {},
      async enterPomodoroFullscreen() {},
      async exitPomodoroFullscreen() {},
      async sendNotification() {},
      async chooseFiles() {
        return [];
      },
      async chooseSavePath() {
        return null;
      },
      async readFileBytes() {
        return new Uint8Array();
      },
      toFileAssetUrl(path) {
        return path;
      },
      async share() {
        return { supported: false, reason: 'Memory platform adapter does not implement share.' };
      },
      async registerBackgroundWork() {
        return { supported: false, reason: 'Memory platform adapter does not implement background work.' };
      },
      async onFileDrop() {
        return () => {};
      },
    },
  };

  return { repositories, state };
}
