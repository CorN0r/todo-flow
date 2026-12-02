import { useState, useEffect, useRef, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  CalendarDays, CalendarRange, Settings, Sun, Moon, Monitor,
  PanelLeft, PanelLeftClose, Plus, Search, Sparkles, Flame, Lightbulb,
  ListTodo, Target, BarChart3, Layout, LayoutGrid,
} from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { useShortcutStore } from '../../stores/shortcutStore';
import { useCreateTask } from '../../hooks/useTasks';
import { useTheme } from '../../hooks/useTheme';
import { getShortcutDisplay } from '../../types/shortcuts';
import { todayISO } from '../../lib/date';
import { cn } from '../../lib/cn';

interface Command {
  id: string;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
  action: () => void;
  category: string;
}

export function CommandPalette() {
  const navigate = useNavigate();
  const { commandPaletteOpen, setCommandPaletteOpen, sidebarOpen, toggleSidebar, lastPlannedRange, setTaskViewMode } = useUIStore();
  const shortcutMap = useShortcutStore((s) => s.shortcutMap);
  const { setTheme } = useTheme();
  const createTask = useCreateTask();
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (commandPaletteOpen) {
      setQuery(''); // eslint-disable-line react-hooks/set-state-in-effect
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [commandPaletteOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!commandPaletteOpen) return;
      if (e.key === 'Escape') {
        setCommandPaletteOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [commandPaletteOpen, setCommandPaletteOpen]);

  const commands = useMemo<Command[]>(() => {
    const sidebar = shortcutMap['toggle-sidebar']?.keys || 'Ctrl+B';
    return [
      { id: 'all-tasks', label: '全部任务', icon: <ListTodo size={15} strokeWidth={1.75} />, action: () => navigate('/date/all'), category: '导航' },
      { id: 'my-day', label: '我的一天', icon: <Sun size={15} strokeWidth={1.75} />, action: () => navigate('/myday'), category: '导航' },
      { id: 'planned', label: '计划', icon: <CalendarRange size={15} strokeWidth={1.75} />, action: () => navigate(`/date/${lastPlannedRange}`), category: '导航' },
      { id: 'calendar', label: '日历', icon: <CalendarDays size={15} strokeWidth={1.75} />, action: () => navigate('/calendar'), category: '导航' },
      { id: 'habits', label: '习惯追踪', icon: <Target size={15} strokeWidth={1.75} />, action: () => navigate('/habits'), category: '导航' },
      { id: 'dashboard', label: '数据面板', icon: <BarChart3 size={15} strokeWidth={1.75} />, action: () => navigate('/dashboard'), category: '导航' },
      { id: 'settings', label: '设置', icon: <Settings size={15} strokeWidth={1.75} />, action: () => navigate('/settings'), category: '导航' },
      { id: 'toggle-sidebar', label: sidebarOpen ? '收起侧栏' : '展开侧栏', icon: sidebarOpen ? <PanelLeftClose size={15} strokeWidth={1.75} /> : <PanelLeft size={15} strokeWidth={1.75} />, shortcut: getShortcutDisplay(sidebar), action: toggleSidebar, category: '视图' },
      { id: 'view-kanban', label: '看板视图', icon: <Layout size={15} strokeWidth={1.75} />, action: () => setTaskViewMode('kanban'), category: '视图' },
      { id: 'view-matrix', label: '四象限视图', icon: <LayoutGrid size={15} strokeWidth={1.75} />, action: () => setTaskViewMode('matrix'), category: '视图' },
      { id: 'light', label: '浅色主题', icon: <Sun size={15} strokeWidth={1.75} />, action: () => setTheme('light'), category: '视图' },
      { id: 'dark', label: '深色主题', icon: <Moon size={15} strokeWidth={1.75} />, action: () => setTheme('dark'), category: '视图' },
      { id: 'system-theme', label: '系统主题', icon: <Monitor size={15} strokeWidth={1.75} />, action: () => setTheme('system'), category: '视图' },
      { id: 'lumina', label: '浮光', icon: <Lightbulb size={15} strokeWidth={1.75} />, action: () => setTheme('lumina'), category: '视图' },
      { id: 'warm', label: '温暖石炭', icon: <Flame size={15} strokeWidth={1.75} />, action: () => setTheme('warm'), category: '视图' },
      { id: 'glass', label: '玻璃主题', icon: <Sparkles size={15} strokeWidth={1.75} />, action: () => setTheme('glass'), category: '视图' },
      { id: 'new-task', label: '新建任务', icon: <Plus size={15} strokeWidth={1.75} />, action: () => { createTask.mutate({ title: '新建任务', due_date: todayISO() }); setCommandPaletteOpen(false); }, category: '操作' },
    ];
  }, [navigate, shortcutMap, sidebarOpen, toggleSidebar, setTheme, createTask, setCommandPaletteOpen, lastPlannedRange, setTaskViewMode]);

  const filtered = useMemo(() => {
    if (!query.trim()) return commands;
    const q = query.toLowerCase();
    return commands.filter((c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q));
  }, [query, commands]);

  const activeClamped = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const cmd = filtered[activeClamped];
      if (cmd) { cmd.action(); setCommandPaletteOpen(false); }
    }
  };

  return (
    <AnimatePresence>
      {commandPaletteOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.09, ease: 'easeOut' }}
          role="dialog"
          aria-modal="true"
          aria-label="命令面板"
          className="fixed inset-0 bg-[var(--scrim)] z-[150] flex items-start justify-center pt-[16vh]"
          onClick={() => setCommandPaletteOpen(false)}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.985 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.985 }}
            transition={{ duration: 0.1, ease: [0.23, 1, 0.32, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[460px] popover-surface border rounded-xl overflow-hidden"
          >
            {/* Search input */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--line-hairline)]">
              <Search size={15} strokeWidth={1.75} className="text-[var(--ink-tertiary)] flex-shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
                onKeyDown={handleKeyDown}
                placeholder="输入命令..."
                className="flex-1 bg-transparent text-[14px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-tertiary)]"
              />
              <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-tertiary)] font-mono">esc</kbd>
            </div>

            {/* Command list */}
            <div className="max-h-[320px] overflow-y-auto scroll-popover pl-1.5 pr-0.5 py-1.5">
              {filtered.length === 0 && (
                <p className="text-[13px] text-[var(--ink-tertiary)] text-center py-8">无匹配命令</p>
              )}
              {filtered.map((cmd, i) => (
                <button
                  key={cmd.id}
                  onClick={() => { cmd.action(); setCommandPaletteOpen(false); }}
                  onMouseEnter={() => setActiveIndex(i)}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] transition-colors duration-100 text-left',
                    i === activeClamped
                      ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
                  )}
                >
                  <span className={i === activeClamped ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-tertiary)]'}>
                    {cmd.icon}
                  </span>
                  <span className="flex-1">{cmd.label}</span>
                  {cmd.shortcut && (
                    <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-tertiary)] font-mono">
                      {cmd.shortcut}
                    </kbd>
                  )}
                </button>
              ))}
            </div>

            {/* Footer */}
            <div className="px-4 py-2 border-t border-[var(--line-hairline)] flex items-center gap-4 text-[11px] text-[var(--ink-tertiary)]">
              <span className="flex items-center gap-1"><kbd className="px-1 py-px rounded bg-[var(--surface-recessed)] font-mono text-[10px]">↑↓</kbd><span>导航</span></span>
              <span className="flex items-center gap-1"><kbd className="px-1 py-px rounded bg-[var(--surface-recessed)] font-mono text-[10px]">↵</kbd><span>选择</span></span>
              <span className="flex items-center gap-1"><kbd className="px-1 py-px rounded bg-[var(--surface-recessed)] font-mono text-[10px]">Esc</kbd><span>关闭</span></span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
