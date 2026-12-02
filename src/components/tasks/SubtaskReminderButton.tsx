import { useState, useRef } from 'react';
import { Bell } from 'lucide-react';
import { cn } from '../../lib/cn';
import { useTaskReminders } from '../../hooks/useTasks';
import { ReminderList } from '../shared/ReminderList';
import { Portal } from '../shared/Portal';
import type { Task } from '../../types/task';

/** 子任务提醒按钮:铃铛图标 + popover 内嵌 ReminderList。仅当子任务有截止日期时渲染。 */
export function SubtaskReminderButton({ child }: { child: Task }) {
  const { data: reminders } = useTaskReminders(child.id);
  const [open, setOpen] = useState(false);
  const [menuPos, setMenuPos] = useState<{ top?: number; bottom?: number; left: number } | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const hasReminder = (reminders?.length ?? 0) > 0;

  if (!child.due_date) return null;

  return (
    <>
      <button
        ref={btnRef}
        onClick={(e) => {
          e.stopPropagation();
          const rect = btnRef.current?.getBoundingClientRect();
          if (rect) {
            const popW = 276;
            const popH = 380;
            const spaceBelow = window.innerHeight - rect.bottom;
            const left = Math.max(8, Math.min(rect.right - popW, window.innerWidth - popW - 8));
            if (spaceBelow >= popH + 8) {
              setMenuPos({ top: rect.bottom + 6, left });
            } else if (rect.top >= popH + 8) {
              setMenuPos({ bottom: window.innerHeight - rect.top + 6, left });
            } else {
              setMenuPos({ top: Math.max(8, window.innerHeight - popH - 8), left });
            }
          } else {
            setMenuPos(null);
          }
          setOpen(!open);
        }}
        className={cn(
          'shrink-0 p-1 rounded transition-colors',
          hasReminder
            ? 'text-[var(--accent-ink)] hover:bg-[var(--surface-hover)]'
            : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
        )}
        title="管理提醒"
      >
        <Bell size={12} />
      </button>
      {open && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            className="fixed z-[270] popover-surface border rounded-xl shadow-[var(--popover-shadow)] overflow-hidden"
            style={menuPos ?? {}}
          >
            <ReminderList taskId={child.id} dueDate={child.due_date} />
          </div>
        </Portal>
      )}
    </>
  );
}
