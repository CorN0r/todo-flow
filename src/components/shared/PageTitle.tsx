import { useState } from 'react';
import { ArrowUpDown, Plus, CheckSquare, ListCollapse, ListTree, LayoutList, Columns3, SplitSquareHorizontal, Layout, LayoutGrid, Check, ChevronDown, type LucideIcon } from 'lucide-react';
import { Portal } from './Portal';
import { useUIStore, type TaskViewMode } from '../../stores/uiStore';
import type { TaskStatusCounts, TaskStatusFilter } from '../../lib/taskStatusFilter';
import { TaskStatusFilterControl } from './TaskStatusFilterControl';
import { cn } from '../../lib/cn';

export type SortMode = 'manual' | 'date-asc' | 'date-desc' | 'priority' | 'alpha-asc' | 'alpha-desc' | 'created-desc' | 'created-asc' | 'status';

const sortOptions: { value: SortMode; label: string }[] = [
  { value: 'manual', label: '手动排序' },
  { value: 'status', label: '按状态排序' },
  { value: 'date-asc', label: '截止日期 (近→远)' },
  { value: 'date-desc', label: '截止日期 (远→近)' },
  { value: 'priority', label: '优先级 (高→低)' },
  { value: 'alpha-asc', label: '字母 (A→Z)' },
  { value: 'alpha-desc', label: '字母 (Z→A)' },
  { value: 'created-desc', label: '创建时间 (新→旧)' },
  { value: 'created-asc', label: '创建时间 (旧→新)' },
];

const viewOptions: { value: TaskViewMode; label: string; icon: LucideIcon }[] = [
  { value: 'list', label: '列表', icon: LayoutList },
  { value: 'wall', label: '便签墙', icon: Columns3 },
  { value: 'unified', label: '一体式', icon: SplitSquareHorizontal },
  { value: 'kanban', label: '看板', icon: Layout },
  { value: 'matrix', label: '四象限', icon: LayoutGrid },
];

const MENU_TRIGGER_CLASS = 'h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-md text-[12.5px] font-medium text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] pressable';

interface HeaderDropdownProps<T extends string> {
  trigger: React.ReactNode;
  label?: string;
  items: { value: T; label: string; icon?: LucideIcon }[];
  value: T;
  onSelect: (value: T) => void;
}

function HeaderDropdown<T extends string>({ trigger, label, items, value, onSelect }: HeaderDropdownProps<T>) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 4, left: 8 });

  return (
    <div className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={(event) => {
          if (!open) {
            const rect = event.currentTarget.getBoundingClientRect();
            setPosition({ top: rect.bottom + 6, left: Math.max(8, rect.right - 200) });
          }
          setOpen(!open);
        }}
        className={cn(MENU_TRIGGER_CLASS, open && 'bg-[var(--surface-hover)] text-[var(--ink-primary)]')}
      >
        {trigger}
      </button>
      {open && (
        <Portal>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            role="menu"
            className="fixed z-50 popover-surface border rounded-xl py-1 px-1 min-w-[196px]"
            style={position}
          >
            {items.map((item) => (
              <button
                key={item.value}
                role="menuitemradio"
                aria-checked={item.value === value}
                onClick={() => { onSelect(item.value); setOpen(false); }}
                className={cn(
                  'w-full text-left flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-[13px] transition-colors duration-150',
                  item.value === value
                    ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                    : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                {item.icon && <item.icon size={14} strokeWidth={1.75} className="shrink-0 opacity-80" />}
                <span className="flex-1">{item.label}</span>
                {item.value === value && <Check size={13} strokeWidth={2} className="shrink-0 text-[var(--ink-primary)]" />}
              </button>
            ))}
          </div>
        </Portal>
      )}
    </div>
  );
}

interface PageTitleProps {
  title: string;
  taskCount: number;
  statusCounts?: TaskStatusCounts;
  statusFilter?: TaskStatusFilter;
  onStatusFilterChange?: (mode: TaskStatusFilter) => void;
  sortMode?: SortMode;
  onSortChange?: (mode: SortMode) => void;
  onNewTask?: () => void;
  selectionMode?: boolean;
  onToggleSelection?: () => void;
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
  selectionMode,
  onToggleSelection,
  taskViewMode,
  onViewChange,
}: PageTitleProps) {
  const globalSubtasksExpanded = useUIStore((s) => s.globalSubtasksExpanded);
  const toggleGlobalSubtasksExpanded = useUIStore((s) => s.toggleGlobalSubtasksExpanded);
  const isBoard = taskViewMode === 'kanban' || taskViewMode === 'matrix';
  const currentView = viewOptions.find((option) => option.value === taskViewMode);

  return (
    <div className="flex items-center gap-3 w-full flex-wrap">
      <h1 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)] leading-tight">{title}</h1>
      {taskCount > 0 && statusCounts && statusFilter && onStatusFilterChange && (
        <TaskStatusFilterControl value={statusFilter} counts={statusCounts} onChange={onStatusFilterChange} />
      )}
      {taskCount > 0 && !onStatusFilterChange && (
        <span className="text-[12px] font-medium tabular-nums text-[var(--ink-tertiary)]">
          {taskCount} 项
        </span>
      )}

      {/* 右侧轻盈幽灵工具组 + 唯一高对比主按钮 */}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
        {taskCount > 0 && !isBoard && taskViewMode !== 'wall' && taskViewMode !== 'unified' && (
          <button onClick={toggleGlobalSubtasksExpanded}
            className={MENU_TRIGGER_CLASS}
            title={globalSubtasksExpanded ? '折叠全部子任务' : '展开全部子任务'}>
            {globalSubtasksExpanded ? <ListCollapse size={13.5} strokeWidth={1.75} className="text-[var(--ink-tertiary)]" /> : <ListTree size={13.5} strokeWidth={1.75} className="text-[var(--ink-tertiary)]" />}
            {globalSubtasksExpanded ? '收起子任务' : '展开子任务'}
          </button>
        )}

        {onViewChange && taskViewMode && currentView && (
          <HeaderDropdown
            label={`视图：${currentView.label}`}
            trigger={<>
              <currentView.icon size={13.5} strokeWidth={1.75} className="text-[var(--ink-tertiary)]" />
              {currentView.label}
              <ChevronDown size={12} className="text-[var(--ink-tertiary)] opacity-70" />
            </>}
            items={viewOptions}
            value={taskViewMode}
            onSelect={onViewChange}
          />
        )}

        {onSortChange && (
          <HeaderDropdown
            trigger={<>
              <ArrowUpDown size={13.5} strokeWidth={1.75} className="text-[var(--ink-tertiary)]" />
              {sortOptions.find((o) => o.value === sortMode)?.label || '排序方式'}
            </>}
            items={sortOptions}
            value={sortMode}
            onSelect={onSortChange}
          />
        )}

        {onToggleSelection && !isBoard && (
          <button
            onClick={onToggleSelection}
            className={cn(
              'h-[30px] inline-flex items-center gap-1.5 px-2.5 rounded-md text-[12.5px] font-medium pressable',
              selectionMode
                ? 'bg-[var(--surface-active)] text-[var(--ink-primary)]'
                : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
            )}
          >
            <CheckSquare size={13.5} strokeWidth={1.75} className={selectionMode ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]'} />
            多选
          </button>
        )}

        {onNewTask && (
          <button
            onClick={onNewTask}
            className="ml-1.5 h-[30px] inline-flex items-center gap-1.5 px-3 rounded-md bg-[var(--action-primary)] text-[var(--action-primary-ink)] hover:bg-[var(--action-primary-hover)] text-[12.5px] font-medium pressable shadow-[var(--card-shadow)]"
          >
            <Plus size={13.5} strokeWidth={2} />
            新建任务
          </button>
        )}
      </div>
    </div>
  );
}
