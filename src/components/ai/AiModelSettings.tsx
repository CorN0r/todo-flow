import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bot, ChevronDown, ChevronRight, KeyRound, Loader2, Plus, RefreshCw, ShieldCheck,
  Sparkles, Trash2, CircleCheck, CircleX, CircleHelp,
} from 'lucide-react';
import {
  AI_VERIFY_KINDS, useAiConnections, useAiDefaultModel, useAiInvocations, useAiModels, useAiPresets,
  useCreateAiConnection, useCreateAiModel, useDeleteAiConnection, useDeleteAiModel,
  useFetchAiModels, useSetAiConnectionEnabled, useSetAiDefaultModel,
  useUpdateAiConnection, useVerifyAiModel, useVerifyAiModelAll, useClearAiInvocations,
} from '../../hooks/useAiModels';
import type { AiConnectionInfo, AiModelInfo, AiVerificationKind } from '../../domain/models/ai';
import { verificationOf } from '../../domain/models/ai';
import { cn } from '../../lib/cn';

function VerificationBadge({ model, kind }: { model: AiModelInfo; kind: AiVerificationKind }) {
  const v = verificationOf(model, kind);
  if (!v || v.status === 'unknown') {
    return <span className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-muted)]"><CircleHelp size={12} />未验证</span>;
  }
  if (v.status === 'passed') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--signal-success)]" title={v.detail ?? undefined}>
        <CircleCheck size={12} />已通过
      </span>
    );
  }
  if (v.status === 'expired') {
    return <span className="inline-flex items-center gap-1 text-[11px] text-[var(--signal-warning)]"><CircleHelp size={12} />已过期</span>;
  }
  return (
    <span className="inline-flex items-center gap-1 text-[11px] text-[var(--signal-danger)]" title={v.detail ?? undefined}>
      <CircleX size={12} />{v.status === 'unsupported' ? '不支持' : '未通过'}
    </span>
  );
}

function ConnectionForm({
  onDone,
  editing,
}: {
  onDone: () => void;
  editing?: AiConnectionInfo;
}) {
  const { data: presets = [] } = useAiPresets();
  const createConnection = useCreateAiConnection();
  const updateConnection = useUpdateAiConnection();

  const initialPreset = editing?.preset_id ?? 'custom';
  const [presetId, setPresetId] = useState(initialPreset);
  const [name, setName] = useState(editing?.name ?? '');
  const [baseUrl, setBaseUrl] = useState(editing?.base_url ?? '');
  const [apiKey, setApiKey] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [timeoutSecs, setTimeoutSecs] = useState<string>(editing?.timeout_secs ? String(editing.timeout_secs) : '');

  const preset = presets.find((p) => p.id === presetId);
  const effectiveBaseUrl = baseUrl || preset?.base_url || '';

  const applyPreset = (id: string) => {
    setPresetId(id);
    const p = presets.find((x) => x.id === id);
    if (p && p.base_url) setBaseUrl(p.base_url);
    if (p && !name) setName(p.name);
  };

  const submit = () => {
    if (!name.trim() || !effectiveBaseUrl.trim()) return;
    if (!editing && !apiKey.trim()) return;
    if (editing) {
      updateConnection.mutate(
        {
          id: editing.id,
          name: name.trim(),
          base_url: effectiveBaseUrl.trim(),
          ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
        },
        { onSuccess: onDone },
      );
    } else {
      createConnection.mutate(
        {
          name: name.trim(),
          protocol: 'openai_chat',
          base_url: effectiveBaseUrl.trim(),
          preset_id: presetId === 'custom' ? null : presetId,
          timeout_secs: timeoutSecs ? Number(timeoutSecs) : null,
          api_key: apiKey.trim(),
        },
        { onSuccess: onDone },
      );
    }
  };

  const busy = createConnection.isPending || updateConnection.isPending;

  return (
    <div className="rounded-xl border border-[var(--line-subtle)] bg-[var(--surface-recessed)]/50 p-4 space-y-3">
      {!editing && (
        <div className="flex flex-wrap gap-1.5">
          {presets.map((p) => (
            <button
              key={p.id}
              onClick={() => applyPreset(p.id)}
              title={p.note}
              className={cn(
                'px-2.5 py-1 rounded-md text-[12px] transition-colors',
                presetId === p.id
                  ? 'bg-[var(--action-primary)] text-[var(--action-primary-ink)] font-medium'
                  : 'bg-[var(--surface-elevated)] border border-[var(--line-hairline)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="显示名称"
          className="text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
        />
        <input
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder="API 基础地址,如 https://api.example.com/v1"
          className="text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
        />
      </div>
      <input
        type="password"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder={editing ? '替换 API Key(留空保持不变)' : 'API Key(仅存入系统凭证管理器)'}
        className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
      />
      <button
        type="button"
        onClick={() => setShowAdvanced((s) => !s)}
        className="inline-flex items-center gap-1 text-[12px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] transition-colors"
      >
        {showAdvanced ? <ChevronDown size={13} /> : <ChevronRight size={13} />}高级选项
      </button>
      {showAdvanced && (
        <div className="flex items-center gap-2 text-[12px] text-[var(--ink-secondary)]">
          <span>单次请求超时(秒,默认 120)</span>
          <input
            value={timeoutSecs}
            onChange={(e) => setTimeoutSecs(e.target.value.replace(/\D/g, ''))}
            placeholder="120"
            className="w-20 px-2 py-1 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] tabular-nums transition-colors"
          />
        </div>
      )}
      <p className="text-[11px] text-[var(--ink-tertiary)] leading-relaxed">
        地址填写到基础路径即可(不需要包含 /chat/completions);是否带 /v1 取决于你的服务商文档。
        {!editing && ' 首版预设标记为"文档适配",未做真实调用验收。'}
      </p>
      <div className="flex justify-end gap-2">
        <button onClick={onDone} className="px-3 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors">
          取消
        </button>
        <button
          onClick={submit}
          disabled={busy || !name.trim() || !effectiveBaseUrl.trim() || (!editing && !apiKey.trim())}
          className="px-4 py-1.5 rounded-lg text-[13px] font-medium bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 transition-colors pressable"
        >
          {busy && <Loader2 size={13} className="animate-spin" />}保存连接
        </button>
      </div>
    </div>
  );
}

function ModelRow({
  model,
  isDefault,
}: {
  model: AiModelInfo;
  isDefault: boolean;
}) {
  const setDefault = useSetAiDefaultModel();
  const deleteModel = useDeleteAiModel();
  const verify = useVerifyAiModel();
  const verifyAll = useVerifyAiModelAll();

  const busy = verify.isPending || verifyAll.running;
  // 正在进行的那一项:单项验证,或一键验证眼下的这一步
  const pendingKind = verify.isPending
    ? verify.variables?.kind
    : verifyAll.verifyStep.isPending
      ? verifyAll.verifyStep.variables?.kind
      : undefined;

  return (
    <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/40 p-3 space-y-2">
      <div className="flex items-center gap-2">
        <span className="text-[13px] font-medium text-[var(--ink-primary)] flex-1 truncate">
          {model.display_name}
          <span className="ml-1.5 text-[11px] font-mono text-[var(--ink-muted)] font-normal">{model.model_id}</span>
        </span>
        {isDefault ? (
          <span className="text-[11px] px-2 py-0.5 rounded-md bg-[var(--surface-active)] text-[var(--ink-primary)] font-medium">默认</span>
        ) : (
          <button
            onClick={() => setDefault.mutate(model.id)}
            className="text-[11px] px-2 py-0.5 rounded-md text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors"
          >
            设为默认
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button
          onClick={() => {
            void verifyAll.run(model.id);
          }}
          disabled={busy}
          title="依次验证基础调用、流式接收、任务拆解"
          className={cn(
            'inline-flex items-center gap-1 text-[11px] font-medium px-2 py-1 rounded-md border border-transparent bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors pressable',
            verifyAll.running ? 'cursor-default' : 'disabled:opacity-50 disabled:cursor-not-allowed',
          )}
        >
          {verifyAll.running ? <Loader2 size={11} className="animate-spin" /> : <ShieldCheck size={11} />}
          一键验证
        </button>
        {AI_VERIFY_KINDS.map(({ kind, label }) => {
          const running = pendingKind === kind;
          return (
            <button
              key={kind}
              onClick={() => verify.mutate({ modelEntryId: model.id, kind })}
              disabled={busy}
              className={cn(
                'inline-flex items-center text-[11px] px-2 py-1 rounded-md border border-[var(--line-hairline)] bg-[var(--surface-elevated)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors',
                running ? 'cursor-default' : 'disabled:opacity-50',
              )}
            >
              {/* 转圈出现时按钮宽 15px,宽度平滑过渡。换到下一步时上一个收、下一个放同时发生,
                  右侧的按钮和徽标不动;只有整轮开始、结束各变化 15px。别给三个按钮同时留位:
                  多出的 45px 会把最后一个徽标挤到第二行 */}
              <span
                className={cn(
                  'inline-flex justify-end overflow-hidden transition-[width] duration-200',
                  running ? 'w-[15px]' : 'w-0',
                )}
              >
                {running ? <Loader2 size={11} className="animate-spin" /> : null}
              </span>
              验证{label}
            </button>
          );
        })}
        <span className="flex-1" />
        {AI_VERIFY_KINDS.map(({ kind }) => (
          <VerificationBadge key={kind} model={model} kind={kind} />
        ))}
      </div>
      <div className="flex items-center gap-2">
        <button
          onClick={() => deleteModel.mutate(model.id)}
          disabled={isDefault || busy}
          title={isDefault ? '默认模型不能直接删除,请先更换默认' : '删除模型'}
          className="text-[11px] inline-flex items-center gap-1 text-[var(--ink-muted)] hover:text-[var(--signal-danger)] disabled:opacity-35 disabled:cursor-not-allowed transition-colors"
        >
          <Trash2 size={11} />删除
        </button>
      </div>
    </div>
  );
}

function ConnectionCard({
  connection,
  models,
  defaultModelId,
}: {
  connection: AiConnectionInfo;
  models: AiModelInfo[];
  defaultModelId: string | null;
}) {
  const [expanded, setExpanded] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const deleteConnection = useDeleteAiConnection();
  const setEnabled = useSetAiConnectionEnabled();
  const fetchModels = useFetchAiModels();
  const createModel = useCreateAiModel();
  const [manualModelId, setManualModelId] = useState('');

  const myModels = models.filter((m) => m.connection_id === connection.id);

  return (
    <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] overflow-hidden">
      <div className="flex items-center gap-2 px-3.5 py-3">
        <button onClick={() => setExpanded((e) => !e)} className="flex-1 flex items-center gap-2 text-left min-w-0">
          {expanded ? <ChevronDown size={14} className="text-[var(--ink-muted)] shrink-0" /> : <ChevronRight size={14} className="text-[var(--ink-muted)] shrink-0" />}
          <span className="text-[13px] font-medium text-[var(--ink-primary)] shrink-0">{connection.name}</span>
          <span className="text-[11px] font-mono text-[var(--ink-muted)] truncate hidden sm:inline">{connection.base_url}</span>
        </button>
        <span
          className={cn(
            'inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md shrink-0',
            connection.credential_present
              ? 'text-[var(--signal-success)] bg-[var(--signal-success-soft)]'
              : 'text-[var(--signal-warning)] bg-[var(--signal-warning-soft)]',
          )}
        >
          <KeyRound size={11} />
          {connection.credential_present ? 'Key 已配置' : '需重新填写 Key'}
        </span>
        <label className="inline-flex items-center gap-1.5 text-[11.5px] text-[var(--ink-secondary)] cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={connection.enabled}
            onChange={(e) => setEnabled.mutate({ id: connection.id, enabled: e.target.checked })}
            className="accent-[var(--action-primary)]"
          />
          启用
        </label>
      </div>
      {expanded && (
        <div className="px-3.5 pb-3.5 space-y-2.5 border-t border-[var(--line-hairline)] pt-3">
          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchModels.mutate(connection.id)}
              disabled={fetchModels.isPending}
              className="text-[11.5px] inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/60 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] disabled:opacity-50 transition-colors"
            >
              {fetchModels.isPending ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
              获取模型列表
            </button>
            {fetchModels.data && <span className="text-[11px] text-[var(--ink-tertiary)]">获取到 {fetchModels.data.length} 个,点击下方添加</span>}
            {fetchModels.isError && <span className="text-[11px] text-[var(--signal-warning)]">获取失败,可手动填写</span>}
          </div>

          {fetchModels.data && fetchModels.data.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {fetchModels.data
                .filter((id) => !myModels.some((m) => m.model_id === id))
                .slice(0, 30)
                .map((id) => (
                  <button
                    key={id}
                    onClick={() => createModel.mutate({ connectionId: connection.id, modelId: id })}
                    className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-[var(--surface-recessed)] text-[var(--ink-secondary)] hover:bg-[var(--action-primary)] hover:text-[var(--action-primary-ink)] transition-colors"
                  >
                    + {id}
                  </button>
                ))}
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              value={manualModelId}
              onChange={(e) => setManualModelId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  createModel.mutate(
                    { connectionId: connection.id, modelId: manualModelId.trim() },
                    { onSuccess: () => setManualModelId('') },
                  );
                }
              }}
              placeholder="手动填写模型标识,如 deepseek-chat"
              className="flex-1 text-[12px] px-2.5 py-1.5 rounded-lg border border-dashed border-[var(--line-subtle)] bg-transparent outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
            />
            <button
              onClick={() =>
                createModel.mutate(
                  { connectionId: connection.id, modelId: manualModelId.trim() },
                  { onSuccess: () => setManualModelId('') },
                )
              }
              disabled={!manualModelId.trim()}
              className="shrink-0 w-7 h-7 rounded-lg flex items-center justify-center bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 transition-colors pressable"
            >
              <Plus size={14} style={{ strokeWidth: 2.25 }} />
            </button>
          </div>

          <div className="space-y-2">
            {myModels.map((m) => (
              <ModelRow key={m.id} model={m} isDefault={defaultModelId === m.id} />
            ))}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              onClick={() => setShowForm((s) => !s)}
              className="text-[11.5px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] inline-flex items-center gap-1 transition-colors"
            >
              <ShieldCheck size={11} />{showForm ? '收起' : '替换 Key / 修改地址'}
            </button>
            <span className="flex-1" />
            <button
              onClick={() => deleteConnection.mutate(connection.id)}
              className="text-[11.5px] inline-flex items-center gap-1 text-[var(--ink-muted)] hover:text-[var(--signal-danger)] transition-colors"
            >
              <Trash2 size={11} />删除连接
            </button>
          </div>
          {showForm && <ConnectionForm editing={connection} onDone={() => setShowForm(false)} />}
        </div>
      )}
    </div>
  );
}

export function AiModelSettings() {
  useTranslation();
  const { data: connections = [] } = useAiConnections();
  const { data: models = [] } = useAiModels();
  const { data: defaultModelId } = useAiDefaultModel();
  const { data: invocations = [] } = useAiInvocations(10);
  const clearInvocations = useClearAiInvocations();
  const [showNewForm, setShowNewForm] = useState(false);

  const defaultModel = useMemo(
    () => models.find((m) => m.id === defaultModelId),
    [models, defaultModelId],
  );

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Bot size={15} className="text-[var(--ink-tertiary)]" />
          <span className="section-label">AI 模型</span>
        </div>
        <button
          onClick={() => setShowNewForm((s) => !s)}
          disabled={showNewForm}
          className="text-[12px] font-medium inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 transition-colors pressable"
        >
          <Plus size={12} />新增服务
        </button>
      </div>

      {showNewForm && <ConnectionForm onDone={() => setShowNewForm(false)} />}

      {connections.length === 0 && !showNewForm && (
        <p className="text-[12.5px] text-[var(--ink-tertiary)] py-2 leading-relaxed">
          还没有配置模型服务。点击"新增服务",使用预设或自定义兼容地址;API Key 只保存在本机系统凭证存储中。
        </p>
      )}

      <div className="space-y-2.5">
        {connections.map((c) => (
          <ConnectionCard key={c.id} connection={c} models={models} defaultModelId={defaultModelId ?? null} />
        ))}
      </div>

      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] p-3.5 space-y-1.5">
        <div className="flex items-center gap-2">
          <Sparkles size={13} className="text-[var(--accent-ink)]" />
          <span className="text-[12.5px] font-medium text-[var(--ink-primary)]">全局默认模型</span>
        </div>
        <p className="text-[12px] text-[var(--ink-secondary)]">
          {defaultModel
            ? `当前:${defaultModel.display_name}(所有 AI 功能共用)`
            : '尚未选择。验证通过某个模型后,点击"设为默认"。'}
        </p>
      </div>

      <div className="rounded-xl border border-[var(--line-hairline)] bg-[var(--surface-elevated)] p-3.5 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] font-medium text-[var(--ink-primary)]">最近调用</span>
          <button
            onClick={() => clearInvocations.mutate()}
            className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--signal-danger)] transition-colors"
          >
            清除摘要
          </button>
        </div>
        {invocations.length === 0 && <p className="text-[11.5px] text-[var(--ink-muted)]">暂无调用记录(仅保存摘要,不含请求与回复内容)</p>}
        {invocations.slice(0, 5).map((inv) => (
          <div key={inv.id} className="flex items-center gap-2 text-[11.5px] text-[var(--ink-secondary)] tabular-nums">
            <span
              className={cn(
                'w-1.5 h-1.5 rounded-full shrink-0',
                inv.status === 'success' ? 'bg-[var(--signal-success)]' : inv.status === 'cancelled' ? 'bg-[var(--ink-muted)]' : 'bg-[var(--signal-danger)]',
              )}
            />
            <span className="truncate flex-1">
              {inv.connection_snapshot}
              {inv.error_code ? ` · ${inv.error_code}` : ''}
              {inv.usage?.total_tokens != null ? ` · ${inv.usage.total_tokens} tokens` : ''}
            </span>
            <span className="shrink-0 text-[var(--ink-muted)]">{inv.created_at.slice(5, 16)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
