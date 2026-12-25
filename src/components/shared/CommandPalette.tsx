import { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  CalendarDays, CalendarRange, Settings, Sun, Moon, Monitor,
  PanelLeft, PanelLeftClose, Plus, Search, Sparkles, Flame, Lightbulb,
  ListTodo, Target, BarChart3, Layout, LayoutGrid, Bell, Repeat,
} from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { useShortcutStore } from '../../stores/shortcutStore';
import { useCreateTask } from '../../hooks/useTasks';
import { useTags } from '../../hooks/useTags';
import { useTheme } from '../../hooks/useTheme';
import { buildInlineNlpSubmission } from '../../hooks/useTaskNlpInput';
import { getRepositories } from '../../domain/repositories/current';
import { getShortcutDisplay } from '../../types/shortcuts';
import { getReminderLabel, todayISO } from '../../lib/date';
import { parseRecurrence } from '../../lib/recurrence';
import { cn } from '../../lib/cn';
import { NlpHighlightInput } from './NlpHighlightInput';

interface Command {
  id: string;
  label: string;
  icon: React.ReactNode;
  shortcut?: string;
  action: () => void;
  category: string;
}

function formatRecShort(raw: string): string {
  const cfg = parseRecurrence(raw);
  if (!cfg) return '重复';
  if (cfg.type === 'daily') return cfg.interval > 1 ? `每${cfg.interval}天` : '每天';
  if (cfg.type === 'weekly') return cfg.interval > 1 ? `每${cfg.interval}周` : '每周';
  if (cfg.type === 'monthly') return cfg.interval > 1 ? `每${cfg.interval}个月` : '每月';
  return cfg.interval > 1 ? `每${cfg.interval}年` : '每年';
}

export function CommandPalette() {
  const navigate = useNavigate();
  const { commandPaletteOpen, setCommandPaletteOpen, openAiIntake, sidebarOpen, toggleSidebar, lastPlannedRange, setTaskViewMode } = useUIStore();
  const shortcutMap = useShortcutStore((s) => s.shortcutMap);
  const { setTheme } = useTheme();
  const createTask = useCreateTask();
  const { data: tags = [] } = useTags();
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
      { id: 'ai-intake', label: 'AI 整理拆解任务', icon: <Sparkles size={15} strokeWidth={1.75} />, action: () => openAiIntake(), category: '操作' },
    ];
  }, [navigate, shortcutMap, sidebarOpen, toggleSidebar, setTheme, createTask, setCommandPaletteOpen, openAiIntake, lastPlannedRange, setTaskViewMode]);

  const filtered = useMemo(() => {
    if (!query.trim()) return commands;
    const q = query.toLowerCase();
    return commands.filter((c) => c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q));
  }, [query, commands]);

  const nlpSubmission = useMemo(() => {
    const trimmed = query.trim();
    if (!trimmed) return null;
    return buildInlineNlpSubmission(trimmed, {
      existingTags: tags,
      defaults: { due_date: todayISO() },
    });
  }, [query, tags]);

  // 当有输入文本且无匹配命令，或包含 NLP 实体时，在末尾提供即时自然语言新建任务入口
  const showQuickCreate = Boolean(
    nlpSubmission && (filtered.length === 0 || nlpSubmission.parsed.spans.length > 0),
  );

  const runQuickCreate = useCallback(() => {
    if (!nlpSubmission) return;
    const { input, reminderOffset } = nlpSubmission;
    if (reminderOffset) {
      createTask.mutate(input, {
        onSuccess: (created) => {
          if (created?.id) {
            getRepositories()
              .reminders?.create({
                taskId: created.id,
                offset: reminderOffset,
                dueDate: input.due_date,
              })
              .catch(() => {});
          }
        },
      });
    } else {
      createTask.mutate(input);
    }
    setCommandPaletteOpen(false);
  }, [nlpSubmission, createTask, setCommandPaletteOpen]);

  const showAiIntakeFromQuery = Boolean(showQuickCreate && query.trim().length > 0);
  const totalItems = filtered.length + (showQuickCreate ? 1 : 0) + (showAiIntakeFromQuery ? 1 : 0);
  const activeClamped = Math.min(activeIndex, Math.max(0, totalItems - 1));

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(i + 1, Math.max(0, totalItems - 1)));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (activeClamped < filtered.length) {
        const cmd = filtered[activeClamped];
        if (cmd) {
          cmd.action();
          setCommandPaletteOpen(false);
        }
      } else if (showQuickCreate && activeClamped === filtered.length) {
        runQuickCreate();
      } else if (showAiIntakeFromQuery && activeClamped === filtered.length + 1) {
        openAiIntake(query.trim());
      }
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
            {/* Search / NLP Quick-Create input */}
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--line-hairline)]">
              <Search size={15} strokeWidth={1.75} className="text-[var(--ink-tertiary)] flex-shrink-0" />
              <NlpHighlightInput
                ref={inputRef}
                value={query}
                spans={nlpSubmission?.parsed.spans ?? []}
                unmatchedTagNames={nlpSubmission?.parsed.unmatchedTagNames ?? []}
                onChange={(e) => { setQuery(e.target.value); setActiveIndex(0); }}
                onKeyDown={handleKeyDown}
                placeholder="输入命令..."
                className="text-[14px] text-[var(--ink-primary)] placeholder:text-[var(--ink-tertiary)]"
              />
              <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-tertiary)] font-mono">esc</kbd>
            </div>

            {/* Command list */}
            <div className="max-h-[320px] overflow-y-auto scroll-popover pl-1.5 pr-0.5 py-1.5">
              {filtered.length === 0 && (
                <p className="text-[12.5px] text-[var(--ink-tertiary)] text-center py-3">无匹配命令</p>
              )}
              {filtered.map((cmd, i) => (
                <button
                  key={cmd.id}
                  type="button"
                  onClick={() => { cmd.action(); setCommandPaletteOpen(false); }}
                  onMouseEnter={() => setActiveIndex(i)}
                  className={cn(
                    'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13.5px] transition-colors duration-100 text-left cursor-pointer',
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

              {showQuickCreate && nlpSubmission && (
                <button
                  type="button"
                  data-testid="command-palette-quick-create"
                  onClick={runQuickCreate}
                  onMouseEnter={() => setActiveIndex(filtered.length)}
                  className={cn(
                    'w-full flex flex-col gap-1 px-2.5 py-2 rounded-lg text-left transition-colors duration-100 cursor-pointer',
                    filtered.length > 0 && 'mt-1 border-t border-[var(--line-hairline)] pt-2.5',
                    activeClamped === filtered.length
                      ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)]'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
                  )}
                >
                  <div className="flex items-center gap-2 text-[13.5px] font-medium">
                    <Plus size={15} strokeWidth={1.75} className="text-[var(--accent-ink)] shrink-0" />
                    <span className="truncate">创建任务：{nlpSubmission.input.title}</span>
                  </div>
                  {(nlpSubmission.input.due_date ||
                    nlpSubmission.input.recurrence ||
                    nlpSubmission.reminderOffset ||
                    nlpSubmission.parsed.tagNames.length > 0) && (
                    <div className="pl-[23px] flex flex-wrap items-center gap-1 text-[11px]">
                      {nlpSubmission.input.due_date && (
                        <span className="px-1.5 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent-ink)] tabular-nums">
                          {nlpSubmission.input.due_date}
                        </span>
                      )}
                      {nlpSubmission.reminderOffset && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)]">
                          <Bell size={10} />
                          {getReminderLabel(nlpSubmission.reminderOffset)}
                        </span>
                      )}
                      {nlpSubmission.input.recurrence && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)]">
                          <Repeat size={10} />
                          {formatRecShort(nlpSubmission.input.recurrence)}
                        </span>
                      )}
                      {nlpSubmission.parsed.tagNames.map((name) => (
                        <span key={name} className="px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-secondary)]">
                          #{name}
                        </span>
                      ))}
                    </div>
                  )}
                </button>
              )}

              {showAiIntakeFromQuery && (
                <button
                  type="button"
                  data-testid="command-palette-ai-intake"
                  onClick={() => openAiIntake(query.trim())}
                  onMouseEnter={() => setActiveIndex(filtered.length + 1)}
                  className={cn(
                    'w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-[13px] text-left transition-colors duration-100 cursor-pointer',
                    activeClamped === filtered.length + 1
                      ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)]',
                  )}
                >
                  <Sparkles size={14} strokeWidth={1.75} className="text-[var(--accent-ink)] shrink-0" />
                  <span className="truncate">交给 AI 整理拆解：{query.trim()}</span>
                </button>
              )}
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
