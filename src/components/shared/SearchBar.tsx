import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { cn } from '../../lib/cn';
import { getTasks } from '../../lib/db';
import { useUIStore } from '../../stores/uiStore';
import { Portal } from './Portal';
import type { Task } from '../../types/task';

export function SearchBar() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Task[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [isOpen, setIsOpen] = useState(false);
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const theme = useUIStore((s) => s.theme);
  const isGlass = theme === 'glass';
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    const timer = setTimeout(async () => {
      if (query.length < 2) {
        setResults([]);
        setTotalCount(0);
        return;
      }
      try {
        const tasks = await getTasks({ search_query: query, include_children: true });
        if (mountedRef.current) {
          const list = Array.isArray(tasks) ? tasks : [];
          setTotalCount(list.length);
          setResults(list.slice(0, 8));
        }
      } catch (err) {
        if (mountedRef.current) {
          console.error('[SearchBar] search failed:', err);
          setResults([]);
        }
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [query]);

  const handleSelect = (task: Task) => {
    setSelectedTaskId(task.id);
    setIsOpen(false);
    setQuery('');
    if (task.tag_ids && task.tag_ids.length > 0) {
      navigate(`/tag/${task.tag_ids[0]}`);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, results.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && results[selectedIndex]) {
      handleSelect(results[selectedIndex]);
    } else if (e.key === 'Escape') {
      setIsOpen(false);
      setQuery('');
    }
  };

  return (
    <>
      <button
        onClick={() => setIsOpen(true)}
        className="flex items-center gap-2 text-[12px] text-[var(--ink-tertiary)] hover:text-[var(--ink-secondary)] h-7 px-2.5 rounded-md border border-[var(--line-hairline)] bg-[var(--surface-recessed)]/60 hover:bg-[var(--surface-hover)] hover:border-[var(--line-subtle)] transition-colors duration-150 min-w-[176px]"
      >
        <Search size={13} strokeWidth={1.75} />
        <span className="flex-1 text-left">搜索任务...</span>
        <kbd className="text-[10px] px-1 py-px rounded bg-[var(--surface-elevated)] border border-[var(--line-hairline)] text-[var(--ink-tertiary)] font-mono flex-shrink-0">
          /
        </kbd>
      </button>

      {isOpen && (
        <Portal>
          <div className={`fixed inset-0 z-[200] ${isGlass ? 'bg-black/45 backdrop-blur-sm' : 'bg-[var(--scrim)]'}`} onClick={() => setIsOpen(false)} aria-hidden="true" />
          <div className="fixed top-[18%] left-1/2 -translate-x-1/2 w-[500px] max-w-[90vw] rounded-xl popover-surface border z-[200] overflow-hidden">
            <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--line-hairline)]">
              <Search size={15} strokeWidth={1.75} className="text-[var(--ink-tertiary)]" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setSelectedIndex(0); }}
                onKeyDown={handleKeyDown}
                placeholder="搜索任务..."
                className="flex-1 bg-transparent text-[14px] text-[var(--ink-primary)] outline-none placeholder:text-[var(--ink-tertiary)]"
                autoFocus
                role="combobox"
                aria-expanded={isOpen}
                aria-autocomplete="list"
                aria-controls="search-results-list"
              />
              {query && (
                <button onClick={() => setQuery('')} className="p-1 rounded-md hover:bg-[var(--surface-hover)] transition-colors">
                  <X size={14} className="text-[var(--ink-tertiary)]" />
                </button>
              )}
              <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--surface-recessed)] text-[var(--ink-tertiary)] font-mono">
                ESC
              </kbd>
            </div>
            <div className="max-h-[380px] overflow-y-auto scroll-popover pl-1.5 pr-0.5 py-1.5">
              {results.length === 0 && query.length >= 2 && (
                <p className="text-[13px] text-[var(--ink-tertiary)] text-center py-10">
                  未找到 &ldquo;{query}&rdquo; 相关任务
                </p>
              )}
              {results.length > 0 && (
                <div role="listbox" id="search-results-list" className="px-2.5 py-1.5 section-label">
                  任务 · {results.length}{totalCount > 8 ? ` / ${totalCount}` : ''} 条
                </div>
              )}
              {results.map((task, i) => (
                <button
                  key={task.id}
                  onClick={() => handleSelect(task)}
                  role="option"
                  aria-selected={i === selectedIndex}
                  className={cn(
                    'w-full text-left px-2.5 py-2 flex items-center gap-2.5 text-[13.5px] rounded-lg transition-colors duration-150',
                    i === selectedIndex
                      ? 'bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                      : 'text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                  )}
                >
                  <span
                    className={cn(
                      'w-1.5 h-1.5 rounded-full flex-shrink-0',
                      task.is_completed ? 'bg-[var(--ink-muted)]' : 'bg-[var(--ink-primary)]',
                    )}
                  />
                  <span className={cn(
                    'flex-1 truncate',
                    task.is_completed && 'line-through text-[var(--ink-tertiary)]',
                  )}>
                    {task.title}
                  </span>
                  {task.due_date && (
                    <span className="text-[11px] tabular-nums text-[var(--ink-tertiary)] flex-shrink-0">{task.due_date}</span>
                  )}
                </button>
              ))}
            </div>
            {query.length < 2 && (
              <div className="py-10 text-center">
                <Search size={24} strokeWidth={1.4} className="mx-auto mb-2.5 text-[var(--ink-muted)]" />
                <p className="text-[13px] text-[var(--ink-tertiary)]">
                  输入至少 2 个字符进行搜索
                </p>
              </div>
            )}
            <div className="flex items-center justify-end px-4 py-2.5 border-t border-[var(--line-hairline)]">
              {totalCount > 8 ? (
                <button
                  onClick={() => {
                    navigate(`/search?q=${encodeURIComponent(query)}`);
                    setIsOpen(false);
                    setQuery('');
                  }}
                  className="text-[11.5px] font-medium text-[var(--accent-ink)] hover:text-[var(--ink-primary)] transition-colors"
                >
                  显示全部 {totalCount} 条结果 →
                </button>
              ) : (
                <button
                  onClick={() => {
                    navigate(query.length >= 2 ? `/search?q=${encodeURIComponent(query)}` : '/search');
                    setIsOpen(false);
                    setQuery('');
                  }}
                  className="text-[11.5px] font-medium text-[var(--accent-ink)] hover:text-[var(--ink-primary)] transition-colors"
                >
                  更多筛选条件 →
                </button>
              )}
            </div>
          </div>
        </Portal>
      )}
    </>
  );
}
