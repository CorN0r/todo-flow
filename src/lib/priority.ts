import i18n from '../i18n';

export const priorityColors: Record<number, string> = {
  0: 'text-[var(--priority-0)]',
  1: 'text-[var(--priority-1)]',
  2: 'text-[var(--priority-2)]',
  3: 'text-[var(--priority-3)]',
  4: 'text-[var(--priority-4)]',
};

/** 主题自适应 CSS 变量，供支持 CSS 变量的主窗/悬浮窗内联样式使用 */
export const PRIORITY_CSS_VAR: Record<number, string> = {
  0: 'var(--priority-0)',
  1: 'var(--priority-1)',
  2: 'var(--priority-2)',
  3: 'var(--priority-3)',
  4: 'var(--priority-4)',
};

/** 静态色值：仅用于不挂载主题类的独立桌面便签皮肤（minimal / paper） */
export const PRIORITY_HEX: Record<number, string> = {
  0: '#8C8B85',
  1: '#3E638A',
  2: '#8C641D',
  3: '#A85B1C',
  4: '#B8373B',
};

/** 深色/玻璃独立桌面便签皮肤用的高亮优先级色值 */
export const PRIORITY_HEX_DARK: Record<number, string> = {
  0: '#9BA7C4',
  1: '#94C0FA',
  2: '#EBC070',
  3: '#F2A56B',
  4: '#FB949C',
};

export function getPriorityLabels(): Record<number, string> {
  return {
    0: i18n.t('priority.none'), 1: i18n.t('priority.low'), 2: i18n.t('priority.medium'), 3: i18n.t('priority.high'), 4: i18n.t('priority.urgent'),
  };
}

// Legacy alias — components should use getPriorityLabels()
export const priorityLabels: Record<number, string> = {
  0: '无优先级', 1: '低', 2: '中', 3: '高', 4: '紧急',
};

export function hexToRgba(hex: string, alpha: number): string {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return `rgba(0, 0, 0, ${alpha})`;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
