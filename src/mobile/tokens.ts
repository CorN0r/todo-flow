import type { CSSProperties } from 'react';

export type MobileThemeName = 'light' | 'dark' | 'lumina';

export interface MobileThemeTokens {
  colors: {
    background: string;
    surface: string;
    surfaceRaised: string;
    border: string;
    text: string;
    textMuted: string;
    textSubtle: string;
    primary: string;
    primaryPressed: string;
    primaryContainer: string;
    danger: string;
    warning: string;
    success: string;
    nav: string;
  };
  typography: {
    title: string;
    subtitle: string;
    body: string;
    caption: string;
  };
  spacing: {
    pageX: string;
    pageTop: string;
    bottomNav: string;
    control: string;
  };
  radius: {
    sm: string;
    md: string;
    lg: string;
    sheet: string;
  };
  elevation: {
    card: string;
    sheet: string;
    fab: string;
  };
  motion: {
    fast: string;
    normal: string;
    easing: string;
  };
}

export const mobileThemes: Record<MobileThemeName, MobileThemeTokens> = {
  light: {
    colors: {
      background: '#F7F8FA',
      surface: '#FFFFFF',
      surfaceRaised: '#FFFFFF',
      border: 'rgba(18,22,31,0.072)',
      text: '#12161F',
      textMuted: '#4C5566',
      textSubtle: '#646E80',
      primary: '#171B24',
      primaryPressed: '#272D3B',
      primaryContainer: '#EFF2F6',
      danger: '#B8373B',
      warning: '#9E5B1E',
      success: '#247250',
      nav: 'rgba(247,248,250,0.94)',
    },
    typography: {
      title: '1.5rem',
      subtitle: '1.0625rem',
      body: '0.9375rem',
      caption: '0.75rem',
    },
    spacing: {
      pageX: '20px',
      pageTop: '20px',
      bottomNav: '92px',
      control: '44px',
    },
    radius: {
      sm: '8px',
      md: '10px',
      lg: '14px',
      sheet: '22px',
    },
    elevation: {
      card: '0 1px 2px rgba(17,19,24,0.04)',
      sheet: '0 -16px 44px rgba(17,19,24,0.14)',
      fab: '0 10px 28px rgba(17,19,24,0.20)',
    },
    motion: {
      fast: '140ms',
      normal: '220ms',
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    },
  },
  dark: {
    colors: {
      background: '#131720',
      surface: '#191E28',
      surfaceRaised: '#232A38',
      border: 'rgba(214,228,255,0.078)',
      text: '#E8EDF5',
      textMuted: '#9AA4B5',
      textSubtle: '#7C8698',
      primary: '#E6ECF5',
      primaryPressed: '#F4F7FC',
      primaryContainer: 'rgba(214,228,255,0.095)',
      danger: '#E06D70',
      warning: '#D6A259',
      success: '#5AB288',
      nav: 'rgba(14,17,22,0.94)',
    },
    typography: {
      title: '1.5rem',
      subtitle: '1.0625rem',
      body: '0.9375rem',
      caption: '0.75rem',
    },
    spacing: {
      pageX: '20px',
      pageTop: '20px',
      bottomNav: '92px',
      control: '44px',
    },
    radius: {
      sm: '8px',
      md: '10px',
      lg: '14px',
      sheet: '22px',
    },
    elevation: {
      card: '0 1px 2px rgba(0,0,0,0.30)',
      sheet: '0 -18px 48px rgba(0,0,0,0.54)',
      fab: '0 12px 30px rgba(0,0,0,0.46)',
    },
    motion: {
      fast: '140ms',
      normal: '220ms',
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    },
  },
  lumina: {
    colors: {
      background: '#F6F3ED',
      surface: '#FCFBF8',
      surfaceRaised: '#FFFEFC',
      border: 'rgba(62,53,38,0.09)',
      text: '#24211D',
      textMuted: '#5A544B',
      textSubtle: '#6E675D',
      primary: '#305A84',
      primaryPressed: '#25486B',
      primaryContainer: '#ECE7DE',
      danger: '#B43B3B',
      warning: '#96581B',
      success: '#2B7051',
      nav: 'rgba(246,243,237,0.95)',
    },
    typography: {
      title: '1.5rem',
      subtitle: '1.0625rem',
      body: '0.9375rem',
      caption: '0.75rem',
    },
    spacing: {
      pageX: '20px',
      pageTop: '20px',
      bottomNav: '92px',
      control: '44px',
    },
    radius: {
      sm: '8px',
      md: '10px',
      lg: '14px',
      sheet: '22px',
    },
    elevation: {
      card: '0 2px 10px rgba(62,99,137,0.06)',
      sheet: '0 -16px 44px rgba(42,68,96,0.14)',
      fab: '0 10px 28px rgba(42,68,96,0.22)',
    },
    motion: {
      fast: '140ms',
      normal: '220ms',
      easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
    },
  },
};

export function resolveMobileTheme(theme: string, resolvedTheme: 'light' | 'dark'): MobileThemeName {
  if (theme === 'lumina') return 'lumina';
  return resolvedTheme === 'dark' ? 'dark' : 'light';
}

export function mobileThemeStyle(themeName: MobileThemeName): CSSProperties {
  const tokens = mobileThemes[themeName];
  return {
    '--mobile-color-bg': tokens.colors.background,
    '--mobile-color-surface': tokens.colors.surface,
    '--mobile-color-surface-raised': tokens.colors.surfaceRaised,
    '--mobile-color-border': tokens.colors.border,
    '--mobile-color-text': tokens.colors.text,
    '--mobile-color-text-muted': tokens.colors.textMuted,
    '--mobile-color-text-subtle': tokens.colors.textSubtle,
    '--mobile-color-primary': tokens.colors.primary,
    '--mobile-color-primary-pressed': tokens.colors.primaryPressed,
    '--mobile-color-primary-container': tokens.colors.primaryContainer,
    '--mobile-color-danger': tokens.colors.danger,
    '--mobile-color-warning': tokens.colors.warning,
    '--mobile-color-success': tokens.colors.success,
    '--mobile-color-nav': tokens.colors.nav,
    '--mobile-font-title': tokens.typography.title,
    '--mobile-font-subtitle': tokens.typography.subtitle,
    '--mobile-font-body': tokens.typography.body,
    '--mobile-font-caption': tokens.typography.caption,
    '--mobile-space-page-x': tokens.spacing.pageX,
    '--mobile-space-page-top': tokens.spacing.pageTop,
    '--mobile-space-bottom-nav': tokens.spacing.bottomNav,
    '--mobile-size-control': tokens.spacing.control,
    '--mobile-radius-sm': tokens.radius.sm,
    '--mobile-radius-md': tokens.radius.md,
    '--mobile-radius-lg': tokens.radius.lg,
    '--mobile-radius-sheet': tokens.radius.sheet,
    '--mobile-shadow-card': tokens.elevation.card,
    '--mobile-shadow-sheet': tokens.elevation.sheet,
    '--mobile-shadow-fab': tokens.elevation.fab,
    '--mobile-motion-fast': tokens.motion.fast,
    '--mobile-motion-normal': tokens.motion.normal,
    '--mobile-motion-easing': tokens.motion.easing,
  } as CSSProperties;
}
