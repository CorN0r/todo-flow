import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Columns3,
  FolderKanban,
  Layout,
  LayoutGrid,
  LayoutList,
  Loader2,
  Plus,
  SlidersHorizontal,
  Sparkles,
  SplitSquareHorizontal,
  type LucideIcon,
} from 'lucide-react';
import { Portal } from './Portal';
import { useUIStore, type TaskViewMode } from '../../stores/uiStore';
import { useIntakeStore } from '../../stores/intakeStore';
import type { TaskStatusCounts, TaskStatusFilter } from '../../lib/taskStatusFilter';
import { TaskStatusFilterControl } from './TaskStatusFilterControl';
import { cn } from '../../lib/cn';

export type SortMode =
  | 'manual'
  | 'date-asc'
  | 'date-desc'
  | 'priority'
  | 'alpha-asc'
  | 'alpha-desc'
  | 'created-desc'
  | 'created-asc'
  | 'status';

const sortModeLabels: Record<SortMode, string> = {
  manual: '手动排序',
  status: '按状态排序',
  'date-asc': '截止日期 (近→远)',
  'date-desc': '截止日期 (远→近)',
  priority: '优先级 (高→低)',
  'alpha-asc': '字母 (A→Z)',
  'alpha-desc': '字母 (Z→A)',
  'created-desc': '创建时间 (新→旧)',
  'created-asc': '创建时间 (旧→新)',
};

interface SortPillGroup {
  key: string;
  label: string;
  modes: SortMode[];
  dirShort?: Partial<Record<SortMode, string>>;
  dirHint?: Partial<Record<SortMode, string>>;
}

const sortGroups: SortPillGroup[] = [
  { key: 'manual', label: '手动', modes: ['manual'] },
  { key: 'priority', label: '优先级', modes: ['priority'], dirHint: { priority: '高→低' } },
  {
    key: 'date',
    label: '截止日期',
    modes: ['date-asc', 'date-desc'],
    dirShort: { 'date-asc': '↑', 'date-desc': '↓' },
    dirHint: { 'date-asc': '近→远', 'date-desc': '远→近' },
  },
  { key: 'status', label: '状态', modes: ['status'] },
  {
    key: 'created',
    label: '创建时间',
    modes: ['created-desc', 'created-asc'],
    dirShort: { 'created-desc': '↓', 'created-asc': '↑' },
    dirHint: { 'created-desc': '新→旧', 'created-asc': '旧→新' },
  },
  {
    key: 'alpha',
    label: '字母',
    modes: ['alpha-asc', 'alpha-desc'],
    dirShort: { 'alpha-asc': 'A→Z', 'alpha-desc': 'Z→A' },
    dirHint: { 'alpha-asc': 'A→Z', 'alpha-desc': 'Z→A' },
  },
];

const viewOptions: { value: TaskViewMode; label: string; icon: LucideIcon }[] = [
  { value: 'list', label: '列表', icon: LayoutList },
  { value: 'wall', label: '便签墙', icon: Columns3 },
  { value: 'unified', label: '一体式', icon: SplitSquareHorizontal },
  { value: 'kanban', label: '看板', icon: Layout },
  { value: 'matrix', label: '四象限', icon: LayoutGrid },
];

const DISPLAY_POPOVER_WIDTH = 264;

interface PageTitleProps {
  title: string;
  taskCount: number;
  statusCounts?: TaskStatusCounts;
  statusFilter?: TaskStatusFilter;
  onStatusFilterChange?: (mode: TaskStatusFilter) => void;
  sortMode?: SortMode;
  onSortChange?: (mode: SortMode) => void;
  onNewTask?: () => void;
  organizeMode?: boolean;
  onToggleOrganize?: () => void;
  taskViewMode?: TaskViewMode;
  onViewChange?: (mode: TaskViewMode) => void;
}

export function PageTitle({
  title,
  taskCount,
  statusCounts,
  statusFilter,
  onStatusFilterChange,
  sortMode = 'manual',
  onSortChange,
  onNewTask,
  organizeMode,
  onToggleOrganize,
  taskViewMode,
  onViewChange,
}: PageTitleProps) {
  const globalSubtasksExpanded = useUIStore((s) => s.globalSubtasksExpanded);
  const toggleGlobalSubtasksExpanded = useUIStore((s) => s.toggleGlobalSubtasksExpanded);
  const openAiIntake = useUIStore((s) => s.openAiIntake);
  const intakeStatus = useIntakeStore((s) => s.status);
  const intakePendingCount = useIntakeStore((s) => s.tasks.length);

  const [displayOpen, setDisplayOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState({ top: 4, left: 8 });
  const displayTriggerRef = useRef<HTMLButtonElement | null>(null);

  const isBoard = taskViewMode === 'kanban' || taskViewMode === 'matrix';
  const currentView = viewOptions.find((option) => option.value === taskViewMode);
  const hasView = Boolean(onViewChange && taskViewMode && currentView);
  const hasSort = Boolean(onSortChange);
  const canToggleSubtasks =
    taskCount > 0 && !isBoard && taskViewMode !== 'wall' && taskViewMode !== 'unified';
  const hasDisplayControls = hasView || hasSort || canToggleSubtasks;

  const hasTemporaryDisplayOverride =
    (hasSort && sortMode !== 'manual') ||
    (canToggleSubtasks && globalSubtasksExpanded);

  const activeSortGroup = sortGroups.find((g) => g.modes.includes(sortMode));
  const activeSortHint =
    activeSortGroup && activeSortGroup.modes.length > 1
      ? `${activeSortGroup.dirHint?.[sortMode] ?? ''} · 再点翻转`
      : activeSortGroup?.dirHint?.[sortMode];

  const closeDisplay = (restoreFocus = false) => {
    setDisplayOpen(false);
    if (restoreFocus) {
      displayTriggerRef.current?.focus();
    }
  };

  const toggleDisplay = (button: HTMLButtonElement) => {
    if (displayOpen) {
      closeDisplay(false);
      return;
    }
    const rect = button.getBoundingClientRect();
    const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const viewportH = typeof window !== 'undefined' ? window.innerHeight : 768;
    const left = Math.max(
      8,
      Math.min(rect.right - DISPLAY_POPOVER_WIDTH, viewportW - DISPLAY_POPOVER_WIDTH - 8),
    );
    const estimatedHeight = 256;
    const top =
      rect.bottom + 6 + estimatedHeight > viewportH - 8 && rect.top - estimatedHeight - 6 > 8
        ? rect.top - estimatedHeight - 6
        : rect.bottom + 6;
    setPopoverPos({ top, left });
    setDisplayOpen(true);
  };

  useEffect(() => {
    if (!displayOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeDisplay(true);
      }
    };
    const onResize = () => setDisplayOpen(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [displayOpen]);

  const handleResetTemporaryDisplay = () => {
    if (hasSort && sortMode !== 'manual') onSortChange?.('manual');
    if (canToggleSubtasks && globalSubtasksExpanded) toggleGlobalSubtasksExpanded();
  };

  const handleSelectSortGroup = (group: SortPillGroup) => {
    if (!onSortChange) return;
    const currentIdx = group.modes.indexOf(sortMode);
    if (currentIdx === -1) {
      onSortChange(group.modes[0]);
    } else if (group.modes.length > 1) {
      onSortChange(group.modes[(currentIdx + 1) % group.modes.length]);
    }
  };

  const displayTitleParts: string[] = [];
  if (hasView && currentView) displayTitleParts.push(`视图：${currentView.label}`);
  if (hasSort) displayTitleParts.push(`排序：${sortModeLabels[sortMode]}`);
  const displayTooltip =
    displayTitleParts.length > 0 ? `显示设置（${displayTitleParts.join(' · ')}）` : '显示设置';

  const aiIntakeTitle =
    intakeStatus === 'generating'
      ? 'AI 正在后台整理任务，点击查看进度'
      : intakePendingCount > 0
        ? `有 ${intakePendingCount} 组待确认的 AI 收集任务`
        : 'AI 收集与整理（支持文本 / Markdown / 图片）';

  return (
    <div className="flex items-center gap-2.5 w-full flex-wrap">
      <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)] leading-tight whitespace-nowrap">
        {title}
      </h1>
      {taskCount > 0 && statusCounts && statusFilter && onStatusFilterChange && (
        <TaskStatusFilterControl value={statusFilter} counts={statusCounts} onChange={onStatusFilterChange} />
      )}
      {taskCount > 0 && !onStatusFilterChange && (
        <span className="text-[12px] font-medium tabular-nums text-[var(--ink-tertiary)]">
          {taskCount} 项
        </span>
      )}

      {/* 右侧对称 2 字韵律工具组：显示 · 整理 · [ + 新建 | ✨ ] */}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
        {hasDisplayControls && (
          <div className="relative">
            <button
              ref={displayTriggerRef}
              type="button"
              aria-haspopup="dialog"
              aria-expanded={displayOpen}
              title={displayTooltip}
              onClick={(event) => toggleDisplay(event.currentTarget)}
              className={cn(
                'h-[30px] inline-flex items-center gap-1.5 px-2 rounded-md text-[12.5px] font-medium pressable whitespace-nowrap cursor-pointer transition-colors duration-150',
                displayOpen
                  ? 'bg-[var(--surface-hover)] text-[var(--ink-primary)]'
                  : hasTemporaryDisplayOverride
                    ? 'text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
            >
              <SlidersHorizontal
                size={13.5}
                strokeWidth={1.75}
                className={hasTemporaryDisplayOverride ? 'text-[var(--accent-ink)]' : 'text-[var(--ink-tertiary)]'}
              />
              <span>显示</span>
              {hasTemporaryDisplayOverride && (
                <span
                  aria-hidden="true"
                  data-testid="display-non-default-dot"
                  className="w-1.5 h-1.5 rounded-full bg-[var(--accent-ink)] shrink-0"
                />
              )}
            </button>

            {displayOpen && (
              <Portal>
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => closeDisplay(false)}
                  aria-hidden="true"
                />
                <div
                  role="dialog"
                  aria-label="显示设置"
                  className="fixed z-50 popover-surface popover-enter border rounded-xl p-3 w-[264px] space-y-2.5"
                  style={popoverPos}
                >
                  {hasView && currentView && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-[var(--ink-tertiary)]">视图</span>
                        <span className="text-[var(--ink-tertiary)]">{currentView.label}</span>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="视图布局"
                        className="grid grid-cols-5 gap-1 p-1 rounded-lg bg-[var(--surface-recessed)]"
                      >
                        {viewOptions.map((option) => {
                          const selected = option.value === taskViewMode;
                          return (
                            <button
                              key={option.value}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              aria-label={option.label}
                              title={option.label}
                              onClick={() => onViewChange?.(option.value)}
                              className={cn(
                                'h-7 rounded-md flex items-center justify-center transition-colors duration-150 pressable cursor-pointer',
                                selected
                                  ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-[var(--card-shadow)]'
                                  : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                              )}
                            >
                              <option.icon size={14} strokeWidth={1.75} />
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {hasSort && (
                    <div
                      className={cn(
                        'space-y-1.5',
                        hasView && 'pt-2.5 border-t border-[var(--line-hairline)]',
                      )}
                    >
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="font-medium text-[var(--ink-tertiary)]">排序</span>
                        <div className="flex items-center gap-2">
                          {activeSortHint && (
                            <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                              {activeSortHint}
                            </span>
                          )}
                          {hasTemporaryDisplayOverride && (
                            <button
                              type="button"
                              onClick={handleResetTemporaryDisplay}
                              className="text-[11.5px] font-medium text-[var(--accent-ink)] hover:underline underline-offset-2 cursor-pointer"
                            >
                              重置
                            </button>
                          )}
                        </div>
                      </div>
                      <div
                        role="radiogroup"
                        aria-label="排序方式"
                        className="grid grid-cols-2 gap-1.5"
                      >
                        {sortGroups.map((group) => {
                          const selected = group.modes.includes(sortMode);
                          const dirShort = selected ? group.dirShort?.[sortMode] : undefined;
                          const tip =
                            group.modes.length > 1
                              ? `${group.label}（${selected ? `${group.dirHint?.[sortMode]}，再点翻转方向` : `点击按${group.dirHint?.[group.modes[0]]}排序`}）`
                              : sortModeLabels[group.modes[0]];
                          return (
                            <button
                              key={group.key}
                              type="button"
                              role="radio"
                              aria-checked={selected}
                              aria-label={selected ? sortModeLabels[sortMode] : sortModeLabels[group.modes[0]]}
                              title={tip}
                              onClick={() => handleSelectSortGroup(group)}
                              className={cn(
                                'h-7 px-2.5 rounded-lg flex items-center justify-between text-[12px] transition-colors duration-150 pressable cursor-pointer',
                                selected
                                  ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                                  : 'bg-[var(--surface-recessed)] text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                              )}
                            >
                              <span className="truncate">{group.label}</span>
                              {selected && (
                                <span
                                  aria-hidden="true"
                                  className="shrink-0 inline-flex items-center text-[11px] tabular-nums text-[var(--ink-primary)]"
                                >
                                  {dirShort ?? <Check size={12.5} strokeWidth={2.2} />}
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {canToggleSubtasks && (
                    <div
                      className={cn(
                        'flex items-center justify-between gap-3 text-[12.5px]',
                        (hasView || hasSort) && 'pt-2.5 border-t border-[var(--line-hairline)]',
                      )}
                    >
                      <span className="text-[var(--ink-secondary)]">展开全部子任务</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={globalSubtasksExpanded}
                        aria-label="展开全部子任务"
                        onClick={toggleGlobalSubtasksExpanded}
                        className={cn(
                          'relative w-[30px] h-[17px] rounded-full transition-colors duration-150 shrink-0 cursor-pointer',
                          globalSubtasksExpanded
                            ? 'bg-[var(--action-primary)]'
                            : 'bg-[var(--line-strong)]',
                        )}
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            'absolute top-[2px] left-0 w-[13px] h-[13px] rounded-full shadow-xs transition-transform duration-150',
                            globalSubtasksExpanded
                              ? 'bg-[var(--action-primary-ink)] translate-x-[15px]'
                              : 'bg-[var(--toggle-thumb)] translate-x-[2px]',
                          )}
                        />
                      </button>
                    </div>
                  )}
                </div>
              </Portal>
            )}
          </div>
        )}

        {onToggleOrganize && (
          <button
            type="button"
            onClick={onToggleOrganize}
            title="进入可视化整理模式（拖拽调整父子关系与标签）"
            className={cn(
              'h-[30px] inline-flex items-center gap-1.5 px-2 rounded-md text-[12.5px] font-medium pressable whitespace-nowrap cursor-pointer',
              organizeMode
                ? 'bg-[var(--surface-active)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
            )}
          >
            <FolderKanban
              size={13.5}
              strokeWidth={1.75}
              className={organizeMode ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]'}
            />
            整理
          </button>
        )}

        {onNewTask && (
          <div className="ml-1 inline-flex items-center rounded-md overflow-hidden bg-[var(--action-primary)] text-[var(--action-primary-ink)] shadow-[var(--card-shadow)]">
            <button
              type="button"
              onClick={onNewTask}
              aria-label="新建任务"
              title="新建任务"
              className="h-[30px] inline-flex items-center gap-1.5 pl-2.5 pr-2 hover:bg-[var(--action-primary-hover)] text-[12.5px] font-medium pressable whitespace-nowrap cursor-pointer transition-colors duration-150"
            >
              <Plus size={13.5} strokeWidth={2} />
              <span>新建</span>
            </button>
            <span className="w-px h-3.5 bg-current opacity-25 shrink-0" aria-hidden="true" />
            <button
              type="button"
              onClick={() => openAiIntake()}
              data-testid="page-ai-intake-btn"
              aria-label="AI 收集与整理"
              title={aiIntakeTitle}
              className="relative h-[30px] px-2.5 inline-flex items-center justify-center hover:bg-[var(--action-primary-hover)] pressable cursor-pointer transition-colors duration-150"
            >
              {intakeStatus === 'generating' ? (
                <Loader2 size={13.5} className="animate-spin" />
              ) : (
                <Sparkles size={13.5} strokeWidth={1.85} />
              )}
              {intakeStatus !== 'generating' && intakePendingCount > 0 && (
                <span
                  aria-hidden="true"
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-current ring-2 ring-[var(--action-primary)]"
                />
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
