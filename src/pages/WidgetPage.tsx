import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { emit, listen } from '@tauri-apps/api/event';
import {
  LogicalSize,
  PhysicalPosition,
  availableMonitors,
  currentMonitor,
  cursorPosition,
  getCurrentWindow,
} from '@tauri-apps/api/window';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeftRight,
  Droplets,
  ExternalLink,
  ListChecks,
  Pin,
  PinOff,
  X,
} from 'lucide-react';
import { getRepositories } from '../domain/repositories/current';
import type { CreateTaskInput, Task } from '../domain/models/task';
import { invalidateTaskNotes, invalidateTasks, queryKeys } from '../lib/queryKeys';
import {
  DEFAULT_BUBBLE_COLORS,
  DEFAULT_BUBBLE_SIZE,
  VALID_WIDGET_THEMES,
  WIDGET_DRAWER_EXPANDED_WINDOW,
  WIDGET_DRAWER_HANDLE_WINDOW,
  WIDGET_EXPANDED_WINDOW,
  WIDGET_PILL_WINDOW,
  WIDGET_TICKER_WINDOW,
  WIDGET_WINDOW_PADDING,
  clampBubbleSize,
  getBubbleWindowSize,
  getGradientWidgetVisual,
  getThemeWidgetVisual,
  parseBadgeSource,
  parseBubbleColors,
  parseBubbleSize,
  parseDrawerHandleStyle,
  parseDrawerSide,
  parseWidgetForm,
  resolveBubbleMode,
  resolveWidgetTheme,
  type BubbleAppearanceMode,
  type BubbleColors,
  type DrawerHandleStyle,
  type DrawerSide,
  type WidgetBadgeSource,
  type WidgetForm,
  type WidgetTheme,
} from '../lib/bubble';
import {
  clampPosition,
  computeDrawerExpandedPosition,
  computeDrawerHandlePosition,
  computeExpandedPosition,
  computePillPosition,
  snapPosition,
  type Bounds,
  type ExpandOrigin,
} from '../lib/windowGeometry';
import {
  WIDGET_TABS,
  buildDrawerTicks,
  buildWidgetTabFilters,
  countWidgetOverdue,
  countWidgetPending,
  filterWidgetVisibleTasks,
  getBadgeSummaryText,
  getLocalDatePair,
  msUntilNextMidnight,
  pickFocusTickerTask,
  sortWidgetTasks,
  type WidgetTabKey,
} from '../lib/widgetTasks';
import { nestChildren } from '../lib/sortTasks';
import { cn } from '../lib/cn';
import { WidgetBubble } from '../components/widget/WidgetBubble';
import { WidgetDrawerHandle } from '../components/widget/WidgetDrawerHandle';
import { WidgetFocusTicker } from '../components/widget/WidgetFocusTicker';
import { WidgetPomodoroBar } from '../components/widget/WidgetPomodoroBar';
import { WidgetTaskRow } from '../components/widget/WidgetTaskRow';
import { WidgetQuickAdd } from '../components/widget/WidgetQuickAdd';
import type { WidgetPomodoroSnapshot } from '../components/widget/types';

function waitAnimationFrame(): Promise<void> {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve();
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/**
 * 通过操作系统物理光标坐标 + 窗口外框矩形实时判定鼠标是否在悬浮窗内：
 * - 彻底摆脱 Chromium/WebView2 在透明窗口 + Glass backdrop-filter + 鼠标完全静止时 `:hover` 为 false 的误判；
 * - 同时兜底 WebView2 快速移出窗口或过渡帧期间漏发 `mouseleave` 的场景。
 * 若运行在非桌面/测试环境无法读取系统光标，返回 null 优雅回退到 DOM 事件。
 */
async function isCursorInsideWidgetWindow(): Promise<boolean | null> {
  try {
    if (typeof cursorPosition !== 'function') return null;
    const win = getCurrentWindow();
    const [cursor, pos, size] = await Promise.all([
      cursorPosition(),
      win.outerPosition(),
      win.outerSize(),
    ]);
    if (!cursor || !pos || !size || size.width <= 0 || size.height <= 0) return null;
    const tolerance = 4;
    return (
      cursor.x >= pos.x - tolerance &&
      cursor.x <= pos.x + size.width + tolerance &&
      cursor.y >= pos.y - tolerance &&
      cursor.y <= pos.y + size.height + tolerance
    );
  } catch {
    return null;
  }
}

async function getScreenBounds(): Promise<Bounds | null> {
  try {
    let mon = await currentMonitor();
    if (!mon) {
      const win = getCurrentWindow();
      const [pos, size] = await Promise.all([
        win.outerPosition(),
        win.outerSize().catch(() => ({ width: 0, height: 0 })),
      ]);
      const cx = pos.x + size.width / 2;
      const cy = pos.y + size.height / 2;
      const monitors = await availableMonitors();
      mon =
        monitors.find(
          (m) =>
            cx >= m.position.x &&
            cx < m.position.x + m.size.width &&
            cy >= m.position.y &&
            cy < m.position.y + m.size.height,
        ) ||
        monitors[0] ||
        null;
    }
    if (!mon) return null;
    const s = mon.scaleFactor || 1;
    const area = mon.workArea ?? { position: mon.position, size: mon.size };
    return {
      left: area.position.x / s,
      top: area.position.y / s,
      right: (area.position.x + area.size.width) / s,
      bottom: (area.position.y + area.size.height) / s,
      scale: s,
    };
  } catch {
    return null;
  }
}

/**
 * 原子提交悬浮窗的逻辑坐标与逻辑尺寸：
 * 优先调用 Rust `set_widget_bounds`（Windows 单次 Win32 SetWindowPos），彻底避免尺寸和位置分两步提交导致的闪现；
 * 若后端不可用（如测试环境或旧宿主），优雅降级为 setSize + setPosition。
 */
async function setWindowBoundsAtomic(
  logicalX: number,
  logicalY: number,
  logicalW: number,
  logicalH: number,
  scale: number,
) {
  const s = scale || 1;
  const px = Math.round(logicalX * s);
  const py = Math.round(logicalY * s);
  const pw = Math.max(1, Math.round(logicalW * s));
  const ph = Math.max(1, Math.round(logicalH * s));
  const platform = getRepositories().platform;
  if (typeof platform.setWidgetBounds === 'function') {
    try {
      await platform.setWidgetBounds(px, py, pw, ph);
      return;
    } catch {
      /* fallback below */
    }
  }
  const win = getCurrentWindow();
  await win.setSize(new LogicalSize(logicalW, logicalH));
  await win.setPosition(new PhysicalPosition(px, py));
}

export function WidgetPage() {
  const queryClient = useQueryClient();

  // ─── 本地日期 + 午夜自动滚动刷新（常驻多天永不卡在旧日期） ───
  const [dateTick, setDateTick] = useState(0);
  const { today, yesterday } = useMemo(() => {
    void dateTick;
    return getLocalDatePair();
  }, [dateTick]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const schedule = () => {
      timer = setTimeout(() => {
        setDateTick((n) => n + 1);
        invalidateTasks(queryClient);
        schedule();
      }, msUntilNextMidnight());
    };
    schedule();
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [queryClient]);

  // ─── 主题状态 ───
  const [theme, setTheme] = useState<WidgetTheme>('system');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveWidgetTheme('system'),
  );

  // ─── 黄金三态 & 偏好配置 ───
  const [widgetForm, setWidgetForm] = useState<WidgetForm>('bubble');
  const [drawerHandleStyle, setDrawerHandleStyle] = useState<DrawerHandleStyle>('ear');
  const [drawerSide, setDrawerSide] = useState<DrawerSide>('right');
  const [drawerHoverOpen, setDrawerHoverOpen] = useState(true);
  const [bubbleMode, setBubbleMode] = useState<BubbleAppearanceMode>('theme');
  const [bubbleColors, setBubbleColors] = useState<BubbleColors>(DEFAULT_BUBBLE_COLORS);
  const [bubbleSize, setBubbleSize] = useState<number>(DEFAULT_BUBBLE_SIZE);
  const [badgeSource, setBadgeSource] = useState<WidgetBadgeSource>('myday');
  const [activeTab, setActiveTab] = useState<WidgetTabKey>('myday');
  const [pinned, setPinned] = useState(false);
  const [translucent, setTranslucent] = useState(false);
  const [sizeMode, setSizeMode] = useState<'compact' | 'normal'>('compact');
  const [transitioning, setTransitioning] = useState(false);
  const [expandOrigin, setExpandOrigin] = useState<ExpandOrigin>('bottom right');
  const [tickerExpandDir, setTickerExpandDir] = useState<'up' | 'down'>('up');
  const [suppressHoverUntil, setSuppressHoverUntil] = useState(0);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // ─── 番茄状态 ───
  const [pomo, setPomo] = useState<WidgetPomodoroSnapshot | null>(null);
  const hasActivePomo = Boolean(pomo && pomo.sessionStartTime);

  // ─── Refs 供异步窗口事件读取最新状态 ───
  const stateRef = useRef({
    sizeMode,
    widgetForm,
    drawerHandleStyle,
    drawerSide,
    bubbleSize,
    pinned,
    hasActivePomo,
  });
  useLayoutEffect(() => {
    stateRef.current = {
      sizeMode,
      widgetForm,
      drawerHandleStyle,
      drawerSide,
      bubbleSize,
      pinned,
      hasActivePomo,
    };
  }, [sizeMode, widgetForm, drawerHandleStyle, drawerSide, bubbleSize, pinned, hasActivePomo]);

  const transitioningRef = useRef(false);
  const ignoreMovedUntilRef = useRef(0);
  const draggingRef = useRef(false);
  const dragSafetyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shouldSnapRef = useRef(false);
  const movedWhileExpandedRef = useRef(false);
  const openedByHoverRef = useRef(false);
  const hoverLeaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hasSavedPosRef = useRef(false);
  const preExpandBoundsRef = useRef<{
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);
  const prevCompactPomoRef = useRef(false);

  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [quickFeedback, setQuickFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [kbIndex, setKbIndex] = useState<number>(-1);

  const clearDragSafetyTimer = useCallback(() => {
    if (dragSafetyTimerRef.current) {
      clearTimeout(dragSafetyTimerRef.current);
      dragSafetyTimerRef.current = null;
    }
  }, []);

  const clearHoverLeaveTimer = useCallback(() => {
    if (hoverLeaveTimerRef.current) {
      clearTimeout(hoverLeaveTimerRef.current);
      hoverLeaveTimerRef.current = null;
    }
  }, []);

  const scheduleDragSafetyReset = useCallback(() => {
    clearDragSafetyTimer();
    // 安全兜底：Windows 模态拖动有时会吞掉 mouseup，防止 draggingRef 永久卡死阻断失焦收起；
    // 慢速长距离拖动期间 onMoved 会不断续期，拖动停止即由 280ms settle 定时器立即复位
    dragSafetyTimerRef.current = setTimeout(() => {
      draggingRef.current = false;
    }, 650);
  }, [clearDragSafetyTimer]);

  const markDragStarted = useCallback(
    (expandedDrag: boolean) => {
      draggingRef.current = true;
      shouldSnapRef.current = true;
      if (expandedDrag) {
        movedWhileExpandedRef.current = true;
        preExpandBoundsRef.current = null;
      }
      scheduleDragSafetyReset();
    },
    [scheduleDragSafetyReset],
  );

  const markDragEnded = useCallback(() => {
    draggingRef.current = false;
    clearDragSafetyTimer();
  }, [clearDragSafetyTimer]);

  const showQuickFeedback = useCallback((msg: string) => {
    setQuickFeedback(msg);
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => setQuickFeedback(null), 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
      clearDragSafetyTimer();
      clearHoverLeaveTimer();
    };
  }, [clearDragSafetyTimer, clearHoverLeaveTimer]);

  /**
   * 统一程序化窗口移动/缩放入口：前后自动挂起 ignoreMovedUntilRef，杜绝合成 onMoved 误触发吸附或作废 preExpandBounds。
   */
  const commitWidgetBounds = useCallback(
    async (
      logicalX: number,
      logicalY: number,
      logicalW: number,
      logicalH: number,
      bounds: Bounds,
      persist = false,
    ) => {
      const s = bounds.scale || 1;
      ignoreMovedUntilRef.current = Date.now() + 260;
      const midY = (bounds.top + bounds.bottom) / 2;
      setTickerExpandDir(logicalY + logicalH / 2 < midY ? 'down' : 'up');
      await setWindowBoundsAtomic(logicalX, logicalY, logicalW, logicalH, s);
      ignoreMovedUntilRef.current = Date.now() + 220;
      if (persist) {
        hasSavedPosRef.current = true;
        getRepositories().settings.set('widget_x', String(Math.round(logicalX * s))).catch(() => {});
        getRepositories().settings.set('widget_y', String(Math.round(logicalY * s))).catch(() => {});
      }
    },
    [],
  );

  // ─── 计算当前紧凑态逻辑窗口尺寸 ───
  const getCompactWindowDims = useCallback(
    (
      form = stateRef.current.widgetForm,
      handle = stateRef.current.drawerHandleStyle,
      bSize = stateRef.current.bubbleSize,
      activePomo = stateRef.current.hasActivePomo,
    ): { width: number; height: number } => {
      if (form === 'drawer') {
        return WIDGET_DRAWER_HANDLE_WINDOW[handle];
      }
      if (form === 'ticker') {
        return WIDGET_TICKER_WINDOW;
      }
      if (activePomo) {
        return WIDGET_PILL_WINDOW;
      }
      const s = getBubbleWindowSize(bSize);
      return { width: s, height: s };
    },
    [],
  );

  // ─── 拦截浏览器默认快捷键（Ctrl+P） ───
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // ─── 透明窗口体样式（useLayoutEffect 首帧前生效并禁用 body 180ms 背景渐变，杜绝透明窗实体方块闪现） ───
  useLayoutEffect(() => {
    const root = document.getElementById('root');
    const html = document.documentElement;
    const prev = {
      htmlBg: html.style.background,
      bg: document.body.style.backgroundColor,
      background: document.body.style.background,
      transition: document.body.style.transition,
      overflow: document.body.style.overflow,
      margin: document.body.style.margin,
      outline: document.body.style.outline,
      border: document.body.style.border,
    };
    html.style.background = 'transparent';
    document.body.style.transition = 'none';
    document.body.style.backgroundColor = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    document.body.style.margin = '0';
    document.body.style.outline = 'none';
    document.body.style.border = 'none';
    if (root) {
      root.style.minHeight = 'auto';
      root.style.height = '100vh';
      root.style.outline = 'none';
      root.style.border = 'none';
      root.style.margin = '0';
    }
    return () => {
      html.style.background = prev.htmlBg;
      document.body.style.transition = prev.transition;
      document.body.style.backgroundColor = prev.bg;
      document.body.style.background = prev.background;
      document.body.style.overflow = prev.overflow;
      document.body.style.margin = prev.margin;
      document.body.style.outline = prev.outline;
      document.body.style.border = prev.border;
      if (root) {
        root.style.minHeight = '';
        root.style.height = '';
      }
    };
  }, []);

  // ─── 加载全部初始设置 ───
  useEffect(() => {
    let cancelled = false;
    const settings = getRepositories().settings;
    Promise.all([
      settings.get('theme').catch(() => null),
      settings.get('widget_form').catch(() => null),
      settings.get('widget_drawer_handle').catch(() => null),
      settings.get('widget_drawer_side').catch(() => null),
      settings.get('widget_drawer_hover_open').catch(() => null),
      settings.get('widget_bubble_mode').catch(() => null),
      settings.get('widget_bubble_color').catch(() => null),
      settings.get('widget_bubble_size').catch(() => null),
      settings.get('widget_badge_source').catch(() => null),
      settings.get('widget_active_tab').catch(() => null),
      settings.get('widget_pinned').catch(() => null),
      settings.get('widget_opacity').catch(() => null),
      settings.get('widget_size').catch(() => null),
      settings.get('widget_x').catch(() => null),
      settings.get('widget_y').catch(() => null),
    ]).then(
      ([
        rawTheme,
        rawForm,
        rawHandle,
        rawSide,
        rawHover,
        rawMode,
        rawColor,
        rawSize,
        rawBadge,
        rawTab,
        rawPinned,
        rawOpacity,
        rawWidgetSize,
        rawX,
        rawY,
      ]) => {
        if (cancelled) return;
        hasSavedPosRef.current = Boolean(rawX && rawY);
        if (rawTheme && (VALID_WIDGET_THEMES as readonly string[]).includes(rawTheme)) {
          const t = rawTheme as WidgetTheme;
          setTheme(t);
          setResolvedTheme(resolveWidgetTheme(t));
        }
        setWidgetForm(parseWidgetForm(rawForm));
        setDrawerHandleStyle(parseDrawerHandleStyle(rawHandle));
        setDrawerSide(parseDrawerSide(rawSide));
        setDrawerHoverOpen(rawHover !== '0');
        setBubbleMode(resolveBubbleMode(rawMode, rawColor));
        setBubbleColors(parseBubbleColors(rawColor));
        setBubbleSize(parseBubbleSize(rawSize));
        setBadgeSource(parseBadgeSource(rawBadge));
        if (rawTab) setActiveTab(parseBadgeSource(rawTab));
        const isPinned = rawPinned === '1';
        setPinned(isPinned);
        setTranslucent(rawOpacity === '88');
        if (rawWidgetSize === 'normal' && isPinned) {
          setSizeMode('normal');
        } else {
          setSizeMode('compact');
        }
        setSettingsLoaded(true);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // ─── 应用 6 套主题 class 到 documentElement ───
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.classList.toggle('glass', theme === 'glass');
    root.classList.toggle('warm', theme === 'warm');
    root.classList.toggle('lumina', theme === 'lumina');

    if (theme === 'system' && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = (e: MediaQueryListEvent) => {
        setResolvedTheme(e.matches ? 'dark' : 'light');
      };
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
  }, [resolvedTheme, theme]);

  const clampInScreen = useCallback(
    async (winW: number, winH: number) => {
      try {
        const bounds = await getScreenBounds();
        if (!bounds) return;
        const win = getCurrentWindow();
        const { scale: s } = bounds;
        const pos = await win.outerPosition();
        const logicalPos = { x: pos.x / s, y: pos.y / s };
        const next = clampPosition(logicalPos, winW, winH, bounds, 8);
        if (next.x !== logicalPos.x || next.y !== logicalPos.y) {
          await commitWidgetBounds(next.x, next.y, winW, winH, bounds, false);
        }
      } catch {
        /* ignore */
      }
    },
    [commitWidgetBounds],
  );

  // ─── 对齐紧凑态或贴边展开态几何（支持可选 1 帧透明遮罩，切换形态/拉手/尺寸零闪现） ───
  const applyCompactGeometry = useCallback(
    async (
      nextForm = stateRef.current.widgetForm,
      nextHandle = stateRef.current.drawerHandleStyle,
      nextSide = stateRef.current.drawerSide,
      nextBubbleSize = stateRef.current.bubbleSize,
      activePomo = stateRef.current.hasActivePomo,
      options?: { veil?: boolean; anchorCenter?: boolean },
    ) => {
      const useVeil = Boolean(options?.veil && !transitioningRef.current);
      if (useVeil) {
        transitioningRef.current = true;
        setTransitioning(true);
        await waitAnimationFrame();
      }
      try {
        const win = getCurrentWindow();
        const dims = getCompactWindowDims(nextForm, nextHandle, nextBubbleSize, activePomo);
        const bounds = await getScreenBounds();
        if (!bounds) {
          await win.setSize(new LogicalSize(dims.width, dims.height));
          return;
        }
        const { scale: s } = bounds;
        const pos = await win.outerPosition();
        const logicalPos = { x: pos.x / s, y: pos.y / s };

        let target: { x: number; y: number };
        if (!hasSavedPosRef.current) {
          // 首次启动且无保存坐标：贴右下角/右中边，避免继承 356×492 初始框左上角悬在屏幕中右侧
          target =
            nextForm === 'drawer'
              ? computeDrawerHandlePosition(
                  (bounds.top + bounds.bottom) / 2,
                  dims.width,
                  dims.height,
                  nextSide,
                  bounds,
                )
              : clampPosition(
                  { x: bounds.right - dims.width - 16, y: bounds.bottom - dims.height - 16 },
                  dims.width,
                  dims.height,
                  bounds,
                  8,
                );
        } else if (nextForm === 'drawer') {
          target = computeDrawerHandlePosition(
            logicalPos.y + dims.height / 2,
            dims.width,
            dims.height,
            nextSide,
            bounds,
          );
        } else if (options?.anchorCenter) {
          const curSize = await win.outerSize().catch(() => ({ width: dims.width * s, height: dims.height * s }));
          const { pos: pillPos } = computePillPosition(
            logicalPos,
            curSize.width / s,
            curSize.height / s,
            dims.width,
            dims.height,
            bounds,
            8,
          );
          target = pillPos;
        } else {
          target = clampPosition(logicalPos, dims.width, dims.height, bounds, 8);
        }

        await commitWidgetBounds(target.x, target.y, dims.width, dims.height, bounds, true);
        if (useVeil) {
          await waitAnimationFrame();
        }
      } catch {
        /* ignore */
      } finally {
        if (useVeil) {
          setTransitioning(false);
          transitioningRef.current = false;
        }
      }
    },
    [commitWidgetBounds, getCompactWindowDims],
  );

  const alignDrawerWindow = useCallback(
    async (nextSide: DrawerSide, options?: { veil?: boolean }) => {
      const useVeil = Boolean(options?.veil && !transitioningRef.current);
      if (useVeil) {
        transitioningRef.current = true;
        setTransitioning(true);
        await waitAnimationFrame();
      }
      try {
        const bounds = await getScreenBounds();
        if (!bounds) return;
        const { scale: s } = bounds;
        const win = getCurrentWindow();
        const pos = await win.outerPosition();
        const logicalY = pos.y / s;

        if (stateRef.current.sizeMode === 'compact') {
          const dims = WIDGET_DRAWER_HANDLE_WINDOW[stateRef.current.drawerHandleStyle];
          const target = computeDrawerHandlePosition(
            logicalY + dims.height / 2,
            dims.width,
            dims.height,
            nextSide,
            bounds,
          );
          await commitWidgetBounds(target.x, target.y, dims.width, dims.height, bounds, true);
        } else {
          const dims = WIDGET_DRAWER_EXPANDED_WINDOW;
          const target = computeDrawerExpandedPosition(
            { x: pos.x / s, y: logicalY },
            dims.height,
            dims.width,
            dims.height,
            nextSide,
            bounds,
            8,
          );
          await commitWidgetBounds(target.x, target.y, dims.width, dims.height, bounds, true);
        }
        if (useVeil) {
          await waitAnimationFrame();
        }
      } catch {
        /* ignore */
      } finally {
        if (useVeil) {
          setTransitioning(false);
          transitioningRef.current = false;
        }
      }
    },
    [commitWidgetBounds],
  );

  const dockDrawerToSide = useCallback(
    async (nextSide: DrawerSide, options?: { veil?: boolean }) => {
      stateRef.current.drawerSide = nextSide;
      setDrawerSide(nextSide);
      getRepositories().settings.set('widget_drawer_side', nextSide).catch(() => {});
      preExpandBoundsRef.current = null;
      movedWhileExpandedRef.current = true;
      await alignDrawerWindow(nextSide, options);
    },
    [alignDrawerWindow],
  );

  // ─── 跨 WebView 同步监听 ───
  useEffect(() => {
    let cancelled = false;
    const unlisteners: (() => void)[] = [];
    const reg = async <T,>(eventName: string, cb: (payload: T) => void) => {
      try {
        const u = await listen<T>(eventName, (event) => {
          if (!cancelled) cb(event.payload);
        });
        if (cancelled) u();
        else unlisteners.push(u);
      } catch {
        /* ignore */
      }
    };

    void reg<{ theme: string }>('theme-changed', (payload) => {
      const next = payload?.theme;
      if (next && (VALID_WIDGET_THEMES as readonly string[]).includes(next)) {
        const t = next as WidgetTheme;
        setTheme(t);
        setResolvedTheme(resolveWidgetTheme(t));
      }
    });
    void reg<WidgetPomodoroSnapshot>('pomodoro-state', (payload) => {
      setPomo(payload);
    });
    void reg<BubbleColors>('bubble-color-changed', (c) => {
      if (c && c.from && c.via && c.to) setBubbleColors(c);
    });
    void reg<BubbleAppearanceMode>('bubble-mode-changed', (mode) => {
      if (mode === 'theme' || mode === 'gradient') setBubbleMode(mode);
    });
    void reg<number>('bubble-size-changed', (raw) => {
      const next = clampBubbleSize(Number(raw));
      setBubbleSize(next);
      if (stateRef.current.sizeMode === 'compact' && stateRef.current.widgetForm === 'bubble') {
        void applyCompactGeometry(
          'bubble',
          stateRef.current.drawerHandleStyle,
          stateRef.current.drawerSide,
          next,
          stateRef.current.hasActivePomo,
          { anchorCenter: true },
        );
      }
    });
    void reg<WidgetForm>('widget-form-changed', (raw) => {
      const next = parseWidgetForm(raw);
      setWidgetForm(next);
      preExpandBoundsRef.current = null;
      if (stateRef.current.sizeMode === 'compact') {
        void applyCompactGeometry(next, undefined, undefined, undefined, undefined, { veil: true });
      } else if (next === 'drawer') {
        void dockDrawerToSide(stateRef.current.drawerSide, { veil: true });
      } else {
        // 展开态下从侧边抽屉(338×492)切回浮球/聚焦条(356×492)时同步恢复四边完整投影窗口宽度
        void (async () => {
          const bounds = await getScreenBounds();
          if (!bounds) return;
          const dims = WIDGET_EXPANDED_WINDOW;
          const pos = await getCurrentWindow().outerPosition();
          const logicalPos = { x: pos.x / bounds.scale, y: pos.y / bounds.scale };
          const nextPos = clampPosition(logicalPos, dims.width, dims.height, bounds, 8);
          await commitWidgetBounds(nextPos.x, nextPos.y, dims.width, dims.height, bounds, true);
        })().catch(() => {});
      }
    });
    void reg<DrawerHandleStyle>('widget-drawer-handle-changed', (raw) => {
      const next = parseDrawerHandleStyle(raw);
      setDrawerHandleStyle(next);
      if (stateRef.current.sizeMode === 'compact' && stateRef.current.widgetForm === 'drawer') {
        void applyCompactGeometry('drawer', next, undefined, undefined, undefined, { veil: true });
      }
    });
    void reg<DrawerSide>('widget-drawer-side-changed', (raw) => {
      const next = parseDrawerSide(raw);
      // 忽略自己刚刚广播的同侧回声，防止在 collapseToCompact/snapToEdge 期间反向撑回展开态
      if (next === stateRef.current.drawerSide) return;
      if (transitioningRef.current) {
        stateRef.current.drawerSide = next;
        setDrawerSide(next);
        return;
      }
      if (stateRef.current.widgetForm === 'drawer') {
        void dockDrawerToSide(next, { veil: true });
      } else {
        stateRef.current.drawerSide = next;
        setDrawerSide(next);
      }
    });
    void reg<boolean>('widget-drawer-hover-changed', (enabled) => {
      setDrawerHoverOpen(Boolean(enabled));
    });
    void reg<WidgetBadgeSource>('widget-badge-source-changed', (raw) => {
      setBadgeSource(parseBadgeSource(raw));
    });
    void reg<boolean>('widget-pinned-changed', (next) => {
      setPinned(Boolean(next));
    });
    void reg<boolean>('widget-enabled-changed', (enabled) => {
      if (enabled === false) {
        emit('widget-visibility-changed', false).catch(() => {});
        getCurrentWindow().hide().catch(() => {});
      }
    });
    void reg('task-changed', () => {
      invalidateTasks(queryClient);
    });

    emit('pomodoro-request-state').catch(() => {});

    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, [applyCompactGeometry, commitWidgetBounds, dockDrawerToSide, queryClient]);

  // ─── 首次设置加载后校正窗口尺寸与屏内位置 ───
  useEffect(() => {
    if (!settingsLoaded) return;
    if (sizeMode === 'compact') {
      void applyCompactGeometry();
    } else if (widgetForm === 'drawer') {
      preExpandBoundsRef.current = null;
      movedWhileExpandedRef.current = true;
      void alignDrawerWindow(drawerSide);
    } else {
      const dims = WIDGET_EXPANDED_WINDOW;
      void (async () => {
        const bounds = await getScreenBounds();
        if (!bounds) {
          await getCurrentWindow().setSize(new LogicalSize(dims.width, dims.height));
          return;
        }
        const pos = await getCurrentWindow().outerPosition();
        const next = clampPosition(
          { x: pos.x / bounds.scale, y: pos.y / bounds.scale },
          dims.width,
          dims.height,
          bounds,
          8,
        );
        await commitWidgetBounds(next.x, next.y, dims.width, dims.height, bounds, false);
      })().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settingsLoaded]);

  // ─── 精工球 ↔ 番茄动态胶囊同侧对称零闪现变形 ───
  useEffect(() => {
    if (!settingsLoaded) return;
    const prev = prevCompactPomoRef.current;
    prevCompactPomoRef.current = hasActivePomo;
    if (prev === hasActivePomo) return;
    if (sizeMode !== 'compact' || widgetForm !== 'bubble') return;

    (async () => {
      const useVeil = !transitioningRef.current;
      if (useVeil) {
        transitioningRef.current = true;
        setTransitioning(true);
        await waitAnimationFrame();
      }
      try {
        const win = getCurrentWindow();
        const bounds = await getScreenBounds();
        const prevDims = getCompactWindowDims('bubble', drawerHandleStyle, bubbleSize, prev);
        const nextDims = getCompactWindowDims('bubble', drawerHandleStyle, bubbleSize, hasActivePomo);
        if (bounds) {
          const { scale: s } = bounds;
          const pos = await win.outerPosition();
          const { pos: target } = computePillPosition(
            { x: pos.x / s, y: pos.y / s },
            prevDims.width,
            prevDims.height,
            nextDims.width,
            nextDims.height,
            bounds,
            8,
          );
          await commitWidgetBounds(target.x, target.y, nextDims.width, nextDims.height, bounds, true);
        } else {
          await win.setSize(new LogicalSize(nextDims.width, nextDims.height));
        }
        if (useVeil) {
          await waitAnimationFrame();
        }
      } catch {
        /* ignore */
      } finally {
        if (useVeil) {
          setTransitioning(false);
          transitioningRef.current = false;
        }
      }
    })();
  }, [
    hasActivePomo,
    settingsLoaded,
    sizeMode,
    widgetForm,
    drawerHandleStyle,
    bubbleSize,
    commitWidgetBounds,
    getCompactWindowDims,
  ]);

  // ─── 边缘吸附与位置持久化（覆盖紧凑态与展开态抽屉左右换边吸附） ───
  const snapToEdge = useCallback(async () => {
    try {
      const bounds = await getScreenBounds();
      if (!bounds) return;
      const win = getCurrentWindow();
      const { scale: s } = bounds;
      const pos = await win.outerPosition();
      const logicalPos = { x: pos.x / s, y: pos.y / s };
      const { sizeMode: sm, widgetForm: wf, drawerHandleStyle: hs, bubbleSize: bs, hasActivePomo: ap } =
        stateRef.current;

      // 侧边抽屉无论紧凑拉手态还是展开抽屉态，松手均自动判定屏幕中线左右侧并贴边吸附
      if (wf === 'drawer') {
        const dims =
          sm === 'compact'
            ? getCompactWindowDims('drawer', hs, bs, ap)
            : WIDGET_DRAWER_EXPANDED_WINDOW;
        const midX = (bounds.left + bounds.right) / 2;
        const nextSide: DrawerSide = logicalPos.x + dims.width / 2 < midX ? 'left' : 'right';
        if (nextSide !== stateRef.current.drawerSide) {
          stateRef.current.drawerSide = nextSide;
          setDrawerSide(nextSide);
          getRepositories().settings.set('widget_drawer_side', nextSide).catch(() => {});
          emit('widget-drawer-side-changed', nextSide).catch(() => {});
        }
        const target =
          sm === 'compact'
            ? computeDrawerHandlePosition(
                logicalPos.y + dims.height / 2,
                dims.width,
                dims.height,
                nextSide,
                bounds,
              )
            : computeDrawerExpandedPosition(
                logicalPos,
                dims.height,
                dims.width,
                dims.height,
                nextSide,
                bounds,
                8,
              );
        await commitWidgetBounds(target.x, target.y, dims.width, dims.height, bounds, true);
        return;
      }

      const dims =
        sm === 'compact'
          ? getCompactWindowDims(wf, hs, bs, ap)
          : WIDGET_EXPANDED_WINDOW;
      const midY = (bounds.top + bounds.bottom) / 2;
      setTickerExpandDir(logicalPos.y + dims.height / 2 < midY ? 'down' : 'up');
      const next = snapPosition(logicalPos, dims.width, dims.height, bounds, 30, 8);
      if (next.x !== logicalPos.x || next.y !== logicalPos.y) {
        await commitWidgetBounds(next.x, next.y, dims.width, dims.height, bounds, true);
      }
    } catch {
      /* ignore */
    }
  }, [commitWidgetBounds, getCompactWindowDims]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const win = getCurrentWindow();
    win
      .onMoved((event) => {
        const isProgrammatic = transitioningRef.current || Date.now() < ignoreMovedUntilRef.current;
        if (!isProgrammatic) {
          // 长距离慢速拖动期间持续续期 draggingRef 兜底计时，避免拖到一半提前释放
          if (draggingRef.current) {
            scheduleDragSafetyReset();
          }
          // 展开态期间窗口被用户拖动 → 立即作废旧的 preExpandBounds，确保收起时停留在新位置
          if (stateRef.current.sizeMode === 'normal') {
            movedWhileExpandedRef.current = true;
            preExpandBoundsRef.current = null;
            shouldSnapRef.current = true;
          }
        }
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          markDragEnded();
          if (transitioningRef.current || Date.now() < ignoreMovedUntilRef.current) return;
          hasSavedPosRef.current = true;
          getRepositories().settings.set('widget_x', String(Math.round(event.payload.x))).catch(() => {});
          getRepositories().settings.set('widget_y', String(Math.round(event.payload.y))).catch(() => {});
          if (shouldSnapRef.current) {
            shouldSnapRef.current = false;
            void snapToEdge();
          }
        }, 280);
      })
      .then((u) => {
        if (cancelled) {
          u();
          return;
        }
        unlisten = u;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
      if (timer) clearTimeout(timer);
    };
  }, [markDragEnded, scheduleDragSafetyReset, snapToEdge]);

  // ─── 单步零闪现原子展开 & 收起 ───
  const expandToNormal = useCallback(
    async (options?: { byHover?: boolean }) => {
      if (stateRef.current.sizeMode !== 'compact' || transitioningRef.current) return;
      transitioningRef.current = true;
      clearHoverLeaveTimer();
      openedByHoverRef.current = Boolean(options?.byHover);
      movedWhileExpandedRef.current = false;

      const win = getCurrentWindow();
      const {
        widgetForm: wf,
        drawerHandleStyle: hs,
        drawerSide: side,
        bubbleSize: bs,
        hasActivePomo: ap,
      } = stateRef.current;
      const compactDims = getCompactWindowDims(wf, hs, bs, ap);
      const expandedDims = wf === 'drawer' ? WIDGET_DRAWER_EXPANDED_WINDOW : WIDGET_EXPANDED_WINDOW;

      try {
        const pos = await win.outerPosition();
        preExpandBoundsRef.current = {
          x: pos.x,
          y: pos.y,
          width: compactDims.width,
          height: compactDims.height,
        };
        const bounds = await getScreenBounds();

        // 1. 先切到 1 帧纯透明遮幕，让悬浮球/拉手在原地干脆消失（杜绝新坐标上闪现旧悬浮球）
        setTransitioning(true);
        await waitAnimationFrame();

        // 2. 在窗口完全透明时通过 Win32 SetWindowPos 单次原子更新坐标与尺寸
        if (bounds) {
          const { scale: s } = bounds;
          const logicalPos = { x: pos.x / s, y: pos.y / s };
          if (wf === 'drawer') {
            const target = computeDrawerExpandedPosition(
              logicalPos,
              compactDims.height,
              expandedDims.width,
              expandedDims.height,
              side,
              bounds,
              8,
            );
            setExpandOrigin(side === 'right' ? 'top right' : 'top left');
            await commitWidgetBounds(
              target.x,
              target.y,
              expandedDims.width,
              expandedDims.height,
              bounds,
              false,
            );
          } else {
            const { pos: target, origin } = computeExpandedPosition(
              logicalPos,
              compactDims.width,
              compactDims.height,
              expandedDims.width,
              expandedDims.height,
              bounds,
              8,
            );
            setExpandOrigin(origin);
            await commitWidgetBounds(
              target.x,
              target.y,
              expandedDims.width,
              expandedDims.height,
              bounds,
              false,
            );
          }
        } else {
          await win.setSize(new LogicalSize(expandedDims.width, expandedDims.height));
        }

        await waitAnimationFrame();
        // 3. 视口就绪后正式渲染展开面板并撤掉透明遮幕
        setSizeMode('normal');
        setTransitioning(false);
        // 单击展开主动获取窗口焦点（支持 Esc/快捷键与点击外部失焦收起）；
        // 悬停预览不强抢前台应用输入焦点，由鼠标移出 + OS 物理光标看门狗自然控制折叠
        if (!options?.byHover) {
          await win.setFocus().catch(() => {});
        }
      } catch {
        setSizeMode('normal');
        setTransitioning(false);
      } finally {
        transitioningRef.current = false;
        ignoreMovedUntilRef.current = Date.now() + 220;
      }
      getRepositories().settings.set('widget_size', 'normal').catch(() => {});
    },
    [clearHoverLeaveTimer, commitWidgetBounds, getCompactWindowDims],
  );

  const collapseToCompact = useCallback(async () => {
    if (stateRef.current.sizeMode !== 'normal' || transitioningRef.current) return;
    transitioningRef.current = true;
    clearHoverLeaveTimer();
    openedByHoverRef.current = false;
    setContextMenu(null);
    setKbIndex(-1);
    // 收起后 700ms 内抑制抽屉柄 hover 触发，避免点 X 关闭时鼠标正好落在贴边拉手上导致瞬间重弹
    setSuppressHoverUntil(Date.now() + 700);

    const win = getCurrentWindow();
    const {
      widgetForm: wf,
      drawerHandleStyle: hs,
      drawerSide: side,
      bubbleSize: bs,
      hasActivePomo: ap,
    } = stateRef.current;
    const compactDims = getCompactWindowDims(wf, hs, bs, ap);
    const expandedDims = wf === 'drawer' ? WIDGET_DRAWER_EXPANDED_WINDOW : WIDGET_EXPANDED_WINDOW;

    try {
      const currentPos = await win.outerPosition();
      const bounds = await getScreenBounds();

      // 计算目标紧凑态物理位置：若展开后被用户拖动过，以当前新位置为准（绝不弹回旧位置！）
      let targetLogical: { x: number; y: number } | null = null;
      let nextSide: DrawerSide = side;
      if (bounds) {
        const { scale: s } = bounds;
        if (movedWhileExpandedRef.current || !preExpandBoundsRef.current) {
          const curLogical = { x: currentPos.x / s, y: currentPos.y / s };
          if (wf === 'drawer') {
            const midX = (bounds.left + bounds.right) / 2;
            nextSide = curLogical.x + expandedDims.width / 2 < midX ? 'left' : 'right';
            if (nextSide !== side) {
              stateRef.current.drawerSide = nextSide;
              setDrawerSide(nextSide);
              getRepositories().settings.set('widget_drawer_side', nextSide).catch(() => {});
              emit('widget-drawer-side-changed', nextSide).catch(() => {});
            }
            targetLogical = computeDrawerHandlePosition(
              curLogical.y + expandedDims.height / 2,
              compactDims.width,
              compactDims.height,
              nextSide,
              bounds,
            );
          } else {
            const midX = (bounds.left + bounds.right) / 2;
            const midY = (bounds.top + bounds.bottom) / 2;
            const cx = curLogical.x + expandedDims.width / 2;
            const cy = curLogical.y + expandedDims.height / 2;
            const rx = cx >= midX ? curLogical.x + expandedDims.width - compactDims.width : curLogical.x;
            const ry = cy >= midY ? curLogical.y + expandedDims.height - compactDims.height : curLogical.y;
            targetLogical = clampPosition({ x: rx, y: ry }, compactDims.width, compactDims.height, bounds, 8);
          }
        } else {
          const saved = preExpandBoundsRef.current;
          const savedLogical = { x: saved.x / s, y: saved.y / s };
          if (wf === 'drawer') {
            targetLogical = computeDrawerHandlePosition(
              savedLogical.y + saved.height / 2,
              compactDims.width,
              compactDims.height,
              side,
              bounds,
            );
          } else if (saved.width !== compactDims.width || saved.height !== compactDims.height) {
            // 展开期间启停番茄钟（胶囊↔圆球）或调了悬浮球尺寸：保持同侧边缘对齐与垂直居中，绝不悬空漂移
            const { pos: aligned } = computePillPosition(
              savedLogical,
              saved.width,
              saved.height,
              compactDims.width,
              compactDims.height,
              bounds,
              8,
            );
            targetLogical = aligned;
          } else {
            targetLogical = clampPosition(savedLogical, compactDims.width, compactDims.height, bounds, 8);
          }
        }
      }

      preExpandBoundsRef.current = null;
      movedWhileExpandedRef.current = false;

      // 1. 先切透明遮幕（杜绝悬浮球在大窗口左上角闪现一帧）
      setTransitioning(true);
      await waitAnimationFrame();

      // 2. 透明状态下原子缩回目标尺寸与位置
      if (bounds && targetLogical) {
        await commitWidgetBounds(
          targetLogical.x,
          targetLogical.y,
          compactDims.width,
          compactDims.height,
          bounds,
          true,
        );
      } else {
        await win.setSize(new LogicalSize(compactDims.width, compactDims.height));
      }

      await waitAnimationFrame();
      // 3. 窗口已稳定落在最终停靠位，再渲染紧凑态
      setSizeMode('compact');
      setTransitioning(false);
    } catch {
      setSizeMode('compact');
      setTransitioning(false);
    } finally {
      transitioningRef.current = false;
      ignoreMovedUntilRef.current = Date.now() + 220;
    }
    getRepositories().settings.set('widget_size', 'compact').catch(() => {});
  }, [clearHoverLeaveTimer, commitWidgetBounds, getCompactWindowDims]);

  // ─── 失焦自动收起（已 Pin 钉住时不收回） ───
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    const win = getCurrentWindow();
    win
      .onFocusChanged(async ({ payload: focused }) => {
        if (
          cancelled ||
          focused ||
          stateRef.current.sizeMode !== 'normal' ||
          stateRef.current.pinned ||
          transitioningRef.current ||
          draggingRef.current
        ) {
          return;
        }
        await collapseToCompact();
      })
      .then((u) => {
        if (cancelled) u();
        else unlisten = u;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [collapseToCompact]);

  // ─── 拖动释放兜底监听（防止任何异常释放导致 draggingRef 残留） ───
  useEffect(() => {
    if (sizeMode === 'compact') return;
    const onRelease = () => {
      markDragEnded();
    };
    window.addEventListener('mouseup', onRelease);
    window.addEventListener('pointerup', onRelease);
    window.addEventListener('blur', onRelease);
    return () => {
      window.removeEventListener('mouseup', onRelease);
      window.removeEventListener('pointerup', onRelease);
      window.removeEventListener('blur', onRelease);
    };
  }, [sizeMode, markDragEnded]);

  // ─── 收到 widget-shown / widget-visibility-changed：显隐交接与零闪现复位 ───
  useEffect(() => {
    let cancelled = false;
    const unlisteners: (() => void)[] = [];
    const reg = async <T,>(name: string, cb: (payload: T) => void) => {
      try {
        const u = await listen<T>(name, (ev) => {
          if (!cancelled) cb(ev.payload);
        });
        if (cancelled) u();
        else unlisteners.push(u);
      } catch {
        /* ignore */
      }
    };

    void reg('widget-shown', () => {
      invalidateTasks(queryClient);
      emit('pomodoro-request-state').catch(() => {});
      if (stateRef.current.sizeMode === 'normal') {
        if (!stateRef.current.pinned) {
          void collapseToCompact();
        } else {
          const dims =
            stateRef.current.widgetForm === 'drawer'
              ? WIDGET_DRAWER_EXPANDED_WINDOW
              : WIDGET_EXPANDED_WINDOW;
          void clampInScreen(dims.width, dims.height);
        }
      } else {
        void applyCompactGeometry();
      }
    });

    // 主窗恢复将未钉住的悬浮窗隐藏时，趁隐藏期直接折回紧凑态，下次最小化到托盘出场零展开闪现
    void reg<boolean>('widget-visibility-changed', (visible) => {
      if (visible === false && stateRef.current.sizeMode === 'normal' && !stateRef.current.pinned) {
        void collapseToCompact();
      }
    });

    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, [applyCompactGeometry, clampInScreen, collapseToCompact, queryClient]);

  // ─── 数据查询：独立计数口径查询 + 当前 Tab 列表查询 + 标签（供 NLP 匹配） ───
  const tabFilters = useMemo(
    () => buildWidgetTabFilters(activeTab, today, yesterday),
    [activeTab, today, yesterday],
  );
  const badgeFilters = useMemo(
    () => buildWidgetTabFilters(badgeSource, today, yesterday),
    [badgeSource, today, yesterday],
  );

  const {
    data: tabTasks,
    isLoading: isTabLoading,
    isError: isTabError,
  } = useQuery({
    queryKey: queryKeys.tasks.list(tabFilters),
    queryFn: async () => {
      const repos = getRepositories();
      if (tabFilters.is_completed === undefined) {
        const raw = await repos.tasks.list({ ...tabFilters, include_children: true });
        return nestChildren(raw);
      }
      const raw = await repos.tasks.list(tabFilters);
      const roots = raw.filter((t) => !t.parent_task_id);
      const withSubs = roots.filter((t) => (t.children_count ?? 0) > 0 && !t.children?.length);
      if (withSubs.length === 0 || typeof repos.tasks.get !== 'function') {
        return roots;
      }
      const details = await Promise.all(
        withSubs.map((t) => repos.tasks.get(t.id).catch(() => null)),
      );
      const childMap = new Map<string, Task[]>();
      for (const detail of details) {
        if (detail?.task) childMap.set(detail.task.id, detail.children);
      }
      return roots.map((t) => (childMap.has(t.id) ? { ...t, children: childMap.get(t.id) } : t));
    },
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  const { data: badgeTasks, isLoading: isBadgeLoading } = useQuery({
    queryKey: queryKeys.tasks.list(badgeFilters),
    queryFn: () => getRepositories().tasks.list(badgeFilters),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
    enabled: badgeSource !== activeTab,
  });

  const { data: tags = [] } = useQuery({
    queryKey: queryKeys.tags.all,
    queryFn: () => getRepositories().tags.list(),
    staleTime: 60_000,
  });

  const effectiveBadgeTasks = useMemo(
    () => (badgeSource === activeTab ? tabTasks ?? [] : badgeTasks ?? []),
    [badgeSource, activeTab, tabTasks, badgeTasks],
  );

  const badgeCount = useMemo(() => countWidgetPending(effectiveBadgeTasks), [effectiveBadgeTasks]);
  const badgeOverdueCount = useMemo(
    () => countWidgetOverdue(effectiveBadgeTasks),
    [effectiveBadgeTasks],
  );
  const drawerTicks = useMemo(() => buildDrawerTicks(effectiveBadgeTasks, 5), [effectiveBadgeTasks]);
  const focusTickerTask = useMemo(
    () => pickFocusTickerTask(effectiveBadgeTasks),
    [effectiveBadgeTasks],
  );
  const summaryText = useMemo(
    () => getBadgeSummaryText(badgeSource, badgeCount, badgeOverdueCount),
    [badgeSource, badgeCount, badgeOverdueCount],
  );

  // ─── 本地刚勾选完成的任务（划线置底，切 Tab 自动归零） ───
  const [locallyCompletedState, setLocallyCompletedState] = useState<{
    tab: WidgetTabKey;
    items: Task[];
  }>({ tab: 'myday', items: [] });

  const locallyCompleted = useMemo(
    () => (locallyCompletedState.tab === activeTab ? locallyCompletedState.items : []),
    [locallyCompletedState, activeTab],
  );

  const visibleTasks = useMemo(() => {
    const base = filterWidgetVisibleTasks(tabTasks ?? []);
    const ids = new Set(base.map((t) => t.id));
    const merged =
      locallyCompleted.length === 0
        ? base
        : [...base, ...locallyCompleted.filter((t) => !ids.has(t.id))];
    return sortWidgetTasks(merged);
  }, [tabTasks, locallyCompleted]);

  const tabOverdueCount = useMemo(() => countWidgetOverdue(tabTasks ?? []), [tabTasks]);

  // ─── Mutations ───
  const createTaskMutation = useMutation({
    mutationFn: async ({
      input,
      reminderOffset,
    }: {
      input: CreateTaskInput;
      reminderOffset?: string;
    }) => {
      const repos = getRepositories();
      const task = await repos.tasks.create(input);
      if (reminderOffset && task?.id && repos.reminders?.create) {
        await repos.reminders.create({
          taskId: task.id,
          offset: reminderOffset,
          dueDate: input.due_date,
        });
      }
      return task;
    },
    onSuccess: () => {
      invalidateTasks(queryClient);
    },
  });

  const updateTaskMutation = useMutation({
    mutationFn: (input: { id: string; is_completed: boolean }) =>
      getRepositories().tasks.update({ id: input.id, is_completed: input.is_completed }),
    onSuccess: () => {
      invalidateTasks(queryClient);
    },
  });

  const handleCheck = useCallback(
    (task: Task) => {
      // 仅展开列表勾选时保留划线置底，避免紧凑聚焦条（可能与当前 Tab 口径不同）跨 Tab 污染列表
      if (stateRef.current.sizeMode === 'normal') {
        if (!task.is_completed) {
          setLocallyCompletedState((prev) => ({
            tab: activeTab,
            items: [
              ...(prev.tab === activeTab ? prev.items : []),
              { ...task, is_completed: true },
            ],
          }));
        } else {
          setLocallyCompletedState((prev) => ({
            tab: activeTab,
            items: (prev.tab === activeTab ? prev.items : []).filter((t) => t.id !== task.id),
          }));
        }
      }
      updateTaskMutation.mutate({ id: task.id, is_completed: !task.is_completed });
    },
    [activeTab, updateTaskMutation],
  );

  const handleQuickSubmit = useCallback(
    (
      input: CreateTaskInput,
      meta: { redirectedFromOverdue: boolean; reminderOffset?: string },
    ) => {
      createTaskMutation.mutate({ input, reminderOffset: meta.reminderOffset });
      if (meta.redirectedFromOverdue) {
        setActiveTab('today');
        getRepositories().settings.set('widget_active_tab', 'today').catch(() => {});
        showQuickFeedback('已创建到「今天」并自动切换视图');
      }
    },
    [createTaskMutation, showQuickFeedback],
  );

  const handleSwitchTab = useCallback((nextTab: WidgetTabKey) => {
    setActiveTab(nextTab);
    setKbIndex(-1);
    getRepositories().settings.set('widget_active_tab', nextTab).catch(() => {});
  }, []);

  const handleTogglePin = useCallback(() => {
    setPinned((prev) => {
      const next = !prev;
      if (next) clearHoverLeaveTimer();
      getRepositories().settings.set('widget_pinned', next ? '1' : '0').catch(() => {});
      emit('widget-pinned-changed', next).catch(() => {});
      return next;
    });
  }, [clearHoverLeaveTimer]);

  const handleToggleOpacity = useCallback(() => {
    setTranslucent((prev) => {
      const next = !prev;
      getRepositories().settings.set('widget_opacity', next ? '88' : '100').catch(() => {});
      return next;
    });
  }, []);

  const handlePomodoroControl = useCallback(
    (action: 'pause' | 'resume' | 'reset' | 'skip' | 'stop') => {
      emit('pomodoro-control', { action }).catch(() => {});
    },
    [],
  );

  const handleStartTaskPomodoro = useCallback(
    (task: Task) => {
      emit('pomodoro-control', { action: 'start', taskId: task.id, taskTitle: task.title }).catch(
        () => {},
      );
      showQuickFeedback(`已启动专注：「${task.title}」`);
    },
    [showQuickFeedback],
  );

  const handlePinTaskNote = useCallback(
    async (task: Task) => {
      try {
        await getRepositories().taskNotes.open(task.id);
        invalidateTaskNotes(queryClient);
        showQuickFeedback(`已固定为桌面便签：「${task.title}」`);
      } catch (e) {
        showQuickFeedback(String(e));
      }
    },
    [queryClient, showQuickFeedback],
  );

  const handleOpenTaskInMain = useCallback((task: Task) => {
    getRepositories().platform.showMainFromWidget(task.id).catch(() => {});
  }, []);

  const handleEnterFullscreen = useCallback(() => {
    getRepositories().platform.enterPomodoroFullscreen().catch(() => {});
  }, []);

  const safeKbIndex = kbIndex >= 0 && kbIndex < visibleTasks.length ? kbIndex : -1;

  // ─── 展开态键盘导航（Esc / ↑↓ / Space / Enter / /） ───
  useEffect(() => {
    if (sizeMode !== 'normal') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target;
      const inInput = Boolean(target instanceof Element && target.closest('input, textarea'));

      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (inInput) {
          inputRef.current?.blur();
          return;
        }
        if (!stateRef.current.pinned) {
          void collapseToCompact();
        }
        return;
      }

      if (inInput) return;

      if (e.key === '/') {
        e.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (e.key === 'ArrowDown' && visibleTasks.length > 0) {
        e.preventDefault();
        setKbIndex((prev) => (prev < 0 || prev >= visibleTasks.length - 1 ? 0 : prev + 1));
        return;
      }
      if (e.key === 'ArrowUp' && visibleTasks.length > 0) {
        e.preventDefault();
        setKbIndex((prev) => (prev <= 0 || prev >= visibleTasks.length ? visibleTasks.length - 1 : prev - 1));
        return;
      }
      if (e.key === ' ' && safeKbIndex >= 0 && visibleTasks[safeKbIndex]) {
        e.preventDefault();
        handleCheck(visibleTasks[safeKbIndex]);
        return;
      }
      if (e.key === 'Enter' && safeKbIndex >= 0 && visibleTasks[safeKbIndex]) {
        e.preventDefault();
        handleOpenTaskInMain(visibleTasks[safeKbIndex]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sizeMode, contextMenu, visibleTasks, safeKbIndex, collapseToCompact, handleCheck, handleOpenTaskInMain]);

  // ─── 展开态右键菜单：外点关闭 + 防溢出位置校正 ───
  useEffect(() => {
    if (!contextMenu) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
      }
    };
    document.addEventListener('mousedown', close, true);
    return () => document.removeEventListener('mousedown', close, true);
  }, [contextMenu]);

  useLayoutEffect(() => {
    if (!contextMenu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 16;
    let { x, y } = contextMenu;
    if (x + rect.width + pad > window.innerWidth) x = Math.max(pad, window.innerWidth - rect.width - pad);
    if (y + rect.height + pad > window.innerHeight) y = Math.max(pad, window.innerHeight - rect.height - pad);
    if (x !== contextMenu.x || y !== contextMenu.y) {
      setContextMenu({ x, y });
    }
  }, [contextMenu]);

  const visual = useMemo(() => {
    if (widgetForm === 'bubble' && bubbleMode === 'gradient') {
      return getGradientWidgetVisual(bubbleColors);
    }
    return getThemeWidgetVisual(theme, resolvedTheme);
  }, [widgetForm, bubbleMode, bubbleColors, theme, resolvedTheme]);

  const isGlass = theme === 'glass';
  const isDrawerExpanded = sizeMode === 'normal' && widgetForm === 'drawer';

  const handleCompactDragStart = useCallback(() => {
    markDragStarted(false);
    getCurrentWindow().startDragging().catch(() => {});
  }, [markDragStarted]);

  const handleCompactContextMenu = useCallback((x: number, y: number) => {
    getRepositories().platform.showWidgetContextMenu(x, y).catch(() => {});
  }, []);

  const handleCompactExpand = useCallback(
    (options?: { byHover?: boolean }) => {
      getRepositories().settings.set('widget_enabled', '1').catch(() => {});
      emit('widget-enabled-changed', true).catch(() => {});
      void expandToNormal(options);
    },
    [expandToNormal],
  );

  // 展开面板标题栏与空白区仅在拖动 >3px 时才触发窗口拖拽（单击绝不误触 startDragging 卡住 draggingRef）
  const handleExpandedBodyMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('button, input, textarea, a, [data-widget-no-drag]')) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let started = false;
    const onMove = (ev: MouseEvent) => {
      if (!started && (Math.abs(ev.clientX - sx) > 3 || Math.abs(ev.clientY - sy) > 3)) {
        started = true;
        cleanup();
        markDragStarted(true);
        getCurrentWindow().startDragging().catch(() => {});
      }
    };
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('blur', cleanup);
  };

  // 悬停打开的抽屉：鼠标离开抽屉/窗口区域 360ms 后自动折叠（已 Pin / 正在输入 / 右键菜单开启时除外）；
  // 真正收起前再用 OS 物理光标位置二次确认，彻底杜绝 Glass/透明窗鼠标静止时的误触发收缩
  const scheduleHoverLeaveCollapse = useCallback(() => {
    if (
      stateRef.current.sizeMode !== 'normal' ||
      stateRef.current.widgetForm !== 'drawer' ||
      stateRef.current.pinned ||
      !openedByHoverRef.current ||
      draggingRef.current ||
      contextMenu ||
      document.activeElement === inputRef.current
    ) {
      return;
    }
    if (hoverLeaveTimerRef.current) return;
    hoverLeaveTimerRef.current = setTimeout(async () => {
      hoverLeaveTimerRef.current = null;
      if (
        stateRef.current.sizeMode !== 'normal' ||
        stateRef.current.widgetForm !== 'drawer' ||
        stateRef.current.pinned ||
        !openedByHoverRef.current ||
        draggingRef.current ||
        document.activeElement === inputRef.current
      ) {
        return;
      }
      const stillInside = await isCursorInsideWidgetWindow();
      if (stillInside === true) {
        // OS 物理光标证明鼠标仍在抽屉内（DOM mouseleave 属透明/backdrop-filter 误报），坚决不收缩
        return;
      }
      await collapseToCompact();
    }, 360);
  }, [collapseToCompact, contextMenu]);

  useEffect(() => {
    if (sizeMode !== 'normal' || widgetForm !== 'drawer') return;
    const onDocEnter = () => clearHoverLeaveTimer();
    const onDocLeave = () => scheduleHoverLeaveCollapse();
    document.documentElement.addEventListener('mouseenter', onDocEnter);
    document.documentElement.addEventListener('mouseleave', onDocLeave);

    // OS 物理光标看门狗（仅悬停打开的抽屉存活期间运行）：
    // - 鼠标静止留在抽屉内 → 始终为 true，绝不误收缩；
    // - 鼠标在过渡帧内滑出或快速划出窗口漏发 mouseleave → 260ms 内检出 false 并平滑折回。
    let checking = false;
    const watchdog = setInterval(() => {
      if (
        checking ||
        transitioningRef.current ||
        draggingRef.current ||
        stateRef.current.pinned ||
        !openedByHoverRef.current ||
        contextMenu ||
        document.activeElement === inputRef.current
      ) {
        return;
      }
      checking = true;
      void isCursorInsideWidgetWindow()
        .then((inside) => {
          if (inside === true) {
            clearHoverLeaveTimer();
          } else if (inside === false) {
            scheduleHoverLeaveCollapse();
          }
        })
        .finally(() => {
          checking = false;
        });
    }, 260);

    return () => {
      clearInterval(watchdog);
      document.documentElement.removeEventListener('mouseenter', onDocEnter);
      document.documentElement.removeEventListener('mouseleave', onDocLeave);
    };
  }, [sizeMode, widgetForm, contextMenu, clearHoverLeaveTimer, scheduleHoverLeaveCollapse]);

  const handleExpandedMouseEnter = () => {
    clearHoverLeaveTimer();
  };

  const handleExpandedMouseLeave = () => {
    scheduleHoverLeaveCollapse();
  };

  // ─── 1 帧纯透明过渡遮幕：窗口原子改尺寸+移位期间不画任何内容，零残影闪现 ───
  if (transitioning) {
    return <div className="h-screen w-screen bg-transparent pointer-events-none select-none" />;
  }

  // ─── 渲染紧凑态（黄金三态） ───
  if (sizeMode === 'compact') {
    const compactLoading = badgeSource === activeTab ? isTabLoading : isBadgeLoading;

    if (widgetForm === 'drawer') {
      return (
        <div
          className="h-screen w-screen bg-transparent select-none overflow-hidden"
          onContextMenu={(e) => e.preventDefault()}
        >
          <WidgetDrawerHandle
            style={drawerHandleStyle}
            side={drawerSide}
            hoverOpen={drawerHoverOpen}
            suppressHoverUntil={suppressHoverUntil}
            visual={visual}
            count={badgeCount}
            overdueCount={badgeOverdueCount}
            ticks={drawerTicks}
            isLoading={compactLoading}
            summaryText={summaryText}
            pomodoro={pomo}
            onExpand={handleCompactExpand}
            onDragStart={handleCompactDragStart}
            onContextMenu={handleCompactContextMenu}
          />
        </div>
      );
    }

    if (widgetForm === 'ticker') {
      return (
        <div
          className="h-screen w-screen bg-transparent select-none flex items-center justify-center overflow-hidden"
          onContextMenu={(e) => e.preventDefault()}
        >
          <WidgetFocusTicker
            visual={visual}
            isGlass={isGlass}
            expandDirection={tickerExpandDir}
            focusTask={focusTickerTask}
            today={today}
            pendingCount={badgeCount}
            overdueCount={badgeOverdueCount}
            isLoading={compactLoading}
            pomodoro={pomo}
            onCheckTask={handleCheck}
            onExpand={() => handleCompactExpand({ byHover: false })}
            onDragStart={handleCompactDragStart}
            onContextMenu={handleCompactContextMenu}
            onPomodoroToggle={() =>
              handlePomodoroControl(pomo?.isRunning ? 'pause' : 'resume')
            }
          />
        </div>
      );
    }

    return (
      <div
        className="h-screen w-screen bg-transparent select-none flex items-center justify-center overflow-hidden"
        onContextMenu={(e) => e.preventDefault()}
      >
        <WidgetBubble
          visual={visual}
          bubbleSize={bubbleSize}
          count={badgeCount}
          overdueCount={badgeOverdueCount}
          isLoading={compactLoading}
          summaryText={summaryText}
          pomodoro={pomo}
          onExpand={() => handleCompactExpand({ byHover: false })}
          onDragStart={handleCompactDragStart}
          onContextMenu={handleCompactContextMenu}
          onPomodoroToggle={() =>
            handlePomodoroControl(pomo?.isRunning ? 'pause' : 'resume')
          }
        />
      </div>
    );
  }

  // ─── 渲染统一精工展开面板（含 18px 透明投影画布） ───
  const outerPadStyle: React.CSSProperties = isDrawerExpanded
    ? {
        paddingTop: WIDGET_WINDOW_PADDING,
        paddingBottom: WIDGET_WINDOW_PADDING,
        paddingLeft: drawerSide === 'left' ? 0 : WIDGET_WINDOW_PADDING,
        paddingRight: drawerSide === 'right' ? 0 : WIDGET_WINDOW_PADDING,
      }
    : { padding: WIDGET_WINDOW_PADDING };

  const cardRadiusClass = isDrawerExpanded
    ? drawerSide === 'right'
      ? 'rounded-l-2xl rounded-r-none border-r-0'
      : 'rounded-r-2xl rounded-l-none border-l-0'
    : 'rounded-2xl';

  return (
    <div
      className="h-screen w-screen bg-transparent select-none box-border relative overflow-hidden"
      style={outerPadStyle}
      onMouseEnter={handleExpandedMouseEnter}
      onMouseLeave={handleExpandedMouseLeave}
      onContextMenu={(e) => {
        e.preventDefault();
        setContextMenu({ x: e.clientX, y: e.clientY });
      }}
    >
      <motion.div
        key="expanded-sheet"
        data-testid="widget-expanded-sheet"
        initial={
          isDrawerExpanded
            ? { opacity: 0.75, x: drawerSide === 'right' ? 20 : -20 }
            : { opacity: 0, scale: 0.95 }
        }
        animate={{ opacity: translucent ? 0.88 : 1, x: 0, scale: 1 }}
        transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
        onMouseDown={handleExpandedBodyMouseDown}
        onFocusCapture={() => {
          // 用户主动聚焦输入框或控件，取消悬停离开定时；聚焦输入框时转为常规焦点收起，输入期间不因鼠标偏移误合
          clearHoverLeaveTimer();
          if (document.activeElement === inputRef.current) {
            openedByHoverRef.current = false;
          }
        }}
        className={cn(
          'h-full w-full flex flex-col overflow-hidden text-[var(--ink-primary)] border border-[var(--line-subtle)]',
          cardRadiusClass,
          isGlass && 'widget-glass-sheet',
        )}
        style={{
          transformOrigin: expandOrigin,
          background: isGlass ? undefined : 'var(--surface-window)',
          boxShadow: 'var(--widget-sheet-shadow), var(--edge-highlight)',
        }}
      >
        {/* 顶栏 */}
        <div className="flex items-center justify-between px-3.5 pt-3 pb-2 flex-shrink-0">
          <div className="flex items-center gap-1.5 flex-1 min-w-0 cursor-grab active:cursor-grabbing">
            <ListChecks size={13} className="text-[var(--accent-ink)] shrink-0" />
            <span className="text-[12px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)] truncate">
              TodoFlow
            </span>
            {pinned && (
              <span className="text-[10px] px-1.5 py-0.5 rounded-full font-medium bg-[var(--accent-soft)] text-[var(--accent-ink)] shrink-0 leading-none">
                常驻
              </span>
            )}
          </div>

          <div className="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              data-testid="widget-pin-btn"
              onClick={handleTogglePin}
              aria-pressed={pinned}
              aria-label={pinned ? '取消钉住常驻' : '钉住常驻悬浮窗'}
              title={pinned ? '取消钉住（失焦后自动收起）' : '钉住常驻（失焦不收回 & 可与主窗共存）'}
              className={cn(
                'w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer',
                pinned
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                  : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
            >
              {pinned ? <PinOff size={11.5} /> : <Pin size={11.5} />}
            </button>
            <button
              type="button"
              data-testid="widget-opacity-btn"
              onClick={handleToggleOpacity}
              aria-pressed={translucent}
              aria-label={translucent ? '恢复不透明' : '轻透明模式'}
              title={translucent ? '恢复 100% 不透明' : '切换 88% 轻透明'}
              className={cn(
                'w-6 h-6 rounded-md flex items-center justify-center transition-colors cursor-pointer',
                translucent
                  ? 'bg-[var(--accent-soft)] text-[var(--accent-ink)]'
                  : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
              )}
            >
              <Droplets size={11.5} />
            </button>
            <button
              type="button"
              onClick={() => getRepositories().platform.showMainFromWidget().catch(() => {})}
              aria-label="打开主界面"
              title="打开主界面"
              className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <ExternalLink size={11.5} />
            </button>
            <button
              type="button"
              data-testid="widget-collapse-btn"
              onClick={collapseToCompact}
              aria-label="收起悬浮窗"
              title="收起 (Esc)"
              className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer"
            >
              <X size={11.5} />
            </button>
          </div>
        </div>

        {/* 交互式番茄专注控制条 */}
        {hasActivePomo && pomo && (
          <WidgetPomodoroBar
            pomodoro={pomo}
            onAction={handlePomodoroControl}
            onFullscreen={handleEnterFullscreen}
          />
        )}

        {/* 标签栏 */}
        <div className="flex items-center gap-1 px-3 pb-2 border-b border-[var(--line-hairline)] flex-shrink-0">
          {WIDGET_TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleSwitchTab(tab.key)}
                className={cn(
                  'px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer flex items-center gap-1',
                  active
                    ? 'bg-[var(--surface-active)] text-[var(--ink-primary)]'
                    : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                )}
              >
                <span>{tab.label}</span>
                {tab.key === 'overdue' && badgeOverdueCount > 0 && (
                  <span className="text-[10px] tabular-nums text-[var(--signal-danger)]">
                    {badgeOverdueCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* 任务列表 */}
        <div className="flex-1 min-h-0 pl-2.5 pr-1 overflow-y-auto scroll-panel py-1.5">
          {isTabLoading ? (
            <div className="h-full flex items-center justify-center">
              <div className="w-4 h-4 border-[1.5px] rounded-full animate-spin border-[var(--line-strong)] border-t-transparent" />
            </div>
          ) : isTabError ? (
            <div className="h-full flex items-center justify-center">
              <p className="text-[11.5px] text-[var(--ink-muted)]">加载失败</p>
            </div>
          ) : visibleTasks.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <p className="text-[11.5px] text-[var(--ink-muted)]">
                {activeTab === 'myday'
                  ? '今天还没有安排'
                  : activeTab === 'overdue'
                    ? '没有逾期的任务'
                    : activeTab === 'today'
                      ? '今天没有待办事项'
                      : '没有待办任务'}
              </p>
            </div>
          ) : (
            <div className="space-y-0.5 pb-1">
              {visibleTasks.map((task, idx) => (
                <WidgetTaskRow
                  key={task.id}
                  task={task}
                  today={today}
                  isPending={
                    updateTaskMutation.isPending &&
                    updateTaskMutation.variables?.id === task.id
                  }
                  isKeyboardActive={safeKbIndex === idx}
                  onToggleComplete={handleCheck}
                  onStartPomodoro={handleStartTaskPomodoro}
                  onPinNote={handlePinTaskNote}
                  onOpenInMain={handleOpenTaskInMain}
                  onHoverFocus={() => setKbIndex(-1)}
                />
              ))}
            </div>
          )}
        </div>

        {/* 逾期摘要条 */}
        {tabOverdueCount > 0 && activeTab !== 'overdue' && (
          <div className="px-3 pb-1 flex-shrink-0">
            <button
              type="button"
              onClick={() => handleSwitchTab('overdue')}
              className="w-full flex items-center justify-center gap-1.5 py-0.5 rounded-md text-[10.5px] text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors tabular-nums cursor-pointer"
            >
              <AlertTriangle size={10} />
              <span>{tabOverdueCount} 项已超期</span>
            </button>
          </div>
        )}

        {/* 底部 NLP 极速快录 */}
        <WidgetQuickAdd
          inputRef={inputRef}
          activeTab={activeTab}
          today={today}
          tags={tags}
          feedbackText={quickFeedback}
          onSubmitTask={handleQuickSubmit}
        />
      </motion.div>

      {/* 展开态右键菜单 */}
      {contextMenu && (
        <div
          ref={menuRef}
          data-testid="widget-expanded-context-menu"
          className="fixed z-50 popover-surface border border-[var(--line-subtle)] rounded-xl py-1"
          style={{
            left: contextMenu.x,
            top: contextMenu.y,
            minWidth: 168,
            boxShadow: 'var(--widget-sheet-shadow)',
          }}
        >
          {widgetForm === 'drawer' && (
            <button
              type="button"
              onClick={() => {
                const nextSide: DrawerSide = drawerSide === 'left' ? 'right' : 'left';
                void dockDrawerToSide(nextSide, { veil: true });
                emit('widget-drawer-side-changed', nextSide).catch(() => {});
                setContextMenu(null);
              }}
              className="w-full flex items-center gap-2 px-3 py-1.5 text-[11.5px] hover:bg-[var(--surface-hover)] transition-colors text-[var(--ink-primary)] cursor-pointer"
            >
              <ArrowLeftRight size={12} className="text-[var(--ink-tertiary)]" />
              <span>{drawerSide === 'left' ? '停靠到右屏边' : '停靠到左屏边'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              handleTogglePin();
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-[11.5px] hover:bg-[var(--surface-hover)] transition-colors text-[var(--ink-primary)] cursor-pointer"
          >
            {pinned ? <PinOff size={12} className="text-[var(--accent-ink)]" /> : <Pin size={12} className="text-[var(--ink-tertiary)]" />}
            <span>{pinned ? '取消钉住常驻' : '钉住常驻悬浮窗'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              handleToggleOpacity();
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-[11.5px] hover:bg-[var(--surface-hover)] transition-colors text-[var(--ink-primary)] cursor-pointer"
          >
            <Droplets size={12} className="text-[var(--ink-tertiary)]" />
            <span>{translucent ? '恢复 100% 不透明' : '轻透明模式 (88%)'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              getRepositories().platform.showMainFromWidget().catch(() => {});
              setContextMenu(null);
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-[11.5px] hover:bg-[var(--surface-hover)] transition-colors text-[var(--ink-primary)] cursor-pointer"
          >
            <ExternalLink size={12} className="text-[var(--ink-tertiary)]" />
            <span>打开主界面</span>
          </button>
          <div className="border-t border-[var(--line-hairline)] my-1" />
          <button
            type="button"
            onClick={() => {
              getRepositories().settings.set('widget_enabled', '0').catch(() => {});
              emit('widget-enabled-changed', false).catch(() => {});
              emit('widget-visibility-changed', false).catch(() => {});
              setContextMenu(null);
              getCurrentWindow().hide().catch(() => {});
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-[11.5px] hover:bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] transition-colors cursor-pointer"
          >
            <X size={12} />
            <span>不再显示悬浮窗</span>
          </button>
        </div>
      )}
    </div>
  );
}
