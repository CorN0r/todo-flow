import { cn } from '../../lib/cn';

/**
 * 浮层(下拉菜单、对话框)的表面样式。
 *
 * - 菜单下面没有变暗的背景,必须不透明:统一用样式表里的 `.popover-surface`
 *   (每套主题下的取值见 index.css,元素上另外写 `border`);
 * - 对话框下面有变暗的背景衬着,玻璃主题用 `glass-panel-strong`,其余使用语义抬升面。
 */
export function menuSurface() {
  return 'popover-surface border';
}

export function dialogSurface(isGlass: boolean, extra?: string) {
  return cn(
    isGlass
      ? 'glass-panel-strong'
      : 'bg-[var(--surface-elevated)] border border-[var(--line-subtle)] shadow-[var(--card-shadow-expanded)]',
    extra,
  );
}
