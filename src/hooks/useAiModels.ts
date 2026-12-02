import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getRepositories } from '../domain/repositories/current';
import type {
  AiVerification,
  AiVerificationKind,
  CreateConnectionInput,
  UpdateConnectionInput,
} from '../domain/models/ai';
import { errMessage } from '../lib/errMessage';

// AI 数据当前仅本机使用,不做跨端同步;查询键集中在 queryKeys 之外以降低侵入,
// 但沿用同样的 staleTime 风格。
export const aiQueryKeys = {
  all: ['ai'] as const,
  presets: () => [...aiQueryKeys.all, 'presets'] as const,
  connections: () => [...aiQueryKeys.all, 'connections'] as const,
  models: () => [...aiQueryKeys.all, 'models'] as const,
  defaultModel: () => [...aiQueryKeys.all, 'defaultModel'] as const,
  invocations: () => [...aiQueryKeys.all, 'invocations'] as const,
};

function invalidateAi(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: aiQueryKeys.all });
}

export function useAiPresets() {
  return useQuery({
    queryKey: aiQueryKeys.presets(),
    queryFn: () => getRepositories().ai.getPresets(),
    staleTime: Infinity,
  });
}

export function useAiConnections() {
  return useQuery({
    queryKey: aiQueryKeys.connections(),
    queryFn: () => getRepositories().ai.listConnections(),
  });
}

export function useAiModels() {
  return useQuery({
    queryKey: aiQueryKeys.models(),
    queryFn: () => getRepositories().ai.listModels(),
  });
}

export function useAiDefaultModel() {
  return useQuery({
    queryKey: aiQueryKeys.defaultModel(),
    queryFn: () => getRepositories().ai.getDefaultModel(),
  });
}

export function useAiInvocations(limit = 20) {
  return useQuery({
    queryKey: aiQueryKeys.invocations(),
    queryFn: () => getRepositories().ai.listInvocations(limit),
  });
}

export function useCreateAiConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateConnectionInput) => getRepositories().ai.createConnection(input),
    onSuccess: (conn) => {
      invalidateAi(queryClient);
      toast.success(`连接「${conn.name}」已保存`);
    },
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

export function useUpdateAiConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UpdateConnectionInput) => getRepositories().ai.updateConnection(input),
    onSuccess: () => {
      invalidateAi(queryClient);
      toast.success('连接已更新');
    },
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

export function useDeleteAiConnection() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => getRepositories().ai.deleteConnection(id),
    onSuccess: () => {
      invalidateAi(queryClient);
      toast.success('连接已删除');
    },
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

export function useSetAiConnectionEnabled() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, enabled }: { id: string; enabled: boolean }) =>
      getRepositories().ai.setConnectionEnabled(id, enabled),
    onSuccess: () => invalidateAi(queryClient),
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

export function useSetAiConnectionTimeout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, timeoutSecs }: { id: string; timeoutSecs: number | null }) =>
      getRepositories().ai.setConnectionTimeout(id, timeoutSecs),
    onSuccess: () => {
      invalidateAi(queryClient);
      toast.success('超时已更新,该连接的验证结论已标记过期');
    },
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

export function useCreateAiModel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ connectionId, modelId, displayName }: { connectionId: string; modelId: string; displayName?: string }) =>
      getRepositories().ai.createModel(connectionId, modelId, displayName),
    onSuccess: () => {
      invalidateAi(queryClient);
      toast.success('模型已添加');
    },
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

export function useDeleteAiModel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => getRepositories().ai.deleteModel(id),
    onSuccess: () => {
      invalidateAi(queryClient);
      toast.success('模型已删除');
    },
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

export function useSetAiDefaultModel() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (modelEntryId: string | null) => getRepositories().ai.setDefaultModel(modelEntryId),
    onSuccess: () => invalidateAi(queryClient),
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

export function useFetchAiModels() {
  // 不缓存:一次性获取动作
  return useMutation({
    mutationFn: (connectionId: string) => getRepositories().ai.fetchModels(connectionId),
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}

/** 三项验证的发起顺序与显示名;一键验证按此顺序逐项进行。 */
export const AI_VERIFY_KINDS: { kind: AiVerificationKind; label: string }[] = [
  { kind: 'basic', label: '基础调用' },
  { kind: 'stream', label: '流式接收' },
  { kind: 'breakdown', label: '任务拆解' },
];

/** `silent` 时不弹单项结果提示,由调用方汇总(一键验证用)。 */
export function useVerifyAiModel(opts?: { silent?: boolean }) {
  const queryClient = useQueryClient();
  const silent = opts?.silent ?? false;
  return useMutation({
    mutationFn: ({ modelEntryId, kind }: { modelEntryId: string; kind: AiVerificationKind }) =>
      getRepositories().ai.verifyModel(modelEntryId, kind),
    onSuccess: (verification) => {
      invalidateAi(queryClient);
      if (silent) return;
      if (verification.status === 'passed') {
        toast.success('验证通过');
      } else {
        toast.error(`验证未通过:${verification.detail ?? '请检查配置'}`);
      }
    },
    onError: (err: unknown) => {
      if (!silent) toast.error(errMessage(err));
    },
  });
}

/**
 * 一键验证:按 基础调用 → 流式接收 → 任务拆解 逐项发起,每项结论落库后立刻刷新徽标。
 * 只有基础调用未通过才停:它不通,后两项必然也不通,失败信息还更含糊。
 * 流式接收与任务拆解互不影响 —— 流式未通过时正式功能会退回整段接收,拆解验证本身也不走流式。
 */
export function useVerifyAiModelAll() {
  const verifyStep = useVerifyAiModel({ silent: true });
  const [running, setRunning] = useState(false);

  const run = async (modelEntryId: string) => {
    setRunning(true);
    try {
      const results: AiVerification[] = [];
      for (const { kind } of AI_VERIFY_KINDS) {
        const verification = await verifyStep.mutateAsync({ modelEntryId, kind });
        results.push(verification);
        if (kind === 'basic' && verification.status !== 'passed') break;
      }

      const failed = results.filter((v) => v.status !== 'passed');
      const labelOf = (v: AiVerification) => AI_VERIFY_KINDS.find((k) => k.kind === v.kind)?.label ?? v.kind;
      if (failed.length === 0) {
        toast.success('三项验证全部通过');
      } else if (failed[0].kind === 'basic') {
        toast.error(`基础调用未通过,已停止后续验证:${failed[0].detail ?? '请检查配置'}`);
      } else {
        const hint = failed.some((v) => v.kind === 'stream') ? '(AI 功能将改用整段接收)' : '';
        toast.error(`${failed.map(labelOf).join('、')}未通过${hint}:${failed[0].detail ?? '请检查配置'}`);
      }
      return results;
    } catch (err) {
      toast.error(errMessage(err));
    } finally {
      setRunning(false);
    }
  };

  return { verifyStep, running, run };
}

export function useClearAiInvocations() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => getRepositories().ai.clearInvocations(),
    onSuccess: () => {
      invalidateAi(queryClient);
      toast.success('调用摘要已清除');
    },
    onError: (err: unknown) => toast.error(errMessage(err)),
  });
}
