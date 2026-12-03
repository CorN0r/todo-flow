import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlignLeft,
  ArrowUpRight,
  Bell,
  Calendar,
  Check,
  Copy,
  FileText,
  PauseCircle,
  Play,
  RotateCcw,
  Timer,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { cn } from '../../lib/cn';
import { isOverdue } from '../../lib/date';
import { useUpdateTask } from '../../hooks/useTasks';
import { usePomodoroStore } from '../../stores/pomodoroStore';
import { useUIStore } from '../../stores/uiStore';
import { Portal } from '../shared/Portal';
import { DatePicker } from '../shared/DatePicker';
import { ReminderList } from '../shared/ReminderList';
import type { Task } from '../../types/task';

/** 子任务前置状态按钮：统一处理 完成 / 逾期 / 挂起 / 放弃 四态可视化。 */
export function SubtaskStatusButton({
  child,
  onToggle,
}: {
  child: Task;
  onToggle: () => void;
}) {
  const updateTask = useUpdateTask();
  const subOverdue = !child.is_completed && !child.is_suspended && !child.is_abandoned && isOverdue(child.due_date);

  if (child.is_suspended) {
    return (
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          updateTask.mutate({ id: child.id, is_suspended: false });
        }}
        title="已挂起，点击恢复"
        aria-label={`恢复子任务 "${child.title}"`}
        className="w-[15px] h-[15px] mt-[2px] flex items-center justify-center flex-shrink-0 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors cursor-pointer"
      >
        <PauseCircle size={15} strokeWidth={1.7} />
      </button>
    );
  }

  if (child.is_abandoned) {
    return (
      <button
        type="button"
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          updateTask.mutate({ id: child.id, is_abandoned: false });
        }}
        title="已放弃，点击重新激活"
        aria-label={`重新激活子任务 "${child.title}"`}
        className="w-[15px] h-[15px] mt-[2px] flex items-center justify-center flex-shrink-0 text-[var(--signal-danger)] opacity-80 hover:opacity-100 transition-opacity cursor-pointer"
      >
        <XCircle size={15} strokeWidth={1.7} />
      </button>
    );
  }

  return (
    <button
      type="button"
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      aria-label={child.is_completed ? `标记子任务未完成 "${child.title}"` : `标记子任务完成 "${child.title}"`}
      className={cn(
        'w-[15px] h-[15px] mt-[2px] rounded-full border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors duration-150 pressable cursor-pointer',
        child.is_completed
          ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
          : subOverdue
            ? 'border-[var(--signal-danger)] bg-[var(--signal-danger-soft)]'
            : 'border-[var(--line-strong)]/80 hover:border-[var(--ink-primary)]',
      )}
    >
      {child.is_completed && (
        <svg width="9" height="9" viewBox="0 0 12 12" fill="none">
          <path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}

/** 列表展开区与任务详情共用的子任务右键菜单 + 日期/提醒弹层。 */
export function SubtaskActionMenu({
  child,
  menu,
  onCloseMenu,
  onToggle,
  onEditDescription,
  onDelete,
  onPromoted,
}: {
  child: Task;
  menu: { x: number; y: number } | null;
  onCloseMenu: () => void;
  onToggle: () => void;
  onEditDescription: () => void;
  onDelete: () => void;
  onPromoted?: () => void;
}) {
  const updateTask = useUpdateTask();
  const menuRef = useRef<HTMLDivElement>(null);
  const [adjusted, setAdjusted] = useState<{ source: { x: number; y: number }; coords: { x: number; y: number } } | null>(null);
  const [datePopOpen, setDatePopOpen] = useState(false);
  const [reminderPopOpen, setReminderPopOpen] = useState(false);

  const pos = menu ? (adjusted?.source === menu ? adjusted.coords : menu) : null;

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) onCloseMenu();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseMenu();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu, onCloseMenu]);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const padding = 8;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    let { x, y } = menu;
    if (x + rect.width + padding > viewportW) x = viewportW - rect.width - padding;
    if (x < padding) x = padding;
    if (y + rect.height + padding > viewportH) y = viewportH - rect.height - padding;
    if (y < padding) y = padding;
    if (x !== menu.x || y !== menu.y) {
      setAdjusted({ source: menu, coords: { x, y } });
    }
  }, [menu]);

  const menuItemCls =
    'w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150 cursor-pointer';

  const handlePromote = () => {
    onCloseMenu();
    updateTask.mutate(
      { id: child.id, parent_task_id: null },
      {
        onSuccess: () => {
          toast.success('已转为独立任务');
          onPromoted?.();
        },
      },
    );
  };

  return (
    <>
      {menu && pos && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={onCloseMenu} />
          <div
            ref={menuRef}
            style={{ left: pos.x, top: pos.y }}
            className="fixed z-[220] popover-surface border rounded-xl p-1 min-w-[176px]"
          >
            <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1 truncate max-w-[200px]">
              {child.title}
            </div>
            <button
              type="button"
              onClick={() => {
                onToggle();
                onCloseMenu();
              }}
              className={menuItemCls}
            >
              {child.is_completed ? (
                <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 标记未完成</>
              ) : (
                <><Check size={14} className="text-[var(--ink-primary)]" /> 标记完成</>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                usePomodoroStore.getState().startTimer(child.id, child.title);
                toast.success('番茄钟已开始');
                onCloseMenu();
              }}
              className={menuItemCls}
            >
              <Timer size={14} className="text-[var(--ink-tertiary)]" /> 开始番茄钟
            </button>
            <button
              type="button"
              onClick={() => {
                useUIStore.getState().setSelectedTaskId(child.id);
                onCloseMenu();
              }}
              className={menuItemCls}
            >
              <FileText size={14} className="text-[var(--ink-tertiary)]" /> 查看详情 / 记进展
            </button>
            <button
              type="button"
              onClick={() => {
                updateTask.mutate({ id: child.id, is_suspended: !child.is_suspended, is_abandoned: false });
                onCloseMenu();
              }}
              className={menuItemCls}
            >
              {child.is_suspended ? (
                <><Play size={14} className="text-[var(--ink-tertiary)]" /> 恢复</>
              ) : (
                <><PauseCircle size={14} className="text-[var(--ink-tertiary)]" /> 挂起</>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                updateTask.mutate({ id: child.id, is_abandoned: !child.is_abandoned, is_suspended: false });
                onCloseMenu();
              }}
              className={menuItemCls}
            >
              {child.is_abandoned ? (
                <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 重新激活</>
              ) : (
                <><XCircle size={14} className="text-[var(--signal-danger)]" /> 放弃</>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(child.title);
                toast.success('已复制标题');
                onCloseMenu();
              }}
              className={menuItemCls}
            >
              <Copy size={14} className="text-[var(--ink-tertiary)]" /> 复制标题
            </button>
            <button
              type="button"
              onClick={() => {
                onCloseMenu();
                onEditDescription();
              }}
              className={menuItemCls}
            >
              <AlignLeft size={14} className="text-[var(--ink-tertiary)]" /> 编辑描述
            </button>
            <button
              type="button"
              onClick={() => {
                onCloseMenu();
                setDatePopOpen(true);
              }}
              className={menuItemCls}
            >
              <Calendar size={14} className="text-[var(--ink-tertiary)]" /> 设置截止日期
            </button>
            <button
              type="button"
              onClick={() => {
                onCloseMenu();
                if (child.due_date) setReminderPopOpen(true);
                else toast.info('请先设置截止日期');
              }}
              className={menuItemCls}
            >
              <Bell size={14} className="text-[var(--ink-tertiary)]" /> 管理提醒
            </button>
            <button
              type="button"
              onClick={handlePromote}
              className={menuItemCls}
            >
              <ArrowUpRight size={14} className="text-[var(--ink-tertiary)]" /> 转为独立任务
            </button>
            <div className="border-t border-[var(--line-hairline)] mt-1 pt-1">
              <button
                type="button"
                onClick={() => {
                  onDelete();
                  onCloseMenu();
                }}
                className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors duration-150 cursor-pointer"
              >
                <Trash2 size={14} /> 删除
              </button>
            </div>
          </div>
        </Portal>
      )}
      {datePopOpen && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setDatePopOpen(false)} aria-hidden="true" />
          <div
            className="fixed z-[270] popover-surface border rounded-xl p-2"
            style={{ top: '20%', left: '50%', transform: 'translateX(-50%)' }}
          >
            <DatePicker
              startOpen
              showTime
              value={child.due_date || ''}
              onChange={(v) => {
                updateTask.mutate({ id: child.id, due_date: v });
                setDatePopOpen(false);
              }}
            />
          </div>
        </Portal>
      )}
      {reminderPopOpen && child.due_date && (
        <Portal>
          <div className="fixed inset-0 z-[260]" onClick={() => setReminderPopOpen(false)} aria-hidden="true" />
          <div
            className="fixed z-[270] popover-surface border rounded-xl shadow-[var(--popover-shadow)] overflow-hidden"
            style={{ top: '20%', left: '50%', transform: 'translateX(-50%)' }}
          >
            <ReminderList taskId={child.id} dueDate={child.due_date} />
          </div>
        </Portal>
      )}
    </>
  );
}
