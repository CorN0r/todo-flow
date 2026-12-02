import i18n from '../i18n';

export const priorityColors: Record<number, string> = {
  0: 'text-[var(--ink-tertiary)]',
  1: 'text-[#46688A] dark:text-[#7B9EC2]',
  2: 'text-[#9A7228] dark:text-[#CFA868]',
  3: 'text-[#A86424] dark:text-[#CFA05E]',
  4: 'text-[#B83B3B] dark:text-[#D96B6B]',
};

export const PRIORITY_HEX: Record<number, string> = {
  0: '#8C8B85',
  1: '#46688A',
  2: '#9A7228',
  3: '#A86424',
  4: '#B83B3B',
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
