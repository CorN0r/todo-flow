export type BubbleColors = {
  from: string;
  via: string;
  to: string;
};

export type WidgetForm = 'bubble' | 'drawer' | 'ticker';
export type DrawerHandleStyle = 'ear' | 'ribbon';
export type DrawerSide = 'left' | 'right';
export type BubbleAppearanceMode = 'theme' | 'gradient';
export type WidgetBadgeSource = 'myday' | 'today' | 'overdue' | 'all';
export type WidgetTheme = 'light' | 'dark' | 'system' | 'glass' | 'warm' | 'lumina';

export const VALID_WIDGET_THEMES: readonly WidgetTheme[] = [
  'light',
  'dark',
  'system',
  'glass',
  'warm',
  'lumina',
];

export const DEFAULT_BUBBLE_COLORS: BubbleColors = {
  from: '#818CF8',
  via: '#A855F7',
  to: '#EC4899',
};

export const BUBBLE_COLOR_PRESETS: { label: string; colors: BubbleColors }[] = [
  { label: '默认紫', colors: { from: '#818CF8', via: '#A855F7', to: '#EC4899' } },
  { label: '海洋蓝', colors: { from: '#38BDF8', via: '#3B82F6', to: '#6366F1' } },
  { label: '翡翠绿', colors: { from: '#34D399', via: '#10B981', to: '#059669' } },
  { label: '日落橙', colors: { from: '#FB923C', via: '#F97316', to: '#EF4444' } },
  { label: '樱花粉', colors: { from: '#F9A8D4', via: '#F472B6', to: '#EC4899' } },
];

export const MIN_BUBBLE_SIZE = 28;
export const MAX_BUBBLE_SIZE = 64;
export const DEFAULT_BUBBLE_SIZE = 48;
export const BUBBLE_SIZE_STEP = 2;

export const BUBBLE_SIZE_PRESETS: { label: string; size: number; hint: string }[] = [
  { label: '迷你', size: 32, hint: '适合低分辨率屏幕' },
  { label: '小', size: 40, hint: '紧凑不遮挡' },
  { label: '标准', size: 48, hint: '默认尺寸' },
  { label: '大', size: 56, hint: '更易点击' },
];

export const WIDGET_FORM_OPTIONS: {
  key: WidgetForm;
  label: string;
  hint: string;
}[] = [
  { key: 'bubble', label: '精工悬浮球', hint: '随主题表盘 · 专注变胶囊' },
  { key: 'drawer', label: '侧边抽屉条', hint: '贴边零遮挡 · 滑出即面板' },
  { key: 'ticker', label: '当前聚焦条', hint: '单行推一事 · 直勾即翻页' },
];

export const DRAWER_HANDLE_OPTIONS: {
  key: DrawerHandleStyle;
  label: string;
  hint: string;
}[] = [
  { key: 'ear', label: '连弧索引签', hint: '有机连弧曲线 + 今日进度微刻度' },
  { key: 'ribbon', label: '燕尾书签', hint: '手帐丝带切口 + 暗纹缝线' },
];

export const BADGE_SOURCE_OPTIONS: { key: WidgetBadgeSource; label: string }[] = [
  { key: 'myday', label: '我的一天' },
  { key: 'today', label: '今天到期' },
  { key: 'overdue', label: '逾期' },
  { key: 'all', label: '未完成' },
];

/** 透明窗口为柔和阴影与 hover 微缩放预留的外层安全画布边距（匹配 ≤17px 下探的悬浮窗校准投影） */
export const WIDGET_WINDOW_PADDING = 18;

/** 展开态卡片本体尺寸与对应透明窗口尺寸（逻辑像素） */
export const WIDGET_EXPANDED_CARD = { width: 320, height: 456 } as const;
export const WIDGET_EXPANDED_WINDOW = {
  width: WIDGET_EXPANDED_CARD.width + WIDGET_WINDOW_PADDING * 2,
  height: WIDGET_EXPANDED_CARD.height + WIDGET_WINDOW_PADDING * 2,
} as const;

/** 侧边抽屉展开态窗口尺寸（贴屏边一侧不留外白，其余三侧留 18px 投影区） */
export const WIDGET_DRAWER_EXPANDED_WINDOW = {
  width: WIDGET_EXPANDED_CARD.width + WIDGET_WINDOW_PADDING,
  height: WIDGET_EXPANDED_CARD.height + WIDGET_WINDOW_PADDING * 2,
} as const;

/** 悬浮球在番茄专注态延展出的动态胶囊窗口尺寸 */
export const WIDGET_PILL_CARD = { width: 220, height: 44 } as const;
export const WIDGET_PILL_WINDOW = {
  width: WIDGET_PILL_CARD.width + WIDGET_WINDOW_PADDING * 2,
  height: WIDGET_PILL_CARD.height + WIDGET_WINDOW_PADDING * 2,
} as const;

/** 当前聚焦浮动条窗口尺寸 */
export const WIDGET_TICKER_CARD = { width: 340, height: 44 } as const;
export const WIDGET_TICKER_WINDOW = {
  width: WIDGET_TICKER_CARD.width + WIDGET_WINDOW_PADDING * 2,
  height: WIDGET_TICKER_CARD.height + WIDGET_WINDOW_PADDING * 2,
} as const;

/** 侧边抽屉收起态拉手窗口尺寸（上下左右均预留 ≥15px 投影安全区，杜绝 drop-shadow 裁切） */
export const WIDGET_DRAWER_HANDLE_WINDOW: Record<DrawerHandleStyle, { width: number; height: number }> = {
  ear: { width: 48, height: 136 },
  ribbon: { width: 74, height: 64 },
};

export interface WidgetVisualTokens {
  background: string;
  solidFill: string;
  border: string;
  stroke: string;
  boxShadow: string;
  textColor: string;
  subtextColor: string;
  accentColor: string;
  ringTrack: string;
  ringStroke: string;
  dotRing: string;
  ribbonFill: string;
  ribbonStitch: string;
  backdropFilter?: string;
}

export function resolveWidgetTheme(theme: WidgetTheme): 'light' | 'dark' {
  if (theme === 'system') {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
  }
  if (theme === 'glass' || theme === 'warm') return 'dark';
  if (theme === 'lumina') return 'light';
  return theme;
}

export function getThemeWidgetVisual(
  theme: WidgetTheme,
  resolvedTheme: 'light' | 'dark',
): WidgetVisualTokens {
  const effective = theme === 'system' ? resolvedTheme : theme;
  switch (effective) {
    case 'lumina':
      return {
        background: 'linear-gradient(145deg, #3C6D9D 0%, #2B527A 100%)',
        solidFill: '#305A84',
        border: '1px solid rgba(255, 254, 250, 0.28)',
        stroke: 'rgba(255, 254, 250, 0.28)',
        // 收紧为中性接触投影（下探 4+10=14px < 20px 画布余量），避免蓝色大光晕溢出并被透明窗底部切平
        boxShadow:
          '0 4px 10px rgba(24, 34, 46, 0.20), 0 1px 3px rgba(24, 34, 46, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.28)',
        textColor: '#FDFCF9',
        subtextColor: 'rgba(253, 252, 249, 0.74)',
        accentColor: '#98C4EE',
        ringTrack: 'rgba(255, 255, 255, 0.22)',
        ringStroke: '#FDFCF9',
        dotRing: '#2E567E',
        ribbonFill: '#305A84',
        ribbonStitch: 'rgba(255, 254, 250, 0.32)',
      };
    case 'warm':
      return {
        background: 'linear-gradient(145deg, #2E2720 0%, #1A1612 100%)',
        solidFill: '#241E18',
        border: '1px solid rgba(207, 160, 76, 0.45)',
        stroke: 'rgba(207, 160, 76, 0.45)',
        boxShadow:
          '0 4px 11px rgba(8, 5, 2, 0.44), 0 1px 3px rgba(8, 5, 2, 0.28), inset 0 1px 0 rgba(239, 220, 188, 0.16)',
        textColor: '#EFE6D8',
        subtextColor: '#DFB567',
        accentColor: '#CFA04C',
        ringTrack: 'rgba(239, 220, 188, 0.14)',
        ringStroke: '#CFA04C',
        dotRing: '#221D18',
        ribbonFill: '#8E6628',
        ribbonStitch: 'rgba(239, 220, 188, 0.32)',
      };
    case 'glass':
      return {
        background: 'linear-gradient(145deg, rgba(34, 46, 92, 0.90) 0%, rgba(20, 48, 96, 0.88) 100%)',
        solidFill: 'rgba(28, 44, 90, 0.90)',
        border: '1px solid rgba(189, 180, 255, 0.32)',
        stroke: 'rgba(189, 180, 255, 0.32)',
        boxShadow:
          '0 4px 12px rgba(6, 10, 28, 0.42), 0 1px 3px rgba(6, 10, 28, 0.26), inset 0 1px 0 rgba(255, 255, 255, 0.24)',
        textColor: '#F6F9FF',
        subtextColor: '#BDB4FF',
        accentColor: '#BDB4FF',
        ringTrack: 'rgba(255, 255, 255, 0.16)',
        ringStroke: '#BDB4FF',
        dotRing: '#1E2D58',
        ribbonFill: '#5B4ED2',
        ribbonStitch: 'rgba(255, 255, 255, 0.30)',
        backdropFilter: 'blur(20px) saturate(160%)',
      };
    case 'dark':
      return {
        background: 'linear-gradient(145deg, #242B3A 0%, #141822 100%)',
        solidFill: '#1C2230',
        border: '1px solid rgba(214, 228, 255, 0.17)',
        stroke: 'rgba(214, 228, 255, 0.18)',
        boxShadow:
          '0 4px 12px rgba(0, 0, 0, 0.42), 0 1px 3px rgba(0, 0, 0, 0.28), inset 0 1px 0 rgba(214, 228, 255, 0.14)',
        textColor: '#E8EDF5',
        subtextColor: '#9AA4B5',
        accentColor: '#84A9DC',
        ringTrack: 'rgba(214, 228, 255, 0.14)',
        ringStroke: '#E6ECF5',
        dotRing: '#1A202C',
        ribbonFill: '#2A3852',
        ribbonStitch: 'rgba(214, 228, 255, 0.26)',
      };
    case 'light':
    default:
      return {
        background: 'linear-gradient(145deg, #FFFFFF 0%, #EEF1F6 100%)',
        solidFill: '#FFFFFF',
        border: '1px solid rgba(18, 22, 31, 0.14)',
        stroke: 'rgba(18, 22, 31, 0.14)',
        boxShadow:
          '0 4px 10px rgba(18, 22, 31, 0.14), 0 1px 3px rgba(18, 22, 31, 0.08), inset 0 1px 0 rgba(255, 255, 255, 0.98)',
        textColor: '#12161F',
        subtextColor: '#586274',
        accentColor: '#2D5480',
        ringTrack: 'rgba(18, 22, 31, 0.10)',
        ringStroke: '#171B24',
        dotRing: '#FFFFFF',
        ribbonFill: '#2D5480',
        ribbonStitch: 'rgba(255, 255, 255, 0.34)',
      };
  }
}

export function getGradientWidgetVisual(colors: BubbleColors): WidgetVisualTokens {
  return {
    background: `linear-gradient(135deg, ${colors.from}, ${colors.via}, ${colors.to})`,
    solidFill: colors.via,
    border: '1px solid rgba(255, 255, 255, 0.24)',
    stroke: 'rgba(255, 255, 255, 0.26)',
    boxShadow:
      '0 4px 10px rgba(18, 22, 31, 0.20), 0 1px 3px rgba(18, 22, 31, 0.12), inset 0 1px 0 rgba(255, 255, 255, 0.34)',
    textColor: '#FFFFFF',
    subtextColor: 'rgba(255, 255, 255, 0.82)',
    accentColor: '#FFFFFF',
    ringTrack: 'rgba(255, 255, 255, 0.25)',
    ringStroke: '#FFFFFF',
    dotRing: colors.via,
    ribbonFill: colors.via,
    ribbonStitch: 'rgba(255, 255, 255, 0.34)',
  };
}

export function parseBubbleColors(raw: string | null): BubbleColors {
  if (!raw) return DEFAULT_BUBBLE_COLORS;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && parsed.from && parsed.via && parsed.to) {
      return parsed as BubbleColors;
    }
  } catch {
    // 解析失败时回退默认值
  }
  return DEFAULT_BUBBLE_COLORS;
}

export function parseWidgetForm(raw: string | null): WidgetForm {
  if (raw === 'bubble' || raw === 'drawer' || raw === 'ticker') return raw;
  return 'bubble';
}

export function parseDrawerHandleStyle(raw: string | null): DrawerHandleStyle {
  if (raw === 'ear' || raw === 'ribbon') return raw;
  return 'ear';
}

export function parseDrawerSide(raw: string | null): DrawerSide {
  if (raw === 'left' || raw === 'right') return raw;
  return 'right';
}

export function parseBadgeSource(raw: string | null): WidgetBadgeSource {
  if (raw === 'myday' || raw === 'today' || raw === 'overdue' || raw === 'all') return raw;
  return 'myday';
}

/**
 * 解析悬浮球外观模式：
 * - 有显式保存值时优先采用；
 * - 首次升级时，未手动保存过颜色的用户默认采用「跟随当前主题（theme）」，
 *   曾手动定制过渐变色的老用户保留为「渐变色（gradient）」。
 */
export function resolveBubbleMode(
  rawMode: string | null,
  rawColor: string | null,
): BubbleAppearanceMode {
  if (rawMode === 'theme' || rawMode === 'gradient') return rawMode;
  if (rawColor && rawColor.trim() !== '') return 'gradient';
  return 'theme';
}

export function clampBubbleSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_BUBBLE_SIZE;
  return Math.min(MAX_BUBBLE_SIZE, Math.max(MIN_BUBBLE_SIZE, Math.round(size)));
}

export function parseBubbleSize(raw: string | null): number {
  if (raw === null || raw.trim() === '') return DEFAULT_BUBBLE_SIZE;
  const parsed = Number(raw);
  return clampBubbleSize(parsed);
}

/**
 * 悬浮球所在透明窗口的逻辑边长：四周各预留 ≥18px 安全画布（配合 ≤16px 下探的接触投影与 1.08x hover 缩放），
 * 确保任意主题在任意壁纸下底部与四周投影零裁切。
 */
export function getBubbleWindowSize(bubbleSize: number): number {
  const clamped = clampBubbleSize(bubbleSize);
  return Math.ceil((clamped * 1.08 + 36) / 2) * 2;
}

/**
 * 悬浮球内部计数文字字号，随球体尺寸与位数自适应缩放。
 */
export function getBubbleFontSize(bubbleSize: number, textLength = 1): number {
  const clamped = clampBubbleSize(bubbleSize);
  const base = Math.max(10, Math.round(clamped * 0.34));
  if (textLength >= 3) {
    return Math.max(9, Math.round(base * 0.8));
  }
  return base;
}
