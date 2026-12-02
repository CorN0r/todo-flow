import { X, CheckCheck, Trash2, FolderInput, CheckSquare, Check } from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { useUpdateTask, useDeleteTask } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useState, useRef } from 'react';
import { toast } from 'sonner';
import { motion, AnimatePresence } from 'motion/react';
import { Portal } from './Portal';

export function BulkActionBar() {
  const { selectionMode, selectedTaskIds, selectableIds, exitSelectionMode } = useUIStore();
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const { data: tags } = useTags();
  const [showTagPicker, setShowTagPicker] = useState(false);
  const [pendingTagIds, setPendingTagIds] = useState<string[]>([]);
  const [menuPos, setMenuPos] = useState<{ bottom: number; left: number } | null>(null);
  const tagBtnRef = useRef<HTMLButtonElement>(null);

  const count = selectedTaskIds.size;
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => selectedTaskIds.has(id));

  const handleCompleteAll = () => {
    selectedTaskIds.forEach((id) => updateTask.mutate({ id, is_completed: true }));
    toast.success(`已完成 ${count} 个任务`);
    exitSelectionMode();
  };

  const handleDeleteAll = () => {
    if (!confirm(`确定删除 ${count} 个任务？`)) return;
    selectedTaskIds.forEach((id) => deleteTask.mutate(id));
    toast.success(`已删除 ${count} 个任务`);
    exitSelectionMode();
  };

  const handleToggleTag = (tagId: string) => {
    setPendingTagIds((prev) => prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]);
  };

  const handleApplyTags = () => {
    selectedTaskIds.forEach((id) => updateTask.mutate({ id, tag_ids: [...pendingTagIds] }));
    toast.success(`已设置 ${count} 个任务的标签`);
    setShowTagPicker(false);
    setPendingTagIds([]);
    exitSelectionMode();
  };

  const handleClearTags = () => {
    selectedTaskIds.forEach((id) => updateTask.mutate({ id, tag_ids: [] }));
    toast.success(`已清除 ${count} 个任务的标签`);
    setShowTagPicker(false);
    setPendingTagIds([]);
    exitSelectionMode();
  };

  if (!selectionMode) return null;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ y: 24, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: 24, opacity: 0 }}
        transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
        className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 popover-surface border rounded-xl px-3.5 py-2 flex items-center gap-1.5"
      >
        <span className="text-[13px] font-medium tabular-nums text-[var(--ink-primary)] pr-1.5">已选 {count} 项</span>

        {selectableIds.length > 0 && (
          <button
            onClick={() => useUIStore.getState().selectAllTasks(selectableIds)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors pressable"
          >
            <CheckSquare size={13.5} className={allSelected ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]'} />
            {allSelected ? '取消' : '全选'}
          </button>
        )}

        <button
          onClick={handleCompleteAll}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors pressable"
        >
          <CheckCheck size={14} className="text-[var(--signal-success)]" />
          完成
        </button>

        <button
          ref={tagBtnRef}
          onClick={() => {
            const rect = tagBtnRef.current?.getBoundingClientRect();
            setMenuPos(rect ? { bottom: window.innerHeight - rect.top + 8, left: Math.max(4, Math.min(rect.left, window.innerWidth - 198)) } : null);
            setShowTagPicker(!showTagPicker);
          }}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors pressable"
        >
          <FolderInput size={14} className="text-[var(--ink-tertiary)]" />
          移动到标签
        </button>

        {showTagPicker && (
          <Portal>
            <div className="fixed inset-0 z-[260]" onClick={() => setShowTagPicker(false)} aria-hidden="true" />
            <div className="fixed z-[270] popover-surface border rounded-xl p-1 min-w-[192px]"
              style={menuPos ?? { top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}>
              {tags?.map((t) => {
                const active = pendingTagIds.includes(t.id);
                return (
                  <button
                    key={t.id}
                    onClick={() => handleToggleTag(t.id)}
                    className="w-full text-left px-2.5 py-1.5 text-[13px] text-[var(--ink-primary)] rounded-lg hover:bg-[var(--surface-hover)] transition-colors flex items-center gap-2"
                  >
                    <span className="w-[7px] h-[7px] rounded-full flex-shrink-0 opacity-85" style={{ backgroundColor: t.color }} />
                    <span className="flex-1 truncate">{t.name}</span>
                    {active && <Check size={13} className="text-[var(--ink-primary)]" />}
                  </button>
                );
              })}
              <div className="border-t border-[var(--line-hairline)] mt-1 pt-1 flex gap-1">
                <button
                  onClick={handleClearTags}
                  className="px-2.5 py-1 text-[12.5px] rounded-lg text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors"
                >
                  清除
                </button>
                <button
                  onClick={handleApplyTags}
                  className="flex-1 px-2.5 py-1 text-[12.5px] font-medium rounded-lg bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] transition-colors"
                >
                  应用
                </button>
              </div>
            </div>
          </Portal>
        )}

        <button
          onClick={handleDeleteAll}
          className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors pressable"
        >
          <Trash2 size={14} />
          删除
        </button>

        <div className="w-px h-4 bg-[var(--line-hairline)] mx-1" />

        <button
          onClick={exitSelectionMode}
          className="p-1.5 rounded-lg text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors"
          aria-label="关闭多选"
        >
          <X size={14} />
        </button>
      </motion.div>
    </AnimatePresence>
  );
}
