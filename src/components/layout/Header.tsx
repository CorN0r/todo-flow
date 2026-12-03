import { useState, useEffect } from 'react';
import { Minus, Square, Copy, X, Sun, Moon, Monitor, Sparkles, PanelBottom, Flame, Lightbulb } from 'lucide-react';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTheme } from '../../hooks/useTheme';
import { useUIStore } from '../../stores/uiStore';
import { SearchBar } from '../shared/SearchBar';
import { hideToTray } from '../../lib/db';

const themes: { key: 'light' | 'dark' | 'system' | 'glass' | 'warm' | 'lumina'; icon: typeof Sun; label: string }[] = [
  { key: 'lumina', icon: Lightbulb, label: 'Lumina' },
  { key: 'light', icon: Sun, label: 'Light' },
  { key: 'dark', icon: Moon, label: 'Dark' },
  { key: 'warm', icon: Flame, label: 'Warm' },
  { key: 'glass', icon: Sparkles, label: 'Glass' },
  { key: 'system', icon: Monitor, label: 'System' },
];

export function Header() {
  const { setTheme } = useTheme();
  const theme = useUIStore((s) => s.theme);
  const currentIdx = themes.findIndex((t) => t.key === theme);
  const nextTheme = themes[(currentIdx + 1) % themes.length];
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    win.isMaximized().then(setMaximized).catch(() => {});
    let unlisten: (() => void) | null = null;
    win.onResized(() => {
      win.isMaximized().then(setMaximized).catch(() => {});
    }).then((u) => { unlisten = u; }).catch(() => {});
    return () => { unlisten?.(); };
  }, []);

  const iconBtn = 'w-8 h-8 flex items-center justify-center rounded-md text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors duration-150';

  return (
    <header
      className="h-11 px-3 flex items-center shrink-0 select-none bg-transparent"
      data-tauri-drag-region="deep"
    >
      <div className="flex-1" />
      <div className="flex items-center gap-1">
        <SearchBar />
        <div className="w-px h-3.5 bg-[var(--line-hairline)] mx-1.5" aria-hidden="true" />
        <div className="flex items-center gap-0.5">
          <button onClick={() => setTheme(nextTheme.key)} className={iconBtn} title={`主题: ${theme}`} aria-label={`切换主题: ${theme}`}>
            {(() => { const Icon = themes.find((t) => t.key === theme)?.icon || Sun; return <Icon size={14} strokeWidth={1.75} />; })()}
          </button>
          <button onClick={() => hideToTray()} className={iconBtn} title="隐藏到浮窗" aria-label="隐藏到浮窗">
            <PanelBottom size={14} strokeWidth={1.75} />
          </button>
        </div>
        <div className="w-px h-3.5 bg-[var(--line-hairline)] mx-1" aria-hidden="true" />
        <div className="flex items-center gap-0.5">
          <button onClick={() => { getCurrentWindow().minimize().catch(() => {}); }} className={iconBtn} title="最小化" aria-label="最小化">
            <Minus size={13} strokeWidth={1.75} />
          </button>
          <button onClick={() => { getCurrentWindow().toggleMaximize().catch(() => {}); }} className={iconBtn} title={maximized ? '还原' : '最大化'} aria-label={maximized ? '还原' : '最大化'}>
            {maximized ? <Copy size={11} strokeWidth={1.75} /> : <Square size={11} strokeWidth={1.75} />}
          </button>
          <button onClick={() => { getCurrentWindow().close().catch(() => {}); }} className="w-8 h-8 flex items-center justify-center rounded-md text-[var(--ink-tertiary)] hover:bg-[var(--action-danger)] hover:text-[var(--action-danger-ink)] transition-colors duration-150" title="关闭" aria-label="关闭">
            <X size={14} strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </header>
  );
}
