import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Calendar,
  Check,
  Copy,
  Flag,
  ListChecks,
  PauseCircle,
  Pin,
  Play,
  RotateCcw,
  Sparkles,
  Sun,
  SunDim,
  Timer,
  Trash2,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCreateTask, useDeleteTask, useUpdateTask } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useUIStore } from '../../stores/uiStore';
import { usePomodoroStore } from '../../stores/pomodoroStore';
import { HideMyDayBadgeContext } from './taskCardContext';
import { Portal } from '../shared/Portal';
import { priorityColors, priorityLabels } from '../../lib/priority';
import { adjustContextMenuPosition, formatDate, isOverdue, todayISO, withPreservedTime } from '../../lib/date';
import { buildSubtaskRestoreInput, getSubtaskProgress, getSubtaskStatusRestorePatch } from '../../lib/subtask';
import { cn } from '../../lib/cn';
import type { Task } from '../../types/task';
import type { Tag } from '../../types/tag';

export interface BoardQuickMoveTarget {
  id: string;
  label: string;
  dotColor: string;
  count: number;
}

export interface BoardTaskCardProps {
  task: Task;
  testId?: string;
  hidePriority?: boolean;
  hideTagId?: string;
  compactTodayDate?: boolean;
  maxTags?: number;
  highlightOverdueBorder?: boolean;
  disableContextMenu?: boolean;
  fillHeight?: boolean;
  quickMoveTargets?: BoardQuickMoveTarget[];
  onQuickMove?: (targetId: string) => void;
}

const PRIORITY_SHORT: Record<number, string> = {
  4: 'P4',
  3: 'P3',
  2: 'P2',
  1: 'P1',
};

const MENU_ITEM_CLS =
  'w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150';

export function BoardTaskCard({
  task,
  testId = 'board-card',
  hidePriority = false,
  hideTagId,
  compactTodayDate = false,
  maxTags = 2,
  highlightOverdueBorder = false,
  disableContextMenu = false,
  fillHeight = false,
  quickMoveTargets,
  onQuickMove,
}: BoardTaskCardProps) {
  const updateTask = useUpdateTask();
  const deleteTask = useDeleteTask();
  const createTask = useCreateTask();
  const { data: tags } = useTags();
  const selectedTaskId = useUIStore((s) => s.selectedTaskId);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const theme = useUIStore((s) => s.theme);
  const hideMyDayBadge = useContext(HideMyDayBadgeContext);

  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [quickMoveMenu, setQuickMoveMenu] = useState<{ x: number; y: number } | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const quickMoveMenuRef = useRef<HTMLDivElement>(null);
  const hasQuickMove = !!onQuickMove && !!quickMoveTargets && quickMoveTargets.length > 0;

  const isGlass = theme === 'glass';
  const isSuspended = !!task.is_suspended;
  const isAbandoned = !!task.is_abandoned;
  const isSelected = selectedTaskId === task.id;
  const today = todayISO();
  const overdue = !task.is_completed && !isSuspended && !isAbandoned && isOverdue(task.due_date);

  const tagMap = useMemo(() => {
    if (!tags) return new Map<string, Tag>();
    return new Map(tags.map((t) => [t.id, t]));
  }, [tags]);

  const allTaskTags = (task.tag_ids || [])
    .map((id) => tagMap.get(id))
    .filter((t): t is Tag => !!t);
  const visibleTags = hideTagId ? allTaskTags.filter((t) => t.id !== hideTagId) : allTaskTags;
  const shownTags = visibleTags.slice(0, maxTags);
  const extraTagCount = Math.max(0, visibleTags.length - shownTags.length);

  const children = task.children || [];
  const subtaskProgress = getSubtaskProgress(children, task.children_count);
  const subtaskTotal = subtaskProgress.rawTotal;

  const dueDisplay = useMemo(() => {
    if (!task.due_date) return '';
    if (compactTodayDate && task.due_date.slice(0, 10) === today) {
      return task.due_date.length > 10 ? task.due_date.slice(11, 16) : '';
    }
    return formatDate(task.due_date);
  }, [task.due_date, compactTodayDate, today]);

  const showPriority = task.priority > 0 && !hidePriority;
  const showMyDay = !hideMyDayBadge && task.my_day_date === today;
  const showAi = task.source === 'agent';
  const hasLeftMeta = shownTags.length > 0 || extraTagCount > 0 || !!dueDisplay;
  const hasRightMeta = showPriority || subtaskTotal > 0 || showMyDay || showAi;
  const hasMeta = hasLeftMeta || hasRightMeta;

  useEffect(() => {
    if (!contextMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setContextMenu(null);
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [contextMenu]);

  useLayoutEffect(() => {
    if (!contextMenu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pos = adjustContextMenuPosition(contextMenu.x, contextMenu.y, rect.width, rect.height, 8);
    if (pos.x !== contextMenu.x || pos.y !== contextMenu.y) {
      setContextMenu(pos);
    }
  }, [contextMenu]);

  useEffect(() => {
    if (!quickMoveMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (quickMoveMenuRef.current && !quickMoveMenuRef.current.contains(e.target as Node)) {
        setQuickMoveMenu(null);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setQuickMoveMenu(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [quickMoveMenu]);

  useLayoutEffect(() => {
    if (!quickMoveMenu || !quickMoveMenuRef.current) return;
    const rect = quickMoveMenuRef.current.getBoundingClientRect();
    const pos = adjustContextMenuPosition(quickMoveMenu.x, quickMoveMenu.y, rect.width, rect.height, 8);
    if (pos.x !== quickMoveMenu.x || pos.y !== quickMoveMenu.y) {
      setQuickMoveMenu(pos);
    }
  }, [quickMoveMenu]);

  const handleContextMenu = (e: React.MouseEvent) => {
    if (disableContextMenu) return;
    e.preventDefault();
    e.stopPropagation();
    setContextMenu(adjustContextMenuPosition(e.clientX, e.clientY, 184, 300, 8));
  };

  const doDelete = () => {
    const deletedChildren = children;
    setContextMenu(null);
    if (selectedTaskId === task.id) setSelectedTaskId(null);
    deleteTask.mutate(task.id);
    toast.success(() => (
      <span>
        任务已删除 &middot;{' '}
        <button
          onClick={async () => {
            const parent = await createTask.mutateAsync({
              title: task.title,
              description: task.description,
              priority: task.priority,
              due_date: task.due_date || undefined,
              tag_ids: task.tag_ids,
              parent_task_id: task.parent_task_id || undefined,
            });
            for (const child of deletedChildren) {
              const rebuilt = await createTask.mutateAsync(buildSubtaskRestoreInput(child, parent.id));
              const patch = rebuilt?.id ? getSubtaskStatusRestorePatch(child, rebuilt.id) : null;
              if (patch) updateTask.mutate(patch);
            }
            toast.dismiss();
          }}
          className="font-semibold underline underline-offset-2 px-1 text-xs"
        >
          撤销
        </button>
      </span>
    ), { duration: 8000 });
  };

  const handleDeleteClick = () => {
    setContextMenu(null);
    if (subtaskTotal > 0) {
      setShowDeleteConfirm(true);
      return;
    }
    doDelete();
  };

  const handleToggleMyDay = () => {
    const isMyDay = task.my_day_date === today;
    if (isMyDay) {
      updateTask.mutate({ id: task.id, my_day_date: '' });
      toast.success('已移出我的一天');
    } else {
      updateTask.mutate({
        id: task.id,
        my_day_date: today,
        due_date: task.due_date ? undefined : today,
      });
      toast.success('已加入我的一天');
    }
    setContextMenu(null);
  };

  return (
    <>
      <div
        data-testid={testId}
        onContextMenu={handleContextMenu}
        onClick={() => setSelectedTaskId(task.id)}
        className={cn(
          'relative overflow-hidden rounded-lg px-2.5 py-2.5 cursor-grab active:cursor-grabbing select-none transition-[border-color,background-color] duration-150 group',
          fillHeight && 'h-full flex flex-col',
          isGlass
            ? 'glass-card'
            : 'bg-[var(--surface-elevated)] border border-[var(--line-hairline)] hover:border-[var(--line-strong)] shadow-[var(--card-shadow)]',
          isSelected && 'border-[var(--line-strong)]',
          highlightOverdueBorder && overdue && 'task-card-overdue',
          (task.is_completed || isAbandoned) && 'opacity-55',
        )}
      >
        <div className={cn('flex gap-2.5', fillHeight ? 'items-stretch flex-1' : 'items-start')}>
          {isSuspended ? (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_suspended: false }); }}
              className="self-start shrink-0 mt-0.5 text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors"
              title="恢复"
            >
              <PauseCircle size={16} strokeWidth={1.6} />
            </button>
          ) : isAbandoned ? (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_abandoned: false }); }}
              className="self-start shrink-0 mt-0.5 text-[var(--signal-danger)] opacity-80 hover:opacity-100 transition-opacity"
              title="重新激活"
            >
              <XCircle size={16} strokeWidth={1.6} />
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); updateTask.mutate({ id: task.id, is_completed: !task.is_completed }); }}
              aria-label={task.is_completed ? '标记未完成' : '标记完成'}
              className={cn(
                'self-start w-[16px] h-[16px] rounded-full border-[1.5px] shrink-0 mt-[2px] flex items-center justify-center transition-colors duration-150 pressable',
                task.is_completed
                  ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
                  : overdue
                    ? 'border-[var(--signal-danger)] bg-[var(--overdue-check-bg)]'
                    : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
              )}
            >
              {task.is_completed && (
                <svg viewBox="0 0 12 12" fill="none" className="w-2.5 h-2.5">
                  <path d="M2.5 6L5 8.5L9.5 3.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              )}
            </button>
          )}

          <div className={cn('flex-1 min-w-0', fillHeight && 'flex flex-col')}>
            <div className="flex items-start min-w-0">
              <span
                className={cn(
                  'text-[13.5px] leading-snug font-medium flex-1 min-w-0',
                  task.is_pinned && 'pr-5',
                  (task.is_completed || isAbandoned)
                    ? 'line-through text-[var(--ink-tertiary)] font-normal'
                    : isSuspended
                      ? 'italic text-[var(--ink-tertiary)]'
                      : 'text-[var(--ink-primary)]',
                )}
                style={{
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                }}
              >
                {task.title}
              </span>
            </div>

            {hasMeta && (
              <div className={cn('flex items-center justify-between gap-x-2.5 gap-y-1 flex-wrap text-[11px] leading-none', fillHeight ? 'mt-auto pt-2' : 'mt-2')}>
                {hasLeftMeta ? (
                  <div className="flex items-center gap-x-2.5 gap-y-1 flex-wrap min-w-0">
                    {shownTags.map((t) => (
                      <span key={t.id} className="inline-flex items-center gap-1.5 text-[var(--ink-secondary)] shrink-0">
                        <span className="w-[5.5px] h-[5.5px] rounded-full opacity-90 shrink-0" style={{ backgroundColor: t.color }} />
                        <span>{t.name}</span>
                      </span>
                    ))}
                    {extraTagCount > 0 && (
                      <span className="text-[var(--ink-tertiary)] tabular-nums shrink-0" title={visibleTags.slice(maxTags).map((t) => t.name).join('、')}>
                        +{extraTagCount}
                      </span>
                    )}
                    {dueDisplay && (
                      <span
                        className={cn(
                          'tabular-nums inline-flex items-center gap-1 shrink-0',
                          overdue ? 'text-[var(--signal-danger)] font-medium' : 'text-[var(--ink-tertiary)]',
                        )}
                      >
                        <Calendar size={11} strokeWidth={1.75} />
                        <span>{dueDisplay}</span>
                      </span>
                    )}
                  </div>
                ) : (
                  <span aria-hidden="true" />
                )}

                {hasRightMeta && (
                  <div className="ml-auto flex items-center gap-x-2 shrink-0">
                    {showPriority && (
                      <span
                        className={cn('font-medium tabular-nums inline-flex items-center gap-0.5 shrink-0', priorityColors[task.priority])}
                        title={priorityLabels[task.priority]}
                      >
                        <Flag size={11} strokeWidth={1.75} />
                        <span>{PRIORITY_SHORT[task.priority]}</span>
                      </span>
                    )}
                    {subtaskTotal > 0 && (
                      <span
                        data-testid="board-card-subtasks"
                        className={cn(
                          'tabular-nums inline-flex items-center gap-0.5 shrink-0',
                          subtaskProgress.allDone
                            ? 'text-[var(--signal-success)] font-medium'
                            : 'text-[var(--ink-tertiary)]',
                        )}
                        title={
                          subtaskProgress.overdueCount > 0
                            ? `子任务进度（含 ${subtaskProgress.overdueCount} 个逾期）`
                            : '子任务进度'
                        }
                      >
                        <ListChecks size={11} strokeWidth={1.75} />
                        <span>{subtaskProgress.label}</span>
                        {subtaskProgress.overdueCount > 0 && !task.is_completed && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--signal-danger)] shrink-0" />
                        )}
                      </span>
                    )}
                    {showMyDay && (
                      <Sun size={11.5} strokeWidth={1.75} className="text-[var(--signal-warning)] opacity-90 shrink-0" aria-label="我的一天" />
                    )}
                    {showAi && (
                      <span
                        title="由 Agent 创建"
                        aria-label="由 Agent 创建"
                        className="inline-flex items-center text-[var(--accent-ink)] opacity-85 shrink-0"
                      >
                        <Sparkles size={11} strokeWidth={1.85} />
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {task.is_pinned && (
          <span
            title="已置顶"
            aria-label="已置顶"
            className={cn(
              'pointer-events-none absolute top-2.5 right-2.5 w-5 h-5 flex items-center justify-center text-[var(--ink-tertiary)] opacity-75 transition-opacity duration-150',
              hasQuickMove && 'group-hover:opacity-0 group-focus-within:opacity-0',
            )}
          >
            <Pin size={11.5} strokeWidth={1.85} />
          </span>
        )}
        {hasQuickMove && (
          <button
            type="button"
            aria-label="快捷移至其他分组"
            title="移至其他分组"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              setQuickMoveMenu(adjustContextMenuPosition(rect.right - 184, rect.bottom + 6, 184, 240, 8));
            }}
            className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute top-2 right-2 w-6 h-6 rounded-md flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] bg-[var(--surface-overlay-solid)] hover:bg-[var(--surface-hover)] border border-[var(--line-hairline)] shadow-[var(--card-shadow)] transition-all duration-150 !cursor-pointer"
          >
            <ArrowUpRight size={13} strokeWidth={1.85} />
          </button>
        )}
      </div>

      {quickMoveMenu && hasQuickMove && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setQuickMoveMenu(null)} />
          <div
            ref={quickMoveMenuRef}
            role="menu"
            aria-label="移至分组"
            style={{ left: quickMoveMenu.x, top: quickMoveMenu.y }}
            className="fixed z-[200] popover-surface border rounded-xl p-1 w-[184px] max-h-[300px] overflow-y-auto scroll-popover"
          >
            <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1">
              移至分组
            </div>
            {quickMoveTargets.map((target) => (
              <button
                key={target.id}
                type="button"
                role="menuitem"
                onClick={(e) => {
                  e.stopPropagation();
                  setQuickMoveMenu(null);
                  onQuickMove(target.id);
                }}
                className={MENU_ITEM_CLS}
              >
                <span
                  className="w-[7px] h-[7px] rounded-full shrink-0"
                  style={{ backgroundColor: target.dotColor }}
                />
                <span className="flex-1 truncate">{target.label}</span>
                <span className="text-[11px] tabular-nums text-[var(--ink-tertiary)]">{target.count}</span>
              </button>
            ))}
          </div>
        </Portal>
      )}

      {contextMenu && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setContextMenu(null)} />
          <div
            ref={menuRef}
            role="menu"
            style={{ left: contextMenu.x, top: contextMenu.y }}
            className="fixed z-[200] popover-surface border rounded-xl p-1 w-[184px]"
          >
            <div className="px-2.5 py-1.5 text-[11.5px] text-[var(--ink-tertiary)] border-b border-[var(--line-hairline)] mb-1 truncate" title={task.title}>
              {task.title}
            </div>
            <button
              type="button"
              onClick={() => {
                updateTask.mutate({ id: task.id, is_completed: !task.is_completed });
                setContextMenu(null);
              }}
              className={MENU_ITEM_CLS}
            >
              {task.is_completed
                ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 标记未完成</>
                : <><Check size={14} className="text-[var(--ink-primary)]" /> 标记完成</>}
            </button>
            {hasQuickMove && (
              <button
                type="button"
                onClick={() => {
                  const pos = contextMenu;
                  setContextMenu(null);
                  if (pos) setQuickMoveMenu(pos);
                }}
                className={MENU_ITEM_CLS}
              >
                <ArrowUpRight size={14} className="text-[var(--ink-tertiary)]" /> 移至其他分组…
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                usePomodoroStore.getState().startTimer(task.id, task.title);
                setContextMenu(null);
                toast.success('番茄钟已开始');
              }}
              className={MENU_ITEM_CLS}
            >
              <Timer size={14} className="text-[var(--ink-tertiary)]" /> 开始番茄钟
            </button>
            <button type="button" onClick={handleToggleMyDay} className={MENU_ITEM_CLS}>
              {task.my_day_date === today
                ? <><SunDim size={14} className="text-[var(--ink-tertiary)]" /> 移出我的一天</>
                : <><Sun size={14} className="text-[var(--signal-warning)]" /> 加入我的一天</>}
            </button>
            <button
              type="button"
              onClick={() => {
                updateTask.mutate({ id: task.id, is_pinned: !task.is_pinned });
                setContextMenu(null);
              }}
              className={MENU_ITEM_CLS}
            >
              <Pin size={14} className={task.is_pinned ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]'} />
              {task.is_pinned ? '取消置顶' : '置顶'}
            </button>
            {task.due_date?.slice(0, 10) !== today && (
              <button
                type="button"
                onClick={() => {
                  updateTask.mutate({ id: task.id, due_date: withPreservedTime(today, task.due_date) });
                  setContextMenu(null);
                }}
                className={MENU_ITEM_CLS}
              >
                <Calendar size={14} className="text-[var(--ink-tertiary)]" /> 设为今天截止
              </button>
            )}
            {task.due_date && (
              <button
                type="button"
                onClick={() => {
                  updateTask.mutate({ id: task.id, due_date: '' });
                  setContextMenu(null);
                }}
                className={MENU_ITEM_CLS}
              >
                <Calendar size={14} className="text-[var(--ink-tertiary)]" /> 清空截止日期
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                updateTask.mutate({ id: task.id, is_suspended: !isSuspended, is_abandoned: false });
                setContextMenu(null);
              }}
              className={MENU_ITEM_CLS}
            >
              {isSuspended
                ? <><Play size={14} className="text-[var(--ink-tertiary)]" /> 恢复</>
                : <><PauseCircle size={14} className="text-[var(--ink-tertiary)]" /> 挂起</>}
            </button>
            <button
              type="button"
              onClick={() => {
                updateTask.mutate({ id: task.id, is_abandoned: !isAbandoned, is_suspended: false });
                setContextMenu(null);
              }}
              className={MENU_ITEM_CLS}
            >
              {isAbandoned
                ? <><RotateCcw size={14} className="text-[var(--ink-tertiary)]" /> 重新激活</>
                : <><XCircle size={14} className="text-[var(--signal-danger)]" /> 放弃</>}
            </button>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(task.title);
                toast.success('已复制标题');
                setContextMenu(null);
              }}
              className={MENU_ITEM_CLS}
            >
              <Copy size={14} className="text-[var(--ink-tertiary)]" /> 复制标题
            </button>
            <div className="border-t border-[var(--line-hairline)] mt-1 pt-1">
              <button
                type="button"
                onClick={handleDeleteClick}
                className="w-full text-left flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-[13px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors duration-150"
              >
                <Trash2 size={14} /> 删除
              </button>
            </div>
          </div>
        </Portal>
      )}

      {showDeleteConfirm && (
        <Portal>
          <div className="fixed inset-0 z-[300] bg-[var(--scrim)] flex items-center justify-center" onClick={() => setShowDeleteConfirm(false)}>
            <div className="popover-surface border rounded-xl p-6 mx-4 max-w-sm w-full" onClick={(e) => e.stopPropagation()}>
              <p className="text-[14.5px] text-[var(--ink-primary)] mb-1.5 font-semibold">确认删除</p>
              <p className="text-[13px] text-[var(--ink-secondary)] leading-relaxed mb-5">
                此任务包含 {subtaskTotal} 个子任务，删除后将一并移除，不可恢复。
              </p>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] transition-colors"
                >
                  取消
                </button>
                <button
                  type="button"
                  onClick={() => { setShowDeleteConfirm(false); doDelete(); }}
                  className="px-3.5 py-1.5 rounded-lg text-[13px] bg-[var(--action-danger)] text-[var(--action-danger-ink)] hover:opacity-90 transition-opacity font-medium"
                >
                  删除
                </button>
              </div>
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
