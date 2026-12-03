import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../../lib/cn';
import { stripHtml } from '../../lib/html';
import { useUpdateTask } from '../../hooks/useTasks';

/**
 * 子任务描述：
 * - 展示态支持 1 行（列表紧凑）或 2 行（详情宽松）预览，长文本提供无打扰的只读「展开/收起」；
 * - 点击预览展开为纯文本 textarea 编辑（失焦自动保存、Ctrl/Cmd+Enter 立即保存、Esc 取消、Enter 换行）；
 * - editing 提升到父级，便于联动禁用拖拽 / 隐藏行尾 chips / 与标题编辑互斥。
 */
export function SubtaskDescription({ taskId, description, editing, onEditingChange, maxLines = 1 }: {
  taskId: string;
  description: string;
  editing: boolean;
  onEditingChange: (editing: boolean) => void;
  maxLines?: 1 | 2;
}) {
  const updateTask = useUpdateTask();
  const [val, setVal] = useState('');
  const [expanded, setExpanded] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  const descriptionRef = useRef(description);
  const cancellingRef = useRef(false);
  useEffect(() => { descriptionRef.current = description; }, [description]);

  // 进入编辑态：以纯文本为初值，聚焦、光标置尾、按内容自适应高度
  useEffect(() => {
    if (!editing) return;
    cancellingRef.current = false;
    setVal(stripHtml(descriptionRef.current));
    setTimeout(() => {
      const el = ref.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
      el.style.height = 'auto';
      el.style.height = `${el.scrollHeight}px`;
    }, 0);
  }, [editing]);

  const commit = () => {
    if (cancellingRef.current) {
      cancellingRef.current = false;
      return;
    }
    const next = val.trim();
    if (next !== stripHtml(descriptionRef.current)) {
      updateTask.mutate({ id: taskId, description: next }, { onError: () => toast.error('描述保存失败,请重试') });
    }
    onEditingChange(false);
  };

  if (!editing) {
    const text = stripHtml(description);
    if (!text) return null;
    const isLong = text.includes('\n') || text.length > (maxLines === 2 ? 72 : 36);
    return (
      <div className="flex items-start gap-1 min-w-0">
        <p
          className={cn(
            'flex-1 min-w-0 text-[11.5px] leading-[1.5] text-[var(--ink-secondary)]/85 cursor-text',
            expanded
              ? 'whitespace-pre-wrap break-words'
              : maxLines === 2
                ? 'line-clamp-2 break-words'
                : 'truncate',
          )}
          onClick={(e) => {
            e.stopPropagation();
            onEditingChange(true);
          }}
          title="点击编辑描述"
        >
          {text}
        </p>
        {isLong && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              setExpanded((prev) => !prev);
            }}
            className="shrink-0 mt-[1px] inline-flex items-center gap-0.5 px-1 py-px rounded text-[10.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            title={expanded ? '收起说明' : '展开全文阅读'}
            aria-label={expanded ? '收起描述' : '展开描述'}
          >
            {expanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
          </button>
        )}
      </div>
    );
  }

  return (
    <textarea
      ref={ref}
      value={val}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onChange={(e) => {
        setVal(e.target.value);
        e.target.style.height = 'auto';
        e.target.style.height = `${e.target.scrollHeight}px`;
      }}
      onBlur={commit}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.nativeEvent.isComposing || e.keyCode === 229) return;
        if (e.key === 'Escape') {
          cancellingRef.current = true;
          setVal(stripHtml(descriptionRef.current));
          onEditingChange(false);
        } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
          e.preventDefault();
          commit();
        }
      }}
      placeholder="添加执行说明..."
      rows={1}
      className="w-full max-h-40 overflow-y-auto text-[12px] leading-[1.5] px-2 py-1 rounded-md bg-[var(--surface-elevated)] border border-[var(--line-strong)] outline-none text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)] resize-none"
    />
  );
}
