import { useEffect, useState, useMemo, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { listen, emit } from '@tauri-apps/api/event';
import { getCurrentWindow, LogicalSize, PhysicalPosition, currentMonitor, availableMonitors } from '@tauri-apps/api/window';
import { motion } from 'motion/react';
import { getRepositories } from '../domain/repositories/current';
import type { Task } from '../domain/models/task';
import { clampPosition, snapPosition } from '../lib/windowGeometry';
import { queryKeys, invalidateTasks } from '../lib/queryKeys';
import { todayISO, isOverdue, subDays } from '../lib/date';
import {
  DEFAULT_BUBBLE_COLORS,
  DEFAULT_BUBBLE_SIZE,
  clampBubbleSize,
  getBubbleFontSize,
  getBubbleWindowSize,
  parseBubbleColors,
  parseBubbleSize,
  type BubbleColors,
} from '../lib/bubble';
import { cn } from '../lib/cn';
import { ListChecks, X, Check, Plus, AlertTriangle, ExternalLink } from 'lucide-react';


type TabKey = 'myday' | 'overdue' | 'today' | 'all';

const TABS: { key: TabKey; label: string }[] = [
  { key: 'myday', label: '我的一天' },
  { key: 'overdue', label: '逾期' },
  { key: 'today', label: '今天' },
  { key: 'all', label: '未完成' },
];

const VALID_THEMES = ['light', 'dark', 'system', 'glass', 'warm', 'lumina'] as const;
type Theme = typeof VALID_THEMES[number];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function getResolvedTheme(t: Theme): 'light' | 'dark' {
  if (t === 'system') return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  if (t === 'glass' || t === 'warm') return 'dark';
  if (t === 'lumina') return 'light';
  return t;
}

async function getScreenBounds() {
  let mon = await currentMonitor();
  if (!mon) {
    const win = getCurrentWindow();
    const pos = await win.outerPosition();
    const monitors = await availableMonitors();
    mon = monitors.find(m =>
      pos.x >= m.position.x && pos.x < m.position.x + m.size.width &&
      pos.y >= m.position.y && pos.y < m.position.y + m.size.height
    ) || monitors[0] || null;
  }
  if (!mon) return null;
  const s = mon.scaleFactor;
  return {
    left: mon.position.x / s, top: mon.position.y / s,
    right: (mon.position.x + mon.size.width) / s,
    bottom: (mon.position.y + mon.size.height) / s,
    scale: s,
  };
}

async function clampInScreen(winW: number, winH: number) {
  try {
    const bounds = await getScreenBounds();
    if (!bounds) return;
    const win = getCurrentWindow();
    const { scale: s } = bounds;
    const pos = await win.outerPosition();
    const logicalPos = { x: pos.x / s, y: pos.y / s };
    const next = clampPosition(logicalPos, winW, winH, bounds, 8);
    if (next.x !== logicalPos.x || next.y !== logicalPos.y) {
      await win.setPosition(new PhysicalPosition(Math.round(next.x * s), Math.round(next.y * s)));
    }
  } catch { /* ignore */ }
}

export function WidgetPage() {
  const today = todayISO();
  const yesterday = subDays(new Date(), 1).toISOString().split('T')[0];
  const queryClient = useQueryClient();
  const [theme, setTheme] = useState<Theme>('system');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(
    window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  );

  const [bubbleColors, setBubbleColors] = useState<BubbleColors>(DEFAULT_BUBBLE_COLORS);
  const [bubbleSize, setBubbleSize] = useState<number>(DEFAULT_BUBBLE_SIZE);
  const [bubbleSizeLoaded, setBubbleSizeLoaded] = useState(false);
  const bubbleWindowSizeRef = useRef<number>(getBubbleWindowSize(DEFAULT_BUBBLE_SIZE));

  // Block browser shortcuts (Ctrl+P / Ctrl+Shift+P = print)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  useEffect(() => {
    getRepositories().settings.get('widget_bubble_color').then((raw) => {
      setBubbleColors(parseBubbleColors(raw));
    }).catch(() => {});
    getRepositories().settings.get('widget_bubble_size').then((raw) => {
      const next = parseBubbleSize(raw);
      bubbleWindowSizeRef.current = getBubbleWindowSize(next);
      setBubbleSize(next);
      setBubbleSizeLoaded(true);
    }).catch(() => { setBubbleSizeLoaded(true); });
  }, []);

  useEffect(() => {
    getRepositories().settings.get('theme').then((saved) => {
      if (saved && (VALID_THEMES as readonly string[]).includes(saved)) {
        const t = saved as Theme;
        setTheme(t);
        setResolvedTheme(getResolvedTheme(t));
      }
    });
  }, []);

  // Apply theme classes to document.documentElement (widget runs in separate WebView)
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('dark', resolvedTheme === 'dark');
    root.classList.toggle('glass', theme === 'glass');
    root.classList.toggle('warm', theme === 'warm');
    root.classList.toggle('lumina', theme === 'lumina');

    if (theme === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      const handler = (e: MediaQueryListEvent) => {
        setResolvedTheme(e.matches ? 'dark' : 'light');
      };
      mq.addEventListener('change', handler);
      return () => mq.removeEventListener('change', handler);
    }
  }, [resolvedTheme, theme]);

  // Listen for theme changes from main window (cross-WebView sync)
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen<{ theme: string }>('theme-changed', (event) => {
      if (cancelled) return;
      const newTheme = event.payload.theme;
      if (newTheme && (VALID_THEMES as readonly string[]).includes(newTheme)) {
        const t = newTheme as Theme;
        setTheme(t);
        setResolvedTheme(getResolvedTheme(t));
      }
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlisten = u;
    }).catch(() => {});
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  // Pomodoro state sync from main window
  interface WidgetPomodoro { mode: string; minutes: number; seconds: number; isRunning: boolean; taskTitle: string; sessionStartTime: string | null; sessionsInCycle: number; config: { focusMinutes: number; sessionsUntilLongBreak: number }; }
  const [pomo, setPomo] = useState<WidgetPomodoro | null>(null);
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen<WidgetPomodoro>('pomodoro-state', (event) => {
      if (cancelled) return;
      setPomo(event.payload);
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlisten = u;
    }).catch(() => {});
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  // Listen for bubble color changes from settings (cross-WebView sync)
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen<BubbleColors>('bubble-color-changed', (event) => {
      if (cancelled) return;
      const c = event.payload;
      if (c && c.from && c.via && c.to) setBubbleColors(c);
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlisten = u;
    }).catch(() => {});
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  const createTaskMutation = useMutation({
    mutationFn: (input: { title: string; due_date?: string; my_day_date?: string }) =>
      getRepositories().tasks.create({ title: input.title, due_date: input.due_date, my_day_date: input.my_day_date }),
    onSuccess: () => { invalidateTasks(queryClient); },
  });
  const updateTaskMutation = useMutation({
    mutationFn: (input: { id: string; is_completed: boolean }) =>
      getRepositories().tasks.update({ id: input.id, is_completed: input.is_completed }),
    onSuccess: () => { invalidateTasks(queryClient); },
  });

  const [activeTab, setActiveTab] = useState<TabKey>('today');
  const [sizeMode, setSizeMode] = useState<'compact' | 'normal'>('compact');
  const sizeModeRef = useRef<'compact' | 'normal'>('compact');
  const [sizeLoaded, setSizeLoaded] = useState(false);

  useEffect(() => {
    sizeModeRef.current = sizeMode;
  }, [sizeMode]);
  const [inputValue, setInputValue] = useState('');
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!contextMenu) return;
    const close = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setContextMenu(null);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [contextMenu]);

  useEffect(() => {
    getRepositories().settings.get('widget_size').then((s) => {
      if (s === 'compact' || s === 'normal') setSizeMode(s);
      setSizeLoaded(true);
    }).catch(() => { setSizeLoaded(true); });
  }, []);

  const collapsingRef = useRef(false);
  const draggingRef = useRef(false);
  const preExpandPos = useRef<{ x: number; y: number } | null>(null);
  const shouldSnapRef = useRef(false);

  // Listen for bubble size changes from settings (cross-WebView sync)
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen<number>('bubble-size-changed', (event) => {
      if (cancelled) return;
      const next = clampBubbleSize(Number(event.payload));
      const nextWinSize = getBubbleWindowSize(next);
      bubbleWindowSizeRef.current = nextWinSize;
      setBubbleSize(next);
      if (sizeModeRef.current === 'compact') {
        getCurrentWindow()
          .setSize(new LogicalSize(nextWinSize, nextWinSize))
          .then(() => clampInScreen(nextWinSize, nextWinSize))
          .catch(() => {});
      }
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlisten = u;
    }).catch(() => {});
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  // ====== 屏幕适配 ======

  const snapToEdge = async () => {
    try {
      const bounds = await getScreenBounds();
      if (!bounds) return;
      const win = getCurrentWindow();
      const { scale: s } = bounds;
      const pos = await win.outerPosition();
      const logicalPos = { x: pos.x / s, y: pos.y / s };
      const size = bubbleWindowSizeRef.current;
      const next = snapPosition(logicalPos, size, size, bounds, 30, 8);
      if (next.x !== logicalPos.x || next.y !== logicalPos.y) {
        const px = Math.round(next.x * s), py = Math.round(next.y * s);
        await win.setPosition(new PhysicalPosition(px, py));
        getRepositories().settings.set('widget_x', String(px)).catch(() => {});
        getRepositories().settings.set('widget_y', String(py)).catch(() => {});
      }
    } catch { /* ignore */ }
  };

  useEffect(() => {
    let unlisten: (() => void) | null = null;
    const win = getCurrentWindow();
    win.onFocusChanged(async ({ payload: focused }) => {
      if (focused || sizeMode !== 'normal' || collapsingRef.current || draggingRef.current) return;
      try {
        const pos = preExpandPos.current ?? await win.outerPosition();
        preExpandPos.current = null;
        getRepositories().settings.set('widget_x', String(Math.round(pos.x))).catch(() => {});
        getRepositories().settings.set('widget_y', String(Math.round(pos.y))).catch(() => {});
        const winSize = bubbleWindowSizeRef.current;
        setSizeMode('compact');
        await win.setSize(new LogicalSize(winSize, winSize));
        await new Promise(r => setTimeout(r, 50));
        await win.setPosition(new PhysicalPosition(pos.x, pos.y));
      } catch { /* ignore */ }
    }).then((u) => { unlisten = u; }).catch(() => {});
    return () => { unlisten?.(); };
  }, [sizeMode]);

  useEffect(() => {
    if (sizeMode === 'compact') return;
    const onDragStart = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('[data-tauri-drag-region]') && !t.closest('button, input, textarea, a')) {
        draggingRef.current = true;
      }
    };
    const onDragEnd = () => { draggingRef.current = false; };
    document.addEventListener('mousedown', onDragStart, true);
    window.addEventListener('mouseup', onDragEnd);
    return () => {
      document.removeEventListener('mousedown', onDragStart, true);
      window.removeEventListener('mouseup', onDragEnd);
    };
  }, [sizeMode]);

  // 我的一天/逾期/今天:显示范围内全部任务,已完成的划线置底;「未完成」tab 只显示未完成
  const filters = useMemo(() => {
    switch (activeTab) {
      case 'myday':
        return { my_day_date: today };
      case 'overdue':
        return { due_date_to: yesterday };
      case 'today':
        return { due_date_from: today, due_date_to: today };
      case 'all':
        return { is_completed: false };
    }
  }, [activeTab, today, yesterday]);

  const { data: tasks, isLoading, isError } = useQuery({
    queryKey: queryKeys.tasks.list(filters),
    queryFn: () => getRepositories().tasks.list(filters),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen('task-changed', () => {
      invalidateTasks(queryClient);
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlisten = u;
    }).catch(() => {});
    return () => { cancelled = true; unlisten?.(); };
  }, [queryClient]);

  // 悬浮窗被禁用时（来自设置页开关），隐藏自身窗口
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen<boolean>('widget-enabled-changed', (event) => {
      if (event.payload === false) {
        getCurrentWindow().hide().catch(() => {});
      }
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlisten = u;
    }).catch(() => {});
    return () => { cancelled = true; unlisten?.(); };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const win = getCurrentWindow();
    win.onMoved((event) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        getRepositories().settings.set('widget_x', String(Math.round(event.payload.x))).catch(() => {});
        getRepositories().settings.set('widget_y', String(Math.round(event.payload.y))).catch(() => {});
        if (shouldSnapRef.current) { shouldSnapRef.current = false; snapToEdge(); }
      }, 400);
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlisten = u;
    }).catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
      if (timer) clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const root = document.getElementById('root');
    const prev = {
      bg: document.body.style.backgroundColor,
      overflow: document.body.style.overflow,
      margin: document.body.style.margin,
      outline: document.body.style.outline,
      border: document.body.style.border,
    };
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
      document.body.style.backgroundColor = prev.bg;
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

  // 本会话内在悬浮窗勾选完成的任务,追加在列表底部划线展示;切 tab 时按 tab 键自动归零
  const [locallyCompletedState, setLocallyCompletedState] = useState<{ tab: TabKey; items: Task[] }>({ tab: 'today', items: [] });
  const locallyCompleted = useMemo(
    () => (locallyCompletedState.tab === activeTab ? locallyCompletedState.items : []),
    [locallyCompletedState, activeTab],
  );

  const tasksList = useMemo(() => {
    const base = tasks || [];
    const ids = new Set(base.map((t) => t.id));
    const merged = locallyCompleted.length === 0 ? base : [...base, ...locallyCompleted.filter((t) => !ids.has(t.id))];
    // 已完成任务划线置底,其余保持原排序
    return [...merged].sort((a, b) => Number(a.is_completed) - Number(b.is_completed));
  }, [tasks, locallyCompleted]);
  // 气泡数字与逾期提示只统计未完成任务(列表含已完成的划线项)
  const count = (tasks || []).filter((t) => !t.is_completed).length;
  const overdueCount = (tasks || []).filter((t) => !t.is_completed && isOverdue(t.due_date)).length;

  const expandToNormal = async () => {
    if (sizeMode !== 'compact') return;
    try {
      const pos = await getCurrentWindow().outerPosition();
      preExpandPos.current = { x: pos.x, y: pos.y };
    } catch { /* ignore */ }
    try { await clampInScreen(300, 420); } catch { /* ignore */ }
    setSizeMode('normal');
    try { await getCurrentWindow().setSize(new LogicalSize(300, 420)); } catch { /* ignore */ }
    try { await new Promise(r => setTimeout(r, 300)); await clampInScreen(300, 420); } catch { /* ignore */ }
    getRepositories().settings.set('widget_size', 'normal').catch(() => {});
  };

  const collapseToBubble = async () => {
    if (sizeMode !== 'normal') return;
    collapsingRef.current = true;
    try {
      const win = getCurrentWindow();
      const pos = preExpandPos.current ?? await win.outerPosition();
      preExpandPos.current = null;
      getRepositories().settings.set('widget_x', String(Math.round(pos.x))).catch(() => {});
      getRepositories().settings.set('widget_y', String(Math.round(pos.y))).catch(() => {});
      const winSize = bubbleWindowSizeRef.current;
      setSizeMode('compact');
      await win.setSize(new LogicalSize(winSize, winSize));
      await new Promise(r => setTimeout(r, 50));
      await win.setPosition(new PhysicalPosition(pos.x, pos.y));
      setTimeout(() => snapToEdge(), 150);
    } catch { /* ignore */ }
    getRepositories().settings.set('widget_size', 'compact').catch(() => {});
    setTimeout(() => { collapsingRef.current = false; }, 500);
  };

  // 挂载后校正:窗口建窗时固定 300x420,若当前是气泡模式则按配置的尺寸压回;位置越界则收拢回屏内
  useEffect(() => {
    if (!sizeLoaded || !bubbleSizeLoaded) return;
    (async () => {
      if (sizeMode === 'compact') {
        const winSize = bubbleWindowSizeRef.current;
        try { await getCurrentWindow().setSize(new LogicalSize(winSize, winSize)); } catch { /* 忽略 */ }
        try { await clampInScreen(winSize, winSize); } catch { /* 忽略 */ }
      } else {
        try { await clampInScreen(300, 420); } catch { /* 忽略 */ }
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizeLoaded, bubbleSizeLoaded]);

  // 主窗关闭/隐藏到托盘后悬浮窗被 show 出来:统一以气泡形态出现,并把越界位置收拢回屏内
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    listen('widget-shown', () => {
      if (sizeMode === 'normal') {
        collapseToBubble();
      } else {
        const winSize = bubbleWindowSizeRef.current;
        getCurrentWindow()
          .setSize(new LogicalSize(winSize, winSize))
          .then(() => clampInScreen(winSize, winSize))
          .catch(() => {});
      }
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlisten = u;
    }).catch(() => {});
    return () => { cancelled = true; unlisten?.(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizeMode]);

  const handleCheck = (task: Task) => {
    if (!task.is_completed) {
      // 完成后列表查询(is_completed: false)会把它过滤掉,本地保留一份划线展示,切 tab 自动清空
      setLocallyCompletedState((prev) => ({
        tab: activeTab,
        items: [...(prev.tab === activeTab ? prev.items : []), { ...task, is_completed: true }],
      }));
    } else {
      setLocallyCompletedState((prev) => ({
        tab: activeTab,
        items: (prev.tab === activeTab ? prev.items : []).filter((t) => t.id !== task.id),
      }));
    }
    updateTaskMutation.mutate({ id: task.id, is_completed: !task.is_completed });
  };

  const handleQuickAdd = () => {
    const title = inputValue.trim();
    if (!title) return;
    const extra: Record<string, string> = {};
    if (activeTab === 'today' || activeTab === 'overdue') extra.due_date = today;
    else if (activeTab === 'myday') extra.my_day_date = today;
    createTaskMutation.mutate({ title, ...extra });
    setInputValue('');
    inputRef.current?.focus();
  };

  return (
    <div
      className={cn(
        'h-screen w-screen select-none flex flex-col',
        sizeMode !== 'compact' && 'text-[var(--ink-primary)] border border-[var(--line-hairline)]',
        sizeMode === 'compact' && 'items-center justify-center',
      )}
      style={sizeMode !== 'compact' ? { background: 'var(--surface-window)' } : undefined}
      onContextMenu={(e) => e.preventDefault()}
      onMouseDown={(e) => {
        if (sizeMode === 'compact') return;
        const t = e.target as HTMLElement;
        if (t.closest('button, input, textarea, a, [data-tauri-drag-region]')) return;
        if (e.button !== 0) return;
        draggingRef.current = true;
        getCurrentWindow().startDragging().catch(() => {});
      }}>
        {/* Header — hidden in compact mode */}
        {sizeMode !== 'compact' && (
        <div className="flex items-center justify-between px-3.5 pt-3 pb-1.5 flex-shrink-0">
          <div className="flex items-center gap-1.5 flex-1" data-tauri-drag-region="deep">
            <ListChecks size={13} className="text-[var(--ink-tertiary)]" />
            <span className="text-[11.5px] font-semibold tracking-[-0.01em] text-[var(--ink-primary)]">TodoFlow</span>
          </div>
          <button onClick={() => getRepositories().platform.showMainFromWidget()}
            className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors flex-shrink-0"
            title="打开主界面">
            <ExternalLink size={11} />
          </button>
          <button onClick={collapseToBubble}
            className="w-6 h-6 rounded-md flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors flex-shrink-0 ml-0.5"
            title="还原为气泡">
            <X size={11} />
          </button>
        </div>
        )}

        {sizeMode === 'compact' ? (
          <>
          <motion.div
            key={sizeMode}
            onMouseDown={async (e: React.MouseEvent) => {
              if (e.button === 2) return;
              const sx = e.clientX; const sy = e.clientY;
              let dragged = false;
              const onMove = (ev: MouseEvent) => {
                if (!dragged && (Math.abs(ev.clientX - sx) > 3 || Math.abs(ev.clientY - sy) > 3)) {
                  dragged = true;
                  shouldSnapRef.current = true;
                  getCurrentWindow().startDragging().catch(() => {});
                }
              };
              const onUp = () => {
                window.removeEventListener('mousemove', onMove);
                window.removeEventListener('mouseup', onUp);
                if (!dragged) {
                  getRepositories().settings.set('widget_enabled', '1').catch(() => {});
                  emit('widget-enabled-changed', true).catch(() => {});
                  expandToNormal();
                }
              };
              window.addEventListener('mousemove', onMove);
              window.addEventListener('mouseup', onUp);
            }}
            onContextMenu={async (e) => {
              e.preventDefault();
              if (sizeMode === 'compact') {
                getRepositories().platform.showWidgetContextMenu(e.clientX, e.clientY);
              } else {
                setContextMenu({ x: e.clientX, y: e.clientY });
              }
            }}
            whileHover={{ scale: 1.15 }}
            className="rounded-full flex items-center justify-center cursor-pointer pointer-events-auto select-none"
            style={{
              width: bubbleSize,
              height: bubbleSize,
              background: `linear-gradient(135deg, ${hexToRgba(bubbleColors.from, 0.85)}, ${hexToRgba(bubbleColors.via, 0.85)}, ${hexToRgba(bubbleColors.to, 0.85)})`,
              clipPath: 'circle(50% at 50% 50%)',
            }}
          >
            <span
              className="font-bold text-white/95 leading-none tabular-nums select-none"
              style={{
                fontSize: getBubbleFontSize(bubbleSize, (isLoading ? '...' : String(count)).length),
                textShadow: '0 1px 2px rgba(0,0,0,0.15)',
              }}
            >
              {isLoading ? '...' : count}
            </span>
          </motion.div>
          </>
        ) : (
          <>
            {/* Pomodoro bar */}
            {pomo && pomo.sessionStartTime && (
              <div className="mx-3 mt-1 mb-1.5 px-2.5 py-1.5 rounded-lg bg-[var(--surface-recessed)] border border-[var(--line-hairline)] flex items-center gap-2 text-[11px] font-medium">
                <span className={cn('w-1.5 h-1.5 rounded-full shrink-0', pomo.mode === 'focus' ? 'bg-[var(--ink-primary)]' : 'bg-[var(--signal-success)]')} />
                <span className="tabular-nums font-semibold text-[var(--ink-primary)]">
                  {String(pomo.minutes).padStart(2, '0')}:{String(pomo.seconds).padStart(2, '0')}
                </span>
                <span className="text-[var(--ink-secondary)] truncate flex-1">{pomo.taskTitle || '专注中'}</span>
                <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                  {Math.min(pomo.sessionsInCycle + 1, pomo.config.sessionsUntilLongBreak)}/{pomo.config.sessionsUntilLongBreak}
                </span>
                {!pomo.isRunning && <span className="text-[10px] text-[var(--signal-warning)]">暂停</span>}
              </div>
            )}
            {/* Tabs */}
            <div className="flex items-center gap-1 px-3 pb-2 border-b border-[var(--line-hairline)] flex-shrink-0">
              {TABS.map((tab) => (
                <button key={tab.key} onClick={() => setActiveTab(tab.key)}
                  className={cn(
                    'px-2 py-1 rounded-md text-[11px] font-medium transition-colors',
                    activeTab === tab.key
                      ? 'bg-[var(--surface-active)] text-[var(--ink-primary)]'
                      : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                  )}>
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Task list */}
            <div className="flex-1 min-h-0 pl-3 pr-1 overflow-y-auto scroll-panel py-1">
              {isLoading ? (
                <div className="h-full flex items-center justify-center">
                  <div className="w-4 h-4 border-[1.5px] rounded-full animate-spin border-[var(--line-strong)] border-t-transparent" />
                </div>
              ) : isError ? (
                <div className="h-full flex items-center justify-center">
                  <p className="text-[11px] text-[var(--ink-muted)]">加载失败</p>
                </div>
              ) : tasksList.length === 0 ? (
                <div className="h-full flex items-center justify-center">
                  <p className="text-[11.5px] text-[var(--ink-muted)]">
                    {activeTab === 'myday' ? '今天还没有安排' : activeTab === 'overdue' ? '没有逾期的任务' : activeTab === 'today' ? '今天没有待办事项' : '没有待办任务'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--line-hairline)] pb-1">
                  {tasksList.map((task) => (
                    <div key={task.id}
                      className={cn(
                        'flex items-center gap-2.5 px-1.5 py-2 rounded-md text-[12px] group transition-colors hover:bg-[var(--surface-hover)]',
                        updateTaskMutation.isPending && updateTaskMutation.variables?.id === task.id && 'opacity-45',
                      )}>
                      <button
                        onClick={() => handleCheck(task)}
                        className={cn(
                          'w-[15px] h-[15px] rounded-full border-[1.5px] flex items-center justify-center flex-shrink-0 transition-colors pressable',
                          task.is_completed
                            ? 'bg-[var(--check-done-bg)] border-transparent text-[var(--check-done-ink)]'
                            : 'border-[var(--line-strong)] hover:border-[var(--ink-primary)]',
                        )}>
                        {task.is_completed && <Check size={9} style={{ strokeWidth: 2.8 }} />}
                      </button>
                      <span className={cn(
                        'truncate flex-1 leading-snug',
                        task.is_completed ? 'line-through text-[var(--ink-muted)]' : 'text-[var(--ink-primary)]',
                      )}>
                        {task.title}
                      </span>
                      {isOverdue(task.due_date) && !task.is_completed && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[var(--signal-danger)] flex-shrink-0" title="已超期" />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Footer info */}
            {overdueCount > 0 && (
              <div className="px-3 pb-1 flex-shrink-0">
                <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--signal-danger)] justify-center tabular-nums">
                  <AlertTriangle size={10} /><span>{overdueCount} 超期</span>
                </div>
              </div>
            )}

            {/* Quick-add */}
            <div className="px-3 pb-3 pt-1 flex-shrink-0">
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--line-subtle)] bg-[var(--surface-elevated)] focus-within:border-[var(--line-strong)] transition-colors">
                <Plus size={12} className="text-[var(--ink-muted)] flex-shrink-0" />
                <input
                  ref={inputRef}
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleQuickAdd(); }}
                  placeholder="添加任务..."
                  className="flex-1 bg-transparent text-[12px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
                />
              </div>
            </div>
          </>
        )}
        {contextMenu && sizeMode !== 'compact' && (
          <div ref={menuRef}
            className="absolute z-50 popover-surface border border-[var(--line-subtle)] rounded-xl shadow-[var(--popover-shadow)] py-1"
            style={{ left: contextMenu.x, top: contextMenu.y, minWidth: 150 }}>
            <button onClick={() => { getRepositories().platform.showMainFromWidget(); setContextMenu(null); }}
              className="w-full flex items-center gap-2 px-3 py-2 text-[11.5px] hover:bg-[var(--surface-hover)] transition-colors text-[var(--ink-primary)]">
              <ExternalLink size={12} className="text-[var(--ink-tertiary)]" /> 打开主界面
            </button>
            <div className="border-t border-[var(--line-hairline)] my-0.5" />
            <button onClick={() => {
              getRepositories().settings.set('widget_enabled', '0').catch(() => {});
              emit('widget-enabled-changed', false).catch(() => {});
              setContextMenu(null);
              getCurrentWindow().hide().catch(() => {});
            }}
              className="w-full flex items-center gap-2 px-3 py-2 text-[11.5px] hover:bg-[var(--signal-danger-soft)] text-[var(--signal-danger)] transition-colors">
              <X size={12} /> 不再显示悬浮窗
            </button>
          </div>
        )}
    </div>
  );
}
