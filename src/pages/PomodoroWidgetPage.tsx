import { useEffect, useState, useRef } from 'react';
import { listen, emit } from '@tauri-apps/api/event';
import { getCurrentWindow, PhysicalPosition, currentMonitor, availableMonitors } from '@tauri-apps/api/window';
import { getRepositories } from '../domain/repositories/current';
import { clampPosition, snapPosition } from '../lib/windowGeometry';
import { Play, Pause, SkipForward, RotateCcw, X, Clock, Coffee, Maximize2, Minimize2 } from 'lucide-react';

interface PomodoroState {
  mode: string; minutes: number; seconds: number; isRunning: boolean;
  taskTitle: string; sessionStartTime: string | null; sessionsInCycle: number;
  config: { focusMinutes: number; sessionsUntilLongBreak: number };
}

const MODE_META: Record<string, { label: string; icon: typeof Clock; ring: string }> = {
  focus:      { label: '专注中', icon: Clock,  ring: '#E4E6EB' },
  shortBreak: { label: '短休息', icon: Coffee, ring: '#5FA882' },
  longBreak:  { label: '长休息', icon: Coffee, ring: '#7B9EC2' },
};

function sendControl(action: string) {
  emit('pomodoro-control', { action }).catch(() => {});
}

export function PomodoroWidgetPage() {
  const [pomo, setPomo] = useState<PomodoroState | null>(null);
  const [showControls, setShowControls] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const allowHover = useRef(false);
  const dragging = useRef(false);
  const shouldSnapRef = useRef(false);

  const toggleFullscreen = () => {
    const win = getCurrentWindow();
    const next = !isFullscreen;
    win.setFullscreen(next).catch(() => {});
    setIsFullscreen(next);
    setShowControls(false);
    allowHover.current = false;
    setTimeout(() => { allowHover.current = true; }, 600);
    document.body.style.backgroundColor = next ? '#0C0D0F' : 'transparent';
  };

  const handleMouseMove = () => {
    if (!allowHover.current) return;
    setShowControls(true);
    if (hideTimer.current) clearTimeout(hideTimer.current);
    hideTimer.current = setTimeout(() => setShowControls(false), 1500);
  };

  // Escape to exit fullscreen
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        getCurrentWindow().setFullscreen(false).catch(() => {});
        setIsFullscreen(false);
        document.body.style.backgroundColor = 'transparent';
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [isFullscreen]);

  // Block browser shortcuts (Ctrl+P / Ctrl+Shift+P = print, etc.)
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
    const root = document.documentElement;
    root.classList.add('dark');
    document.body.style.backgroundColor = 'transparent';
    document.body.style.overflow = 'hidden';
    document.body.style.margin = '0';

    let cancelled = false;
    let unlean: (() => void) | null = null;
    listen<PomodoroState>('pomodoro-state', (event) => {
      if (cancelled) return;
      setPomo(event.payload);
    }).then((u) => {
      if (cancelled) { u(); return; }
      unlean = u;
    }).catch(() => {});

    return () => { cancelled = true; unlean?.(); };
  }, []);

  useEffect(() => {
    if (pomo && !pomo.sessionStartTime) {
      getCurrentWindow().hide().catch(() => {});
    }
  }, [pomo]);

  // ====== 屏幕适配 & 边缘吸附 ======

  const getScreenBounds = async () => {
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
  };

  const snapToEdge = async () => {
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
        const px = Math.round(next.x * s), py = Math.round(next.y * s);
        await win.setPosition(new PhysicalPosition(px, py));
        await getRepositories().settings.set('pomodoro_x', String(px));
        await getRepositories().settings.set('pomodoro_y', String(py));
      }
    } catch { /* ignore */ }
  };

  const clampInScreen = async (winW: number, winH: number) => {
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
  };

  // Persist position on move & trigger snap after drag
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const win = getCurrentWindow();
    win.onMoved((event) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        getRepositories().settings.set('pomodoro_x', String(Math.round(event.payload.x))).catch(() => {});
        getRepositories().settings.set('pomodoro_y', String(Math.round(event.payload.y))).catch(() => {});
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

  // Clamp in screen on first show (in case display config changed)
  useEffect(() => {
    if (pomo && pomo.sessionStartTime) {
      clampInScreen(190, 200);
    }
  }, [pomo?.sessionStartTime]);

  // 番茄钟小窗没有自定义右键菜单,禁用 WebView 原生右键菜单
  useEffect(() => {
    const prevent = (e: MouseEvent) => e.preventDefault();
    document.addEventListener('contextmenu', prevent);
    return () => document.removeEventListener('contextmenu', prevent);
  }, []);

  const handleDragStart = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('button')) return;
    dragging.current = true;
    shouldSnapRef.current = true;
    getCurrentWindow().startDragging().catch(() => {});
  };

  if (!pomo || !pomo.sessionStartTime) {
    return <div className="h-screen w-screen bg-transparent" />;
  }

  const meta = MODE_META[pomo.mode] || MODE_META.focus;
  const totalSeconds = pomo.mode === 'focus'
    ? pomo.config.focusMinutes * 60
    : pomo.mode === 'longBreak' ? 15 * 60 : 5 * 60;
  const elapsed = totalSeconds - (pomo.minutes * 60 + pomo.seconds);
  const progress = totalSeconds > 0 ? elapsed / totalSeconds : 0;

  const ringSize = isFullscreen ? 400 : 110;
  const ringRadius = isFullscreen ? 190 : 49;
  const ringStroke = isFullscreen ? 3.5 : 3;
  const textSize = isFullscreen ? 'text-[96px]' : 'text-[26px]';
  const subTextSize = isFullscreen ? 'text-sm' : 'text-[9px]';
  const circumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = circumference * (1 - progress);

  const headerRow = isFullscreen ? (
    <div className="flex flex-col items-center gap-6">
      <div className="flex items-center gap-3">
        <meta.icon size={24} style={{ color: meta.ring }} />
        <span className="text-lg font-medium text-white/70">{meta.label}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm text-white/25">
          第 {Math.min(pomo.sessionsInCycle + 1, pomo.config.sessionsUntilLongBreak)}/{pomo.config.sessionsUntilLongBreak} 轮
        </span>
        {!pomo.isRunning && <span className="text-[13px] text-amber-400/60">· 已暂停</span>}
      </div>
    </div>
  ) : (
    <div className="flex items-center justify-between">
      <div className="flex items-center gap-1.5">
        <meta.icon size={10} style={{ color: meta.ring }} />
        <span className="text-[9px] font-semibold text-white/70">{meta.label}</span>
      </div>
      <div className="flex items-center gap-0.5">
        <span className="text-[8px] text-white/30 tabular-nums">
          第 {Math.min(pomo.sessionsInCycle + 1, pomo.config.sessionsUntilLongBreak)}/{pomo.config.sessionsUntilLongBreak} 轮
        </span>
        <button onClick={toggleFullscreen}
          className="w-4 h-4 rounded-full flex items-center justify-center text-white/30 hover:text-white/80 hover:bg-white/[0.08] transition-colors ml-0.5"
          title="全屏沉浸模式">
          <Maximize2 size={8} />
        </button>
        <button onClick={() => sendControl('stop')}
          className="w-4 h-4 rounded-full flex items-center justify-center text-white/30 hover:text-white/80 hover:bg-white/[0.08] transition-colors ml-0.5"
          title="关闭">
          <X size={8} />
        </button>
      </div>
    </div>
  );

  const timerRing = (
    <div className="relative" style={{ width: ringSize, height: ringSize }}>
      {isFullscreen && (
        <div className="absolute inset-0 rounded-full blur-3xl opacity-[0.06]"
          style={{ backgroundColor: meta.ring, transform: 'scale(1.25)' }} />
      )}
      <svg viewBox={`0 0 ${ringSize} ${ringSize}`} className="w-full h-full -rotate-90">
        <circle cx={ringSize / 2} cy={ringSize / 2} r={ringRadius} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={ringStroke} />
        <circle cx={ringSize / 2} cy={ringSize / 2} r={ringRadius} fill="none" stroke={meta.ring} strokeWidth={ringStroke} strokeLinecap="round"
          strokeDasharray={circumference} strokeDashoffset={strokeDashoffset}
          style={{ transition: 'stroke-dashoffset 1s linear' }}
        />
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`${textSize} font-semibold tabular-nums text-[#F2F2F0] leading-none tracking-[-0.04em]`}>
          {String(pomo.minutes).padStart(2, '0')}:{String(pomo.seconds).padStart(2, '0')}
        </span>
        {pomo.taskTitle && (
          <span className={`${subTextSize} text-white/35 mt-1 truncate`} style={{ maxWidth: ringSize * 0.6 }}>{pomo.taskTitle}</span>
        )}
      </div>

      {/* Controls overlay */}
      <div className={`absolute inset-0 flex items-center justify-center rounded-full transition-opacity duration-200 ${showControls ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
        style={{ background: 'rgba(12,13,15,0.82)', gap: isFullscreen ? '1rem' : '0.375rem' }}>
        <button onClick={() => sendControl('reset')}
          className={`rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/[0.10] transition-colors ${isFullscreen ? 'w-14 h-14' : 'w-7 h-7'}`}
          title="重新开始本轮">
          <RotateCcw size={isFullscreen ? 22 : 12} />
        </button>
        <button onClick={() => sendControl(pomo.isRunning ? 'pause' : 'resume')}
          className={`rounded-full flex items-center justify-center bg-[#F2F2F0] text-[#111214] shadow-sm hover:bg-white transition-colors ${isFullscreen ? 'w-20 h-20' : 'w-9 h-9'}`}
          title={pomo.isRunning ? '暂停' : '继续'}>
          {pomo.isRunning ? <Pause size={isFullscreen ? 30 : 15} /> : <Play size={isFullscreen ? 30 : 15} className="ml-0.5" />}
        </button>
        <button onClick={() => sendControl('skip')}
          className={`rounded-full flex items-center justify-center text-white/55 hover:text-white hover:bg-white/[0.10] transition-colors ${isFullscreen ? 'w-14 h-14' : 'w-7 h-7'}`}
          title="跳过">
          <SkipForward size={isFullscreen ? 22 : 12} />
        </button>
      </div>
    </div>
  );

  return isFullscreen ? (
    <div className="h-screen w-screen select-none flex flex-col items-center justify-center gap-8"
      style={{ background: 'radial-gradient(ellipse at center, #181A1F 0%, #0C0D0F 100%)' }}>
      {headerRow}
      <div onMouseMove={handleMouseMove}
        onMouseLeave={() => { setShowControls(false); if (hideTimer.current) clearTimeout(hideTimer.current); }}>
        {timerRing}
      </div>
      <div className="flex items-center gap-4">
        <button onClick={toggleFullscreen}
          className="px-5 py-2.5 rounded-full text-white/35 hover:text-white/75 hover:bg-white/[0.06] transition-colors text-sm flex items-center gap-2">
          <Minimize2 size={15} /> 退出全屏
        </button>
        <button onClick={() => { toggleFullscreen(); sendControl('stop'); }}
          className="px-5 py-2.5 rounded-full text-white/35 hover:text-[#DC5F5F] hover:bg-[#DC5F5F]/[0.08] transition-colors text-sm flex items-center gap-2">
          <X size={15} /> 关闭番茄钟
        </button>
      </div>
    </div>
  ) : (
    <div className="h-screen w-screen bg-transparent select-none" onMouseDown={handleDragStart}>
      <div className="h-full flex items-center justify-center">
        <div
          className="bg-[#141518]/92 backdrop-blur-xl border border-white/[0.08] rounded-2xl shadow-[0_12px_36px_rgba(0,0,0,0.45)] w-[170px]"
          onMouseMove={handleMouseMove}
          onMouseLeave={() => { setShowControls(false); if (hideTimer.current) clearTimeout(hideTimer.current); }}
        >
          <div className="px-3 pt-2 pb-0">{headerRow}</div>
          <div className="flex justify-center pt-1.5 pb-2.5">{timerRing}</div>
        </div>
      </div>
    </div>
  );
}
