import { useState, useCallback, useRef, useEffect } from 'react';
import { getShortcutDisplay, normalizeKeys } from '../../types/shortcuts';

interface KeyCaptureProps {
  currentKeys: string;
  onSave: (keys: string) => void;
  conflict?: string;
  error?: string;
}

/**
 * 快捷键录制组件。
 * 点击进入录制态，按任意键组合记录快捷键。
 * Escape 取消录制，Backspace/Delete 清空快捷键。
 */
export function KeyCapture({ currentKeys, onSave, conflict, error }: KeyCaptureProps) {
  const [capturing, setCapturing] = useState(false);
  const [captureBuffer, setCaptureBuffer] = useState('');
  const ref = useRef<HTMLButtonElement>(null);

  const handleClick = useCallback(() => {
    setCapturing(true);
    setCaptureBuffer('');
  }, []);

  // 转移焦点(点击组件外部,包括其他快捷键)时取消录制态,还原为未修改状态
  useEffect(() => {
    if (!capturing) return;
    const onMouseDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setCapturing(false);
        setCaptureBuffer('');
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [capturing]);

  useEffect(() => {
    if (!capturing) return;

    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.key === 'Escape') {
        setCapturing(false);
        setCaptureBuffer('');
        return;
      }

      if (e.key === 'Backspace' || e.key === 'Delete') {
        setCapturing(false);
        setCaptureBuffer('');
        onSave('');
        return;
      }

      // 跳过纯修饰键
      if (['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;

      // 构建组合键字符串
      const parts: string[] = [];
      if (e.ctrlKey) parts.push('Ctrl');
      if (e.shiftKey) parts.push('Shift');
      if (e.altKey) parts.push('Alt');
      if (e.metaKey) parts.push('Super');

      // 将 key 映射为规范形式
      const raw = e.key;
      const normalized = normalizeKeys(raw) || raw;
      parts.push(normalized);
      const combined = parts.join('+');

      setCaptureBuffer(combined);
      onSave(combined);
      setCapturing(false);
    };

    document.addEventListener('keydown', onKeyDown, true);
    return () => document.removeEventListener('keydown', onKeyDown, true);
  }, [capturing, onSave]);

  const display = capturing ? (captureBuffer || '按下新快捷键...') : (currentKeys || '无');

  return (
    <button
      ref={ref}
      type="button"
      onClick={handleClick}
      className={`inline-flex items-center gap-1 min-w-[60px] px-2.5 py-1 rounded-md text-[11.5px] font-mono border transition-colors ${
        capturing
          ? 'bg-[var(--surface-selected)] border-[var(--ink-primary)] text-[var(--ink-primary)] animate-pulse cursor-default'
          : error || conflict
            ? 'bg-[var(--signal-danger-soft)] border-[var(--signal-danger)]/50 text-[var(--signal-danger)] cursor-pointer'
            : 'bg-[var(--surface-recessed)] border-[var(--line-hairline)] text-[var(--ink-primary)] hover:border-[var(--line-strong)] cursor-pointer'
      }`}
    >
      {capturing ? (
        <span>{captureBuffer ? getShortcutDisplay(captureBuffer) : <span className="text-[var(--ink-tertiary)]">按下新快捷键...</span>}</span>
      ) : (
        <span>{currentKeys ? getShortcutDisplay(display) : <span className="text-[var(--ink-muted)] italic">未设置</span>}</span>
      )}
    </button>
  );
}
