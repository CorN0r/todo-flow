import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle, Info, Loader2, PenLine, X,
} from 'lucide-react';
import { getRepositories } from '../../domain/repositories/current';
import { runPolish, usePolishStore } from '../../stores/polishStore';
import { wrapPlainText } from '../../lib/html';
import { useElapsedSeconds } from './useElapsedSeconds';

/**
 * 描述润色面板 = polishStore 会话的视图。
 * 会话(生成中/结果/编辑)存放在 store,退出详情再进来仍能看到进行中的请求
 * 或上次结果;采纳立即关闭面板,描述更新在后台落库。
 */
export function PolishPanel({
  taskId,
  currentDescriptionText,
  onBeforeGenerate,
  onAdopt,
  onClose,
  otherBusy = false,
}: {
  taskId: string;
  currentDescriptionText: string;
  onBeforeGenerate: () => Promise<void>;
  /** 立即返回;描述更新由调用方异步落库,失败自行提示。 */
  onAdopt: (newDescriptionHtml: string) => void;
  onClose: () => void;
  /** 同任务的拆解正在生成:后端按任务维度单飞,此时发起会被拒,先禁用。 */
  otherBusy?: boolean;
}) {
  useTranslation();
  const session = usePolishStore((s) => s.sessions[taskId]);
  const setText = usePolishStore((s) => s.setText);
  const setUserNote = usePolishStore((s) => s.setUserNote);
  const clear = usePolishStore((s) => s.clear);
  const [progressText, setProgressText] = useState('');
  const [starting, setStarting] = useState(false);
  // 会话建立前的润色方向草稿(首启后写入会话,重新生成可继续编辑)
  const [noteDraft, setNoteDraft] = useState('');
  // 本次视图挂载后累计收到的输出字数(重进面板从 0 重新累计,仅作活跃信号)
  const [generatedChars, setGeneratedChars] = useState(0);

  const generating = session?.status === 'generating';
  const done = session?.status === 'done';
  const failed = session?.status === 'error';
  const noteValue = session?.userNote ?? noteDraft;
  const elapsed = useElapsedSeconds(generating, session?.startedAt);

  const generate = useCallback(async () => {
    setStarting(true);
    setProgressText('');
    setGeneratedChars(0);
    try {
      await runPolish(taskId, currentDescriptionText, onBeforeGenerate, noteValue);
    } finally {
      setStarting(false);
    }
  }, [taskId, currentDescriptionText, onBeforeGenerate, noteValue]);

  // 流式进度:按会话 request_id 过滤(生成一开始就知道 id,重进面板同样生效)
  useEffect(() => {
    if (!generating || !session?.requestId) return;
    let unlisten: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      try {
        const { listen } = await import('@tauri-apps/api/event');
        const fn = await listen<{ request_id: string; delta?: string }>(
          'ai-request-progress',
          (event) => {
            if (cancelled) return;
            if (event.payload.request_id !== session.requestId) return;
            if (event.payload.delta) {
              setProgressText((prev) => (prev + event.payload.delta!).slice(-300));
              setGeneratedChars((c) => c + event.payload.delta!.length);
            }
          },
        );
        if (cancelled) fn();
        else unlisten = fn;
      } catch {
        // 测试/Web 环境无事件,静默
      }
    })();
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [generating, session?.requestId]);

  const cancel = async () => {
    if (!session?.requestId) return;
    // 乐观置为已取消:真实请求在跑则后端取消会让 invoke 返回并再次 fail(幂等);
    // 若会话卡在保存阶段(无后端请求),这是唯一能解除"生成中"的途径
    usePolishStore.getState().fail(taskId, '已取消');
    try {
      await getRepositories().ai.cancelRequest(session.requestId);
    } catch {
      // 取消失败不阻塞,请求结束后自然清理
    }
  };

  const adopt = useCallback(() => {
    const text = (session?.text ?? '').trim();
    if (!text) return;
    // 立即关闭并清除会话;描述更新后台落库,失败由调用方 toast
    onAdopt(wrapPlainText(text));
    clear(taskId);
    onClose();
  }, [session?.text, onAdopt, clear, taskId, onClose]);

  // 生成后描述又被人改过:结果基于旧内容,采纳会覆盖改动 → 明确提示
  const baseChanged =
    done && session !== undefined && currentDescriptionText.trim() !== session.baseDescriptionText.trim();

  return (
    <div className="rounded-xl border border-[var(--line-subtle)] bg-[var(--surface-recessed)]/65 p-3.5 space-y-2.5" data-testid="ai-polish-panel">
      <div className="flex items-center gap-2">
        <PenLine size={13} className="text-[var(--accent-ink)] shrink-0" />
        <span className="text-[12px] font-medium text-[var(--ink-primary)] flex-1 truncate">
          AI 润色描述
          {done && session?.modelSnapshot && (
            <span className="ml-1.5 text-[11px] text-[var(--ink-tertiary)] font-normal">{session.modelSnapshot}</span>
          )}
        </span>
        {(generating || starting) && (
          <>
            <Loader2 size={13} className="animate-spin text-[var(--accent-ink)]" />
            <button
              onClick={cancel}
              className="text-[11px] px-2 py-0.5 rounded-md text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors"
            >
              取消
            </button>
          </>
        )}
        <button onClick={onClose} className="text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors">
          <X size={14} />
        </button>
      </div>

      <p className="flex items-start gap-1.5 text-[11px] text-[var(--ink-tertiary)] leading-relaxed">
        <Info size={11} className="mt-0.5 shrink-0" />
        仅发送任务标题、描述文本与子任务标题;结果可编辑,采纳后仅替换描述字段。
        {currentDescriptionText.trim() ? '' : '当前描述为空,将根据标题生成。'}
      </p>

      {/* 润色方向(可选):随生成发送,重新生成前可修改 */}
      {!generating && (
        <input
          value={noteValue}
          onChange={(e) => {
            setNoteDraft(e.target.value);
            if (session) setUserNote(taskId, e.target.value);
          }}
          maxLength={200}
          placeholder="润色方向(可选,如:更正式 / 精简到三句话 / 突出数据成果)"
          className="w-full text-[12px] px-2.5 py-1.5 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] transition-colors"
          data-testid="ai-polish-note"
        />
      )}

      {generating && (
        <div className="rounded-lg bg-[var(--surface-elevated)] border border-[var(--line-hairline)] px-3 py-2 space-y-1" data-testid="ai-polish-progress">
          <p className="text-[11px] text-[var(--ink-secondary)] tabular-nums">
            已等待 {elapsed} 秒 · {generatedChars > 0 ? `已生成 ${generatedChars} 字` : '等待模型响应…(高峰期可能较久,可离开本页)'}
          </p>
          <div className="text-[11px] text-[var(--ink-tertiary)] font-mono break-all max-h-16 overflow-hidden">
            {progressText || '正在生成…(可离开本页,生成会继续)'}
          </div>
        </div>
      )}

      {(failed || starting) && !generating && (
        <div className="flex items-start gap-1.5 rounded-lg bg-[var(--signal-danger-soft)] px-3 py-2 text-[12px] text-[var(--signal-danger)]" data-testid="ai-polish-error">
          <AlertTriangle size={12} className="mt-0.5 shrink-0" />
          <span>{failed ? session?.error : ''}</span>
        </div>
      )}

      {failed && !generating && (
        <div className="flex justify-end">
          <button
            onClick={generate}
            disabled={otherBusy}
            title={otherBusy ? '该任务正在生成拆解,请先等它完成' : undefined}
            className="text-[12px] font-medium px-3.5 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors pressable"
          >
            <PenLine size={12} />重试
          </button>
        </div>
      )}

      {done && (
        <>
          {baseChanged && (
            <p className="text-[11px] text-[var(--signal-warning)]" data-testid="ai-polish-stale">
              生成后任务描述有改动,以下结果基于旧内容;采纳将覆盖当前描述。
            </p>
          )}
          <textarea
            value={session?.text ?? ''}
            onChange={(e) => setText(taskId, e.target.value)}
            rows={Math.min(10, Math.max(3, (session?.text ?? '').split('\n').length + 1))}
            className="w-full text-[13px] px-3 py-2 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] outline-none focus:border-[var(--line-strong)] text-[var(--ink-primary)] resize-y transition-colors"
            data-testid="ai-polish-draft"
          />
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[var(--ink-tertiary)] tabular-nums">
              {(session?.text ?? '').trim().length} 字
            </span>
            <div className="flex items-center gap-2">
              <button
                onClick={generate}
                disabled={otherBusy}
                title={otherBusy ? '该任务正在生成拆解,请先等它完成' : undefined}
                className="text-[12px] px-2.5 py-1.5 rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors"
              >
                重新生成
              </button>
              <button
                onClick={adopt}
                disabled={!(session?.text ?? '').trim()}
                className="text-[12px] font-medium px-3.5 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition-colors pressable"
                data-testid="ai-polish-adopt"
              >
                采纳
              </button>
            </div>
          </div>
        </>
      )}

      {!session && !generating && (
        <div className="flex justify-end">
          <button
            onClick={generate}
            disabled={starting || otherBusy}
            title={otherBusy ? '该任务正在生成拆解,请先等它完成' : undefined}
            className="text-[12px] font-medium px-3.5 py-1.5 rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1 transition-colors pressable"
          >
            {starting ? <Loader2 size={12} className="animate-spin" /> : <PenLine size={12} />}
            {currentDescriptionText.trim() ? '开始润色' : '生成描述'}
          </button>
        </div>
      )}
    </div>
  );
}
