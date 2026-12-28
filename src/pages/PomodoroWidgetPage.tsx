import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { emit, listen } from '@tauri-apps/api/event';
import {
  PhysicalPosition,
  availableMonitors,
  currentMonitor,
  getCurrentWindow,
} from '@tauri-apps/api/window';
import {
  Clock,
  Coffee,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  X,
} from 'lucide-react';
import { getRepositories } from '../domain/repositories/current';
import { VALID_WIDGET_THEMES, resolveWidgetTheme, type WidgetTheme } from '../lib/bubble';
import { cn } from '../lib/cn';
import { clampPosition, snapPosition } from '../lib/windowGeometry';
import {
  formatPomodoroTime,
  getPomodoroProgress,
  type WidgetPomodoroSnapshot,
} from '../components/widget/types';

const MODE_META: Record<
  string,
  { label: string; icon: typeof Clock; ringVar: string; fullscreenRing: string }
> = {
  focus: {
    label: '专注中',
    icon: Clock,
    ringVar: 'var(--accent-ink)',
    fullscreenRing: '#E4E6EB',
  },
  shortBreak: {
    label: '短休息',
    icon: Coffee,
    ringVar: 'var(--signal-success)',
    fullscreenRing: '#5FA882',
  },
  longBreak: {
    label: '长休息',
    icon: Coffee,
    ringVar: 'var(--signal-info)',
    fullscreenRing: '#7B9EC2',
  },
};

function sendControl(action: string) {
  emit('pomodoro-control', { action }).catch(() => {});
}

export function PomodoroWidgetPage() {
  const [pomo, setPomo] = useState<WidgetPomodoroSnapshot | null>(null);
  const [showControls, setShowControls] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [theme, setTheme] = useState<WidgetTheme>('system');
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveWidgetTheme('system'),
  );

  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hoverCooldownTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 修复原版 allowHover 初始为 false 导致小窗态悬停永远唤不出控制浮层的 Bug
  const allowHover = useRef(true);
  const isFullscreenRef = useRef(false);
  const ignoreMovedUntilRef = useRef(0);
  const shouldSnapRef = useRef(false);

  // ─── 透明窗口体样式（首帧前生效并禁用 body 180ms 背景渐变，避免退出全屏或首帧闪现暗色方块） ───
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
    };
    html.style.background = 'transparent';
    document.body.style.transition = 'none';
    document.body.style.backgroundColor = 'transparent';
    document.body.style.background = 'transparent';
    document.body.style.overflow = 'hidden';
    document.body.style.margin = '0';
    if (root) {
      root.style.minHeight = 'auto';
      root.style.height = '100vh';
    }
    return () => {
      html.style.background = prev.htmlBg;
      document.body.style.transition = prev.transition;
      document.body.style.backgroundColor = prev.bg;
      document.body.style.background = prev.background;
      document.body.style.overflow = prev.overflow;
      document.body.style.margin = prev.margin;
      if (root) {
        root.style.minHeight = '';
        root.style.height = '';
      }
    };
  }, []);

  // ─── 加载并同步 6 套主题 ───
  useEffect(() => {
    getRepositories()
      .settings.get('theme')
      .then((saved) => {
        if (saved && (VALID_WIDGET_THEMES as readonly string[]).includes(saved)) {
          const t = saved as WidgetTheme;
          setTheme(t);
          setResolvedTheme(resolveWidgetTheme(t));
        }
      })
      .catch(() => {});
  }, []);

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
  }, [theme, resolvedTheme]);

  const enterFullscreen = useCallback(() => {
    isFullscreenRef.current = true;
    shouldSnapRef.current = false;
    ignoreMovedUntilRef.current = Date.now() + 800;
    const win = getCurrentWindow();
    win.setFullscreen(true).catch(() => {});
    setIsFullscreen(true);
    setShowControls(false);
    allowHover.current = false;
    if (hoverCooldownTimer.current) clearTimeout(hoverCooldownTimer.current);
    hoverCooldownTimer.current = setTimeout(() => {
      allowHover.current = true;
    }, 600);
    document.body.style.backgroundColor = '#0C0D0F';
  }, []);

  const exitFullscreen = useCallback(() => {
    isFullscreenRef.current = false;
    shouldSnapRef.current = false;
    ignoreMovedUntilRef.current = Date.now() + 800;
    setIsFullscreen(false);
    setShowControls(false);
    allowHover.current = false;
    if (hoverCooldownTimer.current) clearTimeout(hoverCooldownTimer.current);
    hoverCooldownTimer.current = setTimeout(() => {
      allowHover.current = true;
    }, 600);
    document.body.style.backgroundColor = 'transparent';
    // 经由后端退出全屏：若主悬浮窗可见，则顺势隐藏独立番茄窗把控制权交还悬浮窗
    getRepositories().platform.exitPomodoroFullscreen().catch(() => {
      getCurrentWindow().setFullscreen(false).catch(() => {});
    });
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (isFullscreen) exitFullscreen();
    else enterFullscreen();
  }, [isFullscreen, enterFullscreen, exitFullscreen]);

  const handleMouseMove = () => {
    if (!allowHover.current) return;
    setShowControls(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setShowControls(false), 1800);
  };

  useEffect(() => {
    return () => {
      if (hideTimer.current) clearTimeout(hideTimer.current);
      if (hoverCooldownTimer.current) clearTimeout(hoverCooldownTimer.current);
    };
  }, []);

  // Escape to exit fullscreen
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        exitFullscreen();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isFullscreen, exitFullscreen]);

  // Block browser shortcuts (Ctrl+P)
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // 跨窗事件监听
  useEffect(() => {
    let cancelled = false;
    const unlisteners: (() => void)[] = [];
    const reg = async <T,>(event: string, cb: (payload: T) => void) => {
      try {
        const u = await listen<T>(event, (ev) => {
          if (!cancelled) cb(ev.payload);
        });
        if (cancelled) u();
        else unlisteners.push(u);
      } catch {
        /* ignore */
      }
    };

    void reg<WidgetPomodoroSnapshot>('pomodoro-state', (payload) => {
      setPomo(payload);
      if (payload && !payload.sessionStartTime) {
        if (isFullscreenRef.current) {
          isFullscreenRef.current = false;
          ignoreMovedUntilRef.current = Date.now() + 800;
          setIsFullscreen(false);
          document.body.style.backgroundColor = 'transparent';
          getCurrentWindow().setFullscreen(false).catch(() => {});
        }
        getCurrentWindow().hide().catch(() => {});
      }
    });
    void reg<{ theme: string }>('theme-changed', (payload) => {
      const next = payload?.theme;
      if (next && (VALID_WIDGET_THEMES as readonly string[]).includes(next)) {
        const t = next as WidgetTheme;
        setTheme(t);
        setResolvedTheme(resolveWidgetTheme(t));
      }
    });
    void reg('pomodoro-enter-fullscreen', () => {
      enterFullscreen();
    });

    emit('pomodoro-request-state').catch(() => {});

    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, [enterFullscreen]);

  // ====== 屏幕适配 & 边缘吸附（使用 workArea 尊重任务栏） ======
  const getScreenBounds = useCallback(async () => {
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
  }, []);

  const snapToEdge = useCallback(async () => {
    if (isFullscreenRef.current) return;
    try {
      const bounds = await getScreenBounds();
      if (!bounds) return;
      const win = getCurrentWindow();
      const { scale: s } = bounds;
      const pos = await win.outerPosition();
      const outerSize = await win.outerSize();
      const logicalPos = { x: pos.x / s, y: pos.y / s };
      const w = (outerSize.width / s) | 0;
      const h = (outerSize.height / s) | 0;
      const next = snapPosition(logicalPos, w, h, bounds, 30, 8);
      if (next.x !== logicalPos.x || next.y !== logicalPos.y) {
        const px = Math.round(next.x * s);
        const py = Math.round(next.y * s);
        ignoreMovedUntilRef.current = Date.now() + 300;
        await win.setPosition(new PhysicalPosition(px, py));
        await getRepositories().settings.set('pomodoro_x', String(px));
        await getRepositories().settings.set('pomodoro_y', String(py));
      }
    } catch {
      /* ignore */
    }
  }, [getScreenBounds]);

  const clampInScreen = useCallback(async (winW: number, winH: number) => {
    if (isFullscreenRef.current) return;
    try {
      const bounds = await getScreenBounds();
      if (!bounds) return;
      const win = getCurrentWindow();
      const { scale: s } = bounds;
      const pos = await win.outerPosition();
      const logicalPos = { x: pos.x / s, y: pos.y / s };
      const next = clampPosition(logicalPos, winW, winH, bounds, 8);
      if (next.x !== logicalPos.x || next.y !== logicalPos.y) {
        ignoreMovedUntilRef.current = Date.now() + 300;
        await win.setPosition(
          new PhysicalPosition(Math.round(next.x * s), Math.round(next.y * s)),
        );
      }
    } catch {
      /* ignore */
    }
  }, [getScreenBounds]);

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const win = getCurrentWindow();
    win
      .onMoved((event) => {
        // 全屏态或程序化移位期间禁止覆盖已保存的小窗坐标（防止全屏(0,0)污染 pomodoro_x/y）
        if (isFullscreenRef.current || Date.now() < ignoreMovedUntilRef.current) return;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (isFullscreenRef.current || Date.now() < ignoreMovedUntilRef.current) return;
          getRepositories().settings.set('pomodoro_x', String(Math.round(event.payload.x))).catch(() => {});
          getRepositories().settings.set('pomodoro_y', String(Math.round(event.payload.y))).catch(() => {});
          if (shouldSnapRef.current) {
            shouldSnapRef.current = false;
            void snapToEdge();
          }
        }, 360);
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
  }, [snapToEdge]);

  const sessionStartTime = pomo?.sessionStartTime;
  useEffect(() => {
    if (sessionStartTime && !isFullscreen) {
      void clampInScreen(208, 212);
    }
  }, [sessionStartTime, isFullscreen, clampInScreen]);

  // 禁用 WebView 原生右键菜单
  useEffect(() => {
    const prevent = (e: MouseEvent) => e.preventDefault();
    document.addEventListener('contextmenu', prevent);
    return () => document.removeEventListener('contextmenu', prevent);
  }, []);

  const handleDragStart = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const t = e.target as HTMLElement;
    if (t.closest('button')) return;
    const sx = e.clientX;
    const sy = e.clientY;
    let started = false;
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', cleanup);
      window.removeEventListener('blur', cleanup);
    };
    const onMove = (ev: MouseEvent) => {
      if (!started && (Math.abs(ev.clientX - sx) > 3 || Math.abs(ev.clientY - sy) > 3)) {
        started = true;
        cleanup();
        shouldSnapRef.current = true;
        getCurrentWindow().startDragging().catch(() => {});
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', cleanup);
    window.addEventListener('blur', cleanup);
  };

  if (!pomo || !pomo.sessionStartTime) {
    return <div className="h-screen w-screen bg-transparent" />;
  }

  const meta = MODE_META[pomo.mode] || MODE_META.focus;
  const progress = getPomodoroProgress(pomo);

  const ringSize = isFullscreen ? 400 : 110;
  const ringRadius = isFullscreen ? 190 : 49;
  const ringStroke = isFullscreen ? 3.5 : 3;
  const textSize = isFullscreen ? 'text-[96px]' : 'text-[26px]';
  const subTextSize = isFullscreen ? 'text-sm' : 'text-[9.5px]';
  const circumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = circumference * (1 - progress);
  const ringColor = isFullscreen ? meta.fullscreenRing : meta.ringVar;
  const isGlass = theme === 'glass';

  const headerRow = isFullscreen ? (
    <div className="flex flex-col items-center gap-6">
      <div className="flex items-center gap-3">
        <meta.icon size={24} style={{ color: meta.fullscreenRing }} />
        <span className="text-lg font-medium text-white/70">{meta.label}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm text-white/25">
          第 {Math.min(pomo.sessionsInCycle + 1, pomo.config.sessionsUntilLongBreak)}/
          {pomo.config.sessionsUntilLongBreak} 轮
        </span>
        {!pomo.isRunning && <span className="text-[13px] text-amber-400/60">· 已暂停</span>}
      </div>
    </div>
  ) : (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-1.5">
        <meta.icon size={10} style={{ color: meta.ringVar }} />
        <span className="text-[9.5px] font-semibold text-[var(--ink-secondary)]">
          {meta.label}
        </span>
      </div>
      <div className="flex items-center gap-0.5">
        <span className="text-[8.5px] text-[var(--ink-muted)] tabular-nums">
          第 {Math.min(pomo.sessionsInCycle + 1, pomo.config.sessionsUntilLongBreak)}/
          {pomo.config.sessionsUntilLongBreak} 轮
        </span>
        <button
          type="button"
          onClick={toggleFullscreen}
          className="w-4 h-4 rounded-full flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors ml-0.5 cursor-pointer"
          title="全屏沉浸模式"
          aria-label="全屏沉浸模式"
        >
          <Maximize2 size={8.5} />
        </button>
        <button
          type="button"
          onClick={() => sendControl('stop')}
          className="w-4 h-4 rounded-full flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors ml-0.5 cursor-pointer"
          title="关闭番茄钟"
          aria-label="关闭番茄钟"
        >
          <X size={8.5} />
        </button>
      </div>
    </div>
  );

  const timerRing = (
    <div className="relative" style={{ width: ringSize, height: ringSize }}>
      {isFullscreen && (
        <div
          className="absolute inset-0 rounded-full blur-3xl opacity-[0.06]"
          style={{ backgroundColor: meta.fullscreenRing, transform: 'scale(1.25)' }}
        />
      )}
      <svg viewBox={`0 0 ${ringSize} ${ringSize}`} className="w-full h-full -rotate-90">
        <circle
          cx={ringSize / 2}
          cy={ringSize / 2}
          r={ringRadius}
          fill="none"
          stroke={isFullscreen ? 'rgba(255,255,255,0.08)' : 'var(--line-hairline)'}
          strokeWidth={ringStroke}
        />
        <circle
          cx={ringSize / 2}
          cy={ringSize / 2}
          r={ringRadius}
          fill="none"
          stroke={ringColor}
          strokeWidth={ringStroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 1s linear' }}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span
          className={cn(
            textSize,
            'font-semibold tabular-nums leading-none tracking-[-0.04em]',
            isFullscreen ? 'text-[#F2F2F0]' : 'text-[var(--ink-primary)]',
          )}
        >
          {formatPomodoroTime(pomo.minutes, pomo.seconds)}
        </span>
        {pomo.taskTitle && (
          <span
            className={cn(
              subTextSize,
              'mt-1 truncate',
              isFullscreen ? 'text-white/35' : 'text-[var(--ink-tertiary)]',
            )}
            style={{ maxWidth: ringSize * 0.65 }}
          >
            {pomo.taskTitle}
          </span>
        )}
      </div>

      {/* Hover 控制浮层 */}
      <div
        data-testid="pomodoro-controls-overlay"
        data-visible={showControls ? 'true' : 'false'}
        className={cn(
          'absolute inset-0 flex items-center justify-center rounded-full transition-opacity duration-200',
          showControls ? 'opacity-100' : 'opacity-0 pointer-events-none',
        )}
        style={{
          background: isFullscreen
            ? 'rgba(12,13,15,0.82)'
            : 'var(--pomo-overlay)',
          backdropFilter: 'blur(4px)',
          gap: isFullscreen ? '1rem' : '0.375rem',
        }}
      >
        <button
          type="button"
          onClick={() => sendControl('reset')}
          aria-label="重新开始本轮"
          className={cn(
            'rounded-full flex items-center justify-center transition-colors cursor-pointer',
            isFullscreen
              ? 'w-14 h-14 text-white/55 hover:text-white hover:bg-white/[0.10]'
              : 'w-7 h-7 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
          )}
          title="重新开始本轮"
        >
          <RotateCcw size={isFullscreen ? 22 : 12} />
        </button>
        <button
          type="button"
          onClick={() => sendControl(pomo.isRunning ? 'pause' : 'resume')}
          aria-label={pomo.isRunning ? '暂停' : '继续'}
          className={cn(
            'rounded-full flex items-center justify-center shadow-sm transition-opacity hover:opacity-90 cursor-pointer',
            isFullscreen
              ? 'w-20 h-20 bg-[#F2F2F0] text-[#111214]'
              : 'w-9 h-9 bg-[var(--action-primary)] text-[var(--action-primary-ink)]',
          )}
          title={pomo.isRunning ? '暂停' : '继续'}
        >
          {pomo.isRunning ? (
            <Pause size={isFullscreen ? 30 : 14} />
          ) : (
            <Play size={isFullscreen ? 30 : 14} className="ml-0.5" />
          )}
        </button>
        <button
          type="button"
          onClick={() => sendControl('skip')}
          aria-label="跳过"
          className={cn(
            'rounded-full flex items-center justify-center transition-colors cursor-pointer',
            isFullscreen
              ? 'w-14 h-14 text-white/55 hover:text-white hover:bg-white/[0.10]'
              : 'w-7 h-7 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
          )}
          title="跳过"
        >
          <SkipForward size={isFullscreen ? 22 : 12} />
        </button>
      </div>
    </div>
  );

  return isFullscreen ? (
    <div
      className="h-screen w-screen select-none flex flex-col items-center justify-center gap-8"
      style={{ background: 'radial-gradient(ellipse at center, #181A1F 0%, #0C0D0F 100%)' }}
    >
      {headerRow}
      <div
        onMouseMove={handleMouseMove}
        onMouseLeave={() => {
          setShowControls(false);
          if (hideTimer.current) clearTimeout(hideTimer.current);
        }}
      >
        {timerRing}
      </div>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={exitFullscreen}
          className="px-5 py-2.5 rounded-full text-white/35 hover:text-white/75 hover:bg-white/[0.06] transition-colors text-sm flex items-center gap-2 cursor-pointer"
        >
          <Minimize2 size={15} /> 退出全屏
        </button>
        <button
          type="button"
          onClick={() => {
            exitFullscreen();
            sendControl('stop');
          }}
          className="px-5 py-2.5 rounded-full text-white/35 hover:text-[#DC5F5F] hover:bg-[#DC5F5F]/[0.08] transition-colors text-sm flex items-center gap-2 cursor-pointer"
        >
          <X size={15} /> 关闭番茄钟
        </button>
      </div>
    </div>
  ) : (
    <div className="h-screen w-screen bg-transparent select-none" onMouseDown={handleDragStart}>
      <div className="h-full flex items-center justify-center p-3">
        <div
          data-testid="pomodoro-standalone-card"
          className={cn(
            'border border-[var(--line-subtle)] rounded-2xl w-[170px] transition-colors',
            isGlass && 'widget-glass-sheet',
          )}
          style={{
            background: isGlass ? undefined : 'var(--surface-window)',
            boxShadow: 'var(--widget-sheet-shadow), var(--edge-highlight)',
          }}
          onMouseEnter={handleMouseMove}
          onMouseMove={handleMouseMove}
          onMouseLeave={() => {
            setShowControls(false);
            if (hideTimer.current) clearTimeout(hideTimer.current);
          }}
        >
          <div className="px-3 pt-2.5 pb-0">{headerRow}</div>
          <div className="flex justify-center pt-1.5 pb-3">{timerRing}</div>
        </div>
      </div>
    </div>
  );
}
