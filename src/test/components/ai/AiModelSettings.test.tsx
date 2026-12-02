import { describe, expect, it, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AiModelSettings } from '../../../components/ai/AiModelSettings';
import { renderWithProviders } from '../../test-utils';
import { setRepositoriesForTesting, resetRepositories } from '../../../domain/repositories/current';
import { createMemoryRepositories } from '../../../domain/adapters/memory';

describe('AiModelSettings', () => {
  beforeEach(() => {
    resetRepositories();
    vi.restoreAllMocks();
  });

  it('空态引导新增服务', () => {
    const { repositories } = createMemoryRepositories();
    setRepositoriesForTesting(repositories);
    renderWithProviders(<AiModelSettings />);
    expect(screen.getByText(/还没有配置模型服务/)).toBeInTheDocument();
  });

  it('新增连接 → 添加模型 → 设为默认 → 删除模型受保护', async () => {
    const { repositories } = createMemoryRepositories();
    setRepositoriesForTesting(repositories);

    renderWithProviders(<AiModelSettings />);

    // 新增连接
    await userEvent.click(screen.getByRole('button', { name: /新增服务/ }));
    await userEvent.type(screen.getByPlaceholderText('显示名称'), '测试服务');
    await userEvent.type(screen.getByPlaceholderText(/API 基础地址/), 'https://api.example.com/v1');
    await userEvent.type(screen.getByPlaceholderText(/API Key/), 'sk-test');
    await userEvent.click(screen.getByRole('button', { name: /保存连接/ }));

    await waitFor(() => expect(screen.getByText('测试服务')).toBeInTheDocument());
    expect(screen.getByText('Key 已配置')).toBeInTheDocument();

    // 手动添加模型(输入框内回车)
    const modelInput = screen.getByPlaceholderText(/手动填写模型标识/);
    await userEvent.type(modelInput, 'test-model{Enter}');

    await waitFor(() => expect(screen.getAllByText('test-model').length).toBeGreaterThan(0));

    // 设为默认 → 出现默认标记,删除按钮禁用
    await userEvent.click(screen.getByRole('button', { name: /设为默认/ }));
    await waitFor(() => expect(screen.getByText('默认')).toBeInTheDocument());
    const deleteButtons = screen.getAllByTitle(/删除/);
    expect(deleteButtons[0]).toBeDisabled();
  });

  it('单项验证:只有被点的按钮转圈,且只请求该类型', async () => {
    const { repositories } = createMemoryRepositories();
    setRepositoriesForTesting(repositories);
    const model = await seedModel(repositories);

    // 让验证挂起,以便观察请求进行中的按钮状态;放行后仍走原实现,保证结论落库
    const originalVerify = repositories.ai.verifyModel.bind(repositories.ai);
    let releaseVerify!: () => void;
    const pending = new Promise<void>((resolve) => (releaseVerify = resolve));
    const verifySpy = vi
      .spyOn(repositories.ai, 'verifyModel')
      .mockImplementation(async (modelEntryId, kind) => {
        await pending;
        return originalVerify(modelEntryId, kind);
      });

    renderWithProviders(<AiModelSettings />);

    const basic = await screen.findByRole('button', { name: '验证基础调用' });
    const stream = screen.getByRole('button', { name: '验证流式接收' });
    const breakdown = screen.getByRole('button', { name: '验证任务拆解' });
    const runAll = screen.getByRole('button', { name: '一键验证' });

    await userEvent.click(stream);

    await waitFor(() => expect(verifySpy).toHaveBeenCalledTimes(1));
    expect(verifySpy).toHaveBeenCalledWith(model.id, 'stream');

    // 请求进行中:验证类按钮都不可点(同一模型一次只跑一项),但只有被点的那个转圈
    expect(basic).toBeDisabled();
    expect(stream).toBeDisabled();
    expect(breakdown).toBeDisabled();
    expect(runAll).toBeDisabled();
    expect(stream.querySelector('.animate-spin')).not.toBeNull();
    expect(basic.querySelector('.animate-spin')).toBeNull();
    expect(breakdown.querySelector('.animate-spin')).toBeNull();
    expect(runAll.querySelector('.animate-spin')).toBeNull();

    releaseVerify();

    await waitFor(() => expect(screen.getAllByText('已通过')).toHaveLength(1));
    // 只落了被点的那一项,另外两项仍是未验证
    expect(verifySpy).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('已通过')).toHaveLength(1);
    expect(screen.getAllByText('未验证')).toHaveLength(2);
  });

  it('一键验证:按顺序逐项发起,进行中只有当前项转圈,结束只汇总提示一次', async () => {
    const { repositories } = createMemoryRepositories();
    setRepositoriesForTesting(repositories);
    const { toast } = await import('sonner');
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    await seedModel(repositories);

    const originalVerify = repositories.ai.verifyModel.bind(repositories.ai);
    // 流式这一步先挂住,以便观察"基础已通过、流式进行中"的中间状态
    let releaseStream!: () => void;
    const streamGate = new Promise<void>((resolve) => (releaseStream = resolve));
    const verifySpy = vi.spyOn(repositories.ai, 'verifyModel').mockImplementation(async (modelEntryId, kind) => {
      if (kind === 'stream') await streamGate;
      return originalVerify(modelEntryId, kind);
    });

    renderWithProviders(<AiModelSettings />);

    const basic = await screen.findByRole('button', { name: '验证基础调用' });
    const stream = screen.getByRole('button', { name: '验证流式接收' });
    const breakdown = screen.getByRole('button', { name: '验证任务拆解' });
    const runAll = screen.getByRole('button', { name: '一键验证' });

    await userEvent.click(runAll);

    await waitFor(() => expect(verifySpy).toHaveBeenCalledTimes(2));
    expect(kindsOf(verifySpy)).toEqual(['basic', 'stream']);

    // 基础调用的结论已经落库并显示;流式转圈;拆解还没开始
    expect(screen.getAllByText('已通过')).toHaveLength(1);
    expect(screen.getAllByText('未验证')).toHaveLength(2);
    expect(runAll.querySelector('.animate-spin')).not.toBeNull();
    expect(runAll).toBeDisabled();
    expect(basic).toBeDisabled();
    expect(stream).toBeDisabled();
    expect(breakdown).toBeDisabled();
    expect(basic.querySelector('.animate-spin')).toBeNull();
    expect(stream.querySelector('.animate-spin')).not.toBeNull();
    expect(breakdown.querySelector('.animate-spin')).toBeNull();

    releaseStream();

    await waitFor(() => expect(runAll).toBeEnabled());
    expect(kindsOf(verifySpy)).toEqual(['basic', 'stream', 'breakdown']);
    expect(screen.getAllByText('已通过')).toHaveLength(3);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith('三项验证全部通过');
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('一键验证:基础调用未通过即停,不再发起后两项', async () => {
    const { repositories } = createMemoryRepositories();
    setRepositoriesForTesting(repositories);
    const { toast } = await import('sonner');
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    await seedModel(repositories);

    const verifySpy = vi.spyOn(repositories.ai, 'verifyModel').mockImplementation(async (modelEntryId, kind) => ({
      id: `ai-verify-${kind}`,
      model_entry_id: modelEntryId,
      kind,
      status: 'failed',
      fingerprint: 'memory',
      detail: 'HTTP 401',
      verified_at: new Date().toISOString(),
    }));

    renderWithProviders(<AiModelSettings />);
    const runAll = await screen.findByRole('button', { name: '一键验证' });

    await userEvent.click(runAll);

    await waitFor(() => expect(runAll).toBeEnabled());
    expect(kindsOf(verifySpy)).toEqual(['basic']);
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('基础调用未通过,已停止后续验证:HTTP 401');
  });

  it('一键验证:流式接收未通过不影响任务拆解,并提示会退回整段接收', async () => {
    const { repositories } = createMemoryRepositories();
    setRepositoriesForTesting(repositories);
    const { toast } = await import('sonner');
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
    await seedModel(repositories);

    const originalVerify = repositories.ai.verifyModel.bind(repositories.ai);
    const verifySpy = vi.spyOn(repositories.ai, 'verifyModel').mockImplementation(async (modelEntryId, kind) => {
      if (kind !== 'stream') return originalVerify(modelEntryId, kind);
      return {
        id: 'ai-verify-stream',
        model_entry_id: modelEntryId,
        kind,
        status: 'failed',
        fingerprint: 'memory',
        detail: '服务不支持流式',
        verified_at: new Date().toISOString(),
      };
    });

    renderWithProviders(<AiModelSettings />);
    const runAll = await screen.findByRole('button', { name: '一键验证' });

    await userEvent.click(runAll);

    await waitFor(() => expect(runAll).toBeEnabled());
    expect(kindsOf(verifySpy)).toEqual(['basic', 'stream', 'breakdown']);
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith('流式接收未通过(AI 功能将改用整段接收):服务不支持流式');
  });
});

/** 建一个连接并在下面挂一个模型,返回模型。 */
async function seedModel(repositories: ReturnType<typeof createMemoryRepositories>['repositories']) {
  const connection = await repositories.ai.createConnection({
    name: '测试服务',
    protocol: 'openai_chat',
    base_url: 'https://api.example.com/v1',
    preset_id: null,
    timeout_secs: null,
    api_key: 'sk-test',
  });
  return repositories.ai.createModel(connection.id, 'test-model');
}

function kindsOf(spy: { mock: { calls: unknown[][] } }) {
  return spy.mock.calls.map(([, kind]) => kind);
}
