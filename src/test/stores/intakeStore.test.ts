import { beforeEach, describe, expect, it, vi } from 'vitest';
import { waitFor } from '@testing-library/react';
import { createMemoryRepositories } from '../../domain/adapters/memory';
import { resetRepositories, setRepositoriesForTesting } from '../../domain/repositories/current';
import type { IntakeProposal } from '../../domain/models/ai';
import { buildApplyPayload, runIntake, useIntakeStore } from '../../stores/intakeStore';

function withAi(overrides: Record<string, unknown>) {
  const { repositories } = createMemoryRepositories();
  setRepositoriesForTesting({ ...repositories, ai: { ...repositories.ai, ...overrides } });
}

const sampleProposal: IntakeProposal = {
  proposal_id: 'intake-p1',
  request_id: 'intake-r1',
  model_snapshot: '测试 (gpt-4o)',
  assumptions: ['假设周内完成'],
  tasks: [
    {
      title: '发布新版本',
      description: '完整上线流程',
      priority: 3,
      due_date: '2026-12-25',
      tag_ids: ['tag-1'],
      subtasks: [
        { title: '跑回归测试', instructions: '运行全部测试', due_date: '2026-12-24' },
        { title: '写更新日志', instructions: '汇总变更点', due_date: null },
      ],
    },
    {
      title: '已存在的任务',
      description: '',
      priority: 0,
      due_date: null,
      tag_ids: [],
      subtasks: [],
    },
  ],
  used_stream: false,
  json_fallback: false,
  stripped_inline_images: 0,
};

describe('intakeStore', () => {
  beforeEach(() => {
    resetRepositories();
    useIntakeStore.getState().resetAll();
    vi.restoreAllMocks();
  });

  it('prevents concurrent generation re-entry and preserves preview on subsequent failure', async () => {
    let release!: (v: IntakeProposal) => void;
    const gate = new Promise<IntakeProposal>((r) => {
      release = r;
    });
    const generateIntake = vi.fn(() => gate);
    withAi({ generateIntake });

    useIntakeStore.getState().setRawText('准备发版并跑回归测试');
    const p1 = runIntake(['已存在的任务']);
    const p2 = runIntake(['已存在的任务']);
    await p2;
    await waitFor(() => expect(generateIntake).toHaveBeenCalledTimes(1));
    expect(useIntakeStore.getState().status).toBe('generating');

    release(sampleProposal);
    await p1;

    const afterDone = useIntakeStore.getState();
    expect(afterDone.status).toBe('done');
    expect(afterDone.tasks).toHaveLength(2);
    // 与已有任务同名的候选默认不勾选
    expect(afterDone.tasks[0].selected).toBe(true);
    expect(afterDone.tasks[1].selected).toBe(false);

    // 再次生成失败时保留上次预览
    withAi({
      generateIntake: vi.fn().mockRejectedValueOnce({ code: 'unsupported', message: '模型不支持图片' }),
    });
    await runIntake(['已存在的任务']);
    const afterErr = useIntakeStore.getState();
    expect(afterErr.status).toBe('error');
    expect(afterErr.errorCode).toBe('unsupported');
    expect(afterErr.tasks).toHaveLength(2);
  });

  it('promotes subtask to independent top-level task and builds apply payload cleanly', () => {
    useIntakeStore.getState().setBatchTagId('tag-1');
    useIntakeStore.getState().start('req-1', []);
    useIntakeStore.getState().finish(sampleProposal);

    const root = useIntakeStore.getState().tasks[0];
    const sub = root.subtasks[0];
    useIntakeStore.getState().promoteSubtask(root.key, sub.key);

    const tasks = useIntakeStore.getState().tasks;
    expect(tasks).toHaveLength(3);
    expect(tasks[0].subtasks).toHaveLength(1);
    expect(tasks[1].title).toBe('跑回归测试');
    expect(tasks[1].description).toBe('运行全部测试');
    expect(tasks[1].tag_ids).toEqual(['tag-1']);
    expect(tasks[1].priority).toBe(3);

    const payload = buildApplyPayload(tasks);
    expect(payload).toHaveLength(3);
    expect(payload[0].subtasks).toHaveLength(1);
    expect(payload[1].subtasks).toHaveLength(0);
  });

  it('defaults to no tags and applies or clears batchTagId uniformly across all preview tasks', () => {
    useIntakeStore.getState().start('req-2', []);
    useIntakeStore.getState().finish(sampleProposal);

    // 默认不加标签(即使 proposal 里携带旧字段也不会自动套用)
    expect(useIntakeStore.getState().tasks.every((t) => t.tag_ids.length === 0)).toBe(true);

    // 生成后统一指定归属标签 → 全批整齐套用
    useIntakeStore.getState().setBatchTagId('tag-proj');
    expect(useIntakeStore.getState().tasks.every((t) => t.tag_ids.join(',') === 'tag-proj')).toBe(true);

    // 单条微调仍支持
    const firstKey = useIntakeStore.getState().tasks[0].key;
    useIntakeStore.getState().toggleTaskTag(firstKey, 'tag-extra');
    expect(useIntakeStore.getState().tasks[0].tag_ids).toEqual(['tag-proj', 'tag-extra']);

    // 切回不添加标签 → 全批一键清空
    useIntakeStore.getState().setBatchTagId(null);
    expect(useIntakeStore.getState().tasks.every((t) => t.tag_ids.length === 0)).toBe(true);
  });

  it('enforces document and image attachment limits', () => {
    const docs = Array.from({ length: 6 }, (_, i) => ({
      id: `d-${i}`,
      name: `doc-${i}.md`,
      content: 'hello',
      charCount: 5,
      strippedInlineImages: 0,
    }));
    const docRes = useIntakeStore.getState().addDocuments(docs);
    expect(docRes.added).toBe(5);
    expect(docRes.skippedReason).toContain('5');
    expect(useIntakeStore.getState().documents).toHaveLength(5);

    const imgs = Array.from({ length: 5 }, (_, i) => ({
      id: `i-${i}`,
      name: `img-${i}.png`,
      dataUrl: 'data:image/png;base64,AAAA',
      sizeBytes: 10,
    }));
    const imgRes = useIntakeStore.getState().addImages(imgs);
    expect(imgRes.added).toBe(4);
    expect(imgRes.skippedReason).toContain('4');
    expect(useIntakeStore.getState().images).toHaveLength(4);
  });
});
