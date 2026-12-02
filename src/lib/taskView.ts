import type { TaskViewMode } from '../stores/uiStore';

// 列表与便签墙是单一纵流滚动视口;一体式、看板、四象限是占满剩余高度并在各自栏内滚动的多栏画布
export function isFlowTaskView(mode: TaskViewMode): boolean {
  return mode === 'list' || mode === 'wall';
}

export function taskViewBodyClass(mode: TaskViewMode) {
  return isFlowTaskView(mode)
    ? 'min-h-0 overflow-y-auto scroll-page pb-8'
    : 'min-h-0 flex flex-col overflow-hidden';
}
