import { create } from 'zustand';
import { isAiError, type IntakeProposal, type IntakeTaskItem } from '../domain/models/ai';
import { aiFailureMessage } from '../lib/aiErrors';
import {
  INTAKE_MAX_DOCS,
  INTAKE_MAX_IMAGES,
  INTAKE_MAX_TOTAL_IMAGES_BYTES,
  type PreparedIntakeDoc,
  type PreparedIntakeImage,
} from '../lib/intakeFiles';

export type IntakeStatus = 'idle' | 'generating' | 'done' | 'error';

export interface DraftIntakeSubtask {
  key: string;
  title: string;
  instructions: string;
  due_date: string | null;
  selected: boolean;
}

export interface DraftIntakeTask {
  key: string;
  title: string;
  description: string;
  priority: number;
  due_date: string | null;
  tag_ids: string[];
  selected: boolean;
  showDescription: boolean;
  subtasks: DraftIntakeSubtask[];
}

interface IntakeStore {
  // 输入草稿(关闭弹窗后保留,直到清空或成功采纳)
  rawText: string;
  userNote: string;
  documents: PreparedIntakeDoc[];
  images: PreparedIntakeImage[];
  /** null 表示使用全局默认模型 */
  selectedModelEntryId: string | null;
  /** 统一归属标签:null 表示默认不添加标签;选中后生成时自动套用,也可一键覆盖当前预览 */
  batchTagId: string | null;

  // 生成会话
  status: IntakeStatus;
  requestId: string | null;
  proposalId: string | null;
  modelSnapshot: string | null;
  assumptions: string[];
  tasks: DraftIntakeTask[];
  operationId: string;
  startedAt: number | null;
  baseRootTitles: string[];
  error: string | null;
  errorCode: string | null;

  // 输入操作
  setRawText(text: string): void;
  setUserNote(note: string): void;
  setSelectedModelEntryId(modelEntryId: string | null): void;
  setBatchTagId(tagId: string | null): void;
  addDocuments(docs: PreparedIntakeDoc[]): { added: number; skippedReason?: string };
  removeDocument(id: string): void;
  addImages(imgs: PreparedIntakeImage[]): { added: number; skippedReason?: string };
  removeImage(id: string): void;
  clearImages(): void;

  // 会话操作
  start(requestId: string, baseRootTitles: string[]): void;
  finish(proposal: IntakeProposal): void;
  fail(message: string, code?: string | null): void;

  // 预览树编辑
  toggleTask(taskKey: string): void;
  toggleAllTasks(selected: boolean): void;
  updateTask(taskKey: string, patch: Partial<Omit<DraftIntakeTask, 'key' | 'subtasks'>>): void;
  toggleTaskTag(taskKey: string, tagId: string): void;
  removeTask(taskKey: string): void;
  toggleSubtask(taskKey: string, subKey: string): void;
  updateSubtask(taskKey: string, subKey: string, patch: Partial<Omit<DraftIntakeSubtask, 'key'>>): void;
  removeSubtask(taskKey: string, subKey: string): void;
  promoteSubtask(taskKey: string, subKey: string): void;

  clearProposal(): void;
  resetAll(): void;
}

function genId(prefix: string): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function buildDraftTasks(
  items: IntakeTaskItem[],
  existingRootTitles: string[],
  batchTagId: string | null,
): DraftIntakeTask[] {
  const existingLower = new Set(existingRootTitles.map((t) => t.trim().toLowerCase()));
  const seen = new Set<string>();
  const defaultTags = batchTagId ? [batchTagId] : [];
  return items.map((item) => {
    const keyNorm = item.title.trim().toLowerCase();
    const duplicate = keyNorm.length > 0 && (existingLower.has(keyNorm) || seen.has(keyNorm));
    if (keyNorm) seen.add(keyNorm);
    const subSeen = new Set<string>();
    const subtasks: DraftIntakeSubtask[] = item.subtasks.map((sub) => {
      const subNorm = sub.title.trim().toLowerCase();
      const subDup = subNorm.length > 0 && subSeen.has(subNorm);
      if (subNorm) subSeen.add(subNorm);
      return {
        key: genId('sub'),
        title: sub.title,
        instructions: sub.instructions,
        due_date: sub.due_date,
        selected: !subDup,
      };
    });
    return {
      key: genId('root'),
      title: item.title,
      description: item.description,
      priority: item.priority,
      due_date: item.due_date,
      tag_ids: [...defaultTags],
      selected: !duplicate,
      showDescription: item.description.trim().length > 0,
      subtasks,
    };
  });
}

export function buildApplyPayload(tasks: DraftIntakeTask[]): IntakeTaskItem[] {
  return tasks
    .filter((t) => t.selected && t.title.trim().length > 0)
    .map((t) => ({
      title: t.title.trim(),
      description: t.description.trim(),
      priority: t.priority,
      due_date: t.due_date && t.due_date.trim() ? t.due_date.trim() : null,
      tag_ids: [...t.tag_ids],
      subtasks: t.subtasks
        .filter((s) => s.selected && s.title.trim().length > 0)
        .map((s) => ({
          title: s.title.trim(),
          instructions: s.instructions.trim(),
          due_date: s.due_date && s.due_date.trim() ? s.due_date.trim() : null,
        })),
    }));
}

export const useIntakeStore = create<IntakeStore>((set, get) => ({
  rawText: '',
  userNote: '',
  documents: [],
  images: [],
  selectedModelEntryId: null,
  batchTagId: null,

  status: 'idle',
  requestId: null,
  proposalId: null,
  modelSnapshot: null,
  assumptions: [],
  tasks: [],
  operationId: genId('op-intake'),
  startedAt: null,
  baseRootTitles: [],
  error: null,
  errorCode: null,

  setRawText: (rawText) => set({ rawText }),
  setUserNote: (userNote) => set({ userNote }),
  setSelectedModelEntryId: (selectedModelEntryId) => set({ selectedModelEntryId }),
  setBatchTagId: (batchTagId) =>
    set((s) => ({
      batchTagId,
      // 已有预览结果时立即同步统一套用/清空,保证所见即所得
      tasks:
        s.tasks.length > 0
          ? s.tasks.map((t) => ({
              ...t,
              tag_ids: batchTagId ? [batchTagId] : [],
            }))
          : s.tasks,
    })),

  addDocuments: (incoming) => {
    const current = get().documents;
    const remaining = INTAKE_MAX_DOCS - current.length;
    if (remaining <= 0) {
      return { added: 0, skippedReason: `单次最多附加 ${INTAKE_MAX_DOCS} 个文档` };
    }
    const toAdd = incoming.slice(0, remaining);
    set({ documents: [...current, ...toAdd] });
    return {
      added: toAdd.length,
      skippedReason:
        toAdd.length < incoming.length ? `已达 ${INTAKE_MAX_DOCS} 个文档上限，其余已忽略` : undefined,
    };
  },

  removeDocument: (id) =>
    set((s) => ({ documents: s.documents.filter((d) => d.id !== id) })),

  addImages: (incoming) => {
    const current = get().images;
    let totalBytes = current.reduce((acc, img) => acc + img.dataUrl.length, 0);
    const next = [...current];
    let added = 0;
    let skippedReason: string | undefined;

    for (const img of incoming) {
      if (next.length >= INTAKE_MAX_IMAGES) {
        skippedReason = `单次最多附加 ${INTAKE_MAX_IMAGES} 张图片`;
        break;
      }
      if (totalBytes + img.dataUrl.length > INTAKE_MAX_TOTAL_IMAGES_BYTES) {
        skippedReason = '附加图片总大小超过 6MB 上限';
        break;
      }
      next.push(img);
      totalBytes += img.dataUrl.length;
      added += 1;
    }
    if (added > 0) set({ images: next });
    return { added, skippedReason };
  },

  removeImage: (id) =>
    set((s) => ({ images: s.images.filter((i) => i.id !== id) })),

  clearImages: () => set({ images: [] }),

  start: (requestId, baseRootTitles) =>
    set((s) => ({
      // 重新生成失败时保留旧候选(失败保留预览)
      status: 'generating',
      requestId,
      operationId: genId('op-intake'),
      startedAt: Date.now(),
      baseRootTitles,
      error: null,
      errorCode: null,
      proposalId: s.proposalId,
      tasks: s.tasks,
      assumptions: s.assumptions,
    })),

  finish: (proposal) =>
    set((s) => ({
      status: 'done',
      requestId: proposal.request_id,
      proposalId: proposal.proposal_id,
      modelSnapshot: proposal.model_snapshot,
      assumptions: proposal.assumptions,
      tasks: buildDraftTasks(proposal.tasks, s.baseRootTitles, s.batchTagId),
      operationId: genId('op-intake'),
      error: null,
      errorCode: null,
    })),

  fail: (message, code = null) =>
    set({
      status: 'error',
      error: message,
      errorCode: code,
    }),

  toggleTask: (taskKey) =>
    set((s) => ({
      tasks: s.tasks.map((t) => (t.key === taskKey ? { ...t, selected: !t.selected } : t)),
    })),

  toggleAllTasks: (selected) =>
    set((s) => ({
      tasks: s.tasks.map((t) => ({ ...t, selected })),
    })),

  updateTask: (taskKey, patch) =>
    set((s) => ({
      tasks: s.tasks.map((t) => (t.key === taskKey ? { ...t, ...patch } : t)),
    })),

  toggleTaskTag: (taskKey, tagId) =>
    set((s) => ({
      tasks: s.tasks.map((t) => {
        if (t.key !== taskKey) return t;
        const exists = t.tag_ids.includes(tagId);
        return {
          ...t,
          tag_ids: exists ? t.tag_ids.filter((id) => id !== tagId) : [...t.tag_ids, tagId],
        };
      }),
    })),

  removeTask: (taskKey) =>
    set((s) => ({
      tasks: s.tasks.filter((t) => t.key !== taskKey),
    })),

  toggleSubtask: (taskKey, subKey) =>
    set((s) => ({
      tasks: s.tasks.map((t) => {
        if (t.key !== taskKey) return t;
        const subtasks = t.subtasks.map((sub) =>
          sub.key === subKey ? { ...sub, selected: !sub.selected } : sub,
        );
        const targetNowSelected = subtasks.find((sub) => sub.key === subKey)?.selected ?? false;
        return {
          ...t,
          selected: targetNowSelected ? true : t.selected,
          subtasks,
        };
      }),
    })),

  updateSubtask: (taskKey, subKey, patch) =>
    set((s) => ({
      tasks: s.tasks.map((t) =>
        t.key === taskKey
          ? {
              ...t,
              subtasks: t.subtasks.map((sub) =>
                sub.key === subKey ? { ...sub, ...patch } : sub,
              ),
            }
          : t,
      ),
    })),

  removeSubtask: (taskKey, subKey) =>
    set((s) => ({
      tasks: s.tasks.map((t) =>
        t.key === taskKey
          ? { ...t, subtasks: t.subtasks.filter((sub) => sub.key !== subKey) }
          : t,
      ),
    })),

  promoteSubtask: (taskKey, subKey) =>
    set((s) => {
      const idx = s.tasks.findIndex((t) => t.key === taskKey);
      if (idx < 0) return s;
      const parent = s.tasks[idx];
      const sub = parent.subtasks.find((item) => item.key === subKey);
      if (!sub) return s;
      const updatedParent: DraftIntakeTask = {
        ...parent,
        subtasks: parent.subtasks.filter((item) => item.key !== subKey),
      };
      const promoted: DraftIntakeTask = {
        key: genId('root'),
        title: sub.title,
        description: sub.instructions,
        priority: parent.priority,
        due_date: sub.due_date ?? parent.due_date,
        tag_ids: [...parent.tag_ids],
        selected: true,
        showDescription: sub.instructions.trim().length > 0,
        subtasks: [],
      };
      const next = [...s.tasks];
      next.splice(idx, 1, updatedParent, promoted);
      return { tasks: next };
    }),

  clearProposal: () =>
    set({
      status: 'idle',
      requestId: null,
      proposalId: null,
      modelSnapshot: null,
      assumptions: [],
      tasks: [],
      startedAt: null,
      error: null,
      errorCode: null,
    }),

  resetAll: () =>
    set({
      rawText: '',
      userNote: '',
      documents: [],
      images: [],
      batchTagId: null,
      status: 'idle',
      requestId: null,
      proposalId: null,
      modelSnapshot: null,
      assumptions: [],
      tasks: [],
      operationId: genId('op-intake'),
      startedAt: null,
      baseRootTitles: [],
      error: null,
      errorCode: null,
    }),
}));

/**
 * 发起并托管一次 AI 收集整理请求:网络与状态收尾在 store 层完成,
 * 关闭弹窗后仍在后台继续执行,重新打开可无缝接续进度与结果。
 */
export async function runIntake(existingRootTitles: string[]): Promise<void> {
  const store = useIntakeStore.getState();
  if (store.status === 'generating') return;

  const requestId = genId('intake');
  store.start(requestId, existingRootTitles);

  try {
    const { getRepositories } = await import('../domain/repositories/current');
    const latest = useIntakeStore.getState();
    const proposal = await getRepositories().ai.generateIntake({
      rawText: latest.rawText,
      documents: latest.documents.map((d) => ({ name: d.name, content: d.content })),
      images: latest.images.map((i) => ({ name: i.name, data_url: i.dataUrl })),
      userNote: latest.userNote || undefined,
      modelEntryId: latest.selectedModelEntryId,
      requestId,
    });
    // 如果用户在等待期间已主动取消,忽略晚到的响应
    if (useIntakeStore.getState().requestId !== requestId || useIntakeStore.getState().status !== 'generating') {
      return;
    }
    useIntakeStore.getState().finish(proposal);
  } catch (e) {
    if (useIntakeStore.getState().requestId !== requestId) return;
    const code = isAiError(e) ? e.code : null;
    useIntakeStore.getState().fail(aiFailureMessage(e), code);
  }
}
