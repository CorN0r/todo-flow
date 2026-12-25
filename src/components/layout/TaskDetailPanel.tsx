import { useState, useRef, useCallback, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { X, GripVertical } from 'lucide-react';
import { useUIStore } from '../../stores/uiStore';
import { TaskDetail } from '../tasks/TaskDetail';
import { ErrorBoundary } from '../shared/ErrorBoundary';

const PANEL_WIDTH_KEY = 'taskDetailPanelWidth';
const DEFAULT_WIDTH = 560;
const MIN_WIDTH = 400;
const MAX_WIDTH = 800;

function getSavedWidth(): number {
  try {
    const saved = localStorage.getItem(PANEL_WIDTH_KEY);
    if (saved) {
      const n = parseInt(saved, 10);
      if (n >= MIN_WIDTH && n <= MAX_WIDTH) return n;
    }
  } catch { /* localStorage 不可用时忽略 */ }
  return DEFAULT_WIDTH;
}

function saveWidth(width: number) {
  try {
    localStorage.setItem(PANEL_WIDTH_KEY, String(width));
  } catch { /* 忽略 */ }
}

export function TaskDetailPanel() {
  const location = useLocation();
  const selectedTaskId = useUIStore((s) => s.selectedTaskId);
  const setSelectedTaskId = useUIStore((s) => s.setSelectedTaskId);
  const theme = useUIStore((s) => s.theme);
  const taskViewMode = useUIStore((s) => s.taskViewMode);
  const organizeMode = useUIStore((s) => s.organizeMode);
  const isGlass = theme === 'glass';
  // 一体式视图仅在任务清单类页面（我的一天 / 计划 / 全部任务 / 标签页）内联右侧详情；
  // 整理模式下或在日历、数据面板、搜索等页面仍应正常弹出侧边详情面板
  const isUnifiedHostRoute =
    location.pathname === '/myday' ||
    location.pathname.startsWith('/date/') ||
    location.pathname.startsWith('/tag/');
  const isOpen = !!selectedTaskId && !(taskViewMode === 'unified' && isUnifiedHostRoute && !organizeMode);

  const [width, setWidth] = useState(() => getSavedWidth());
  const draggingRef = useRef(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(0);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    draggingRef.current = true;
    startXRef.current = e.clientX;
    startWidthRef.current = width;
    document.body.style.cursor = 'ew-resize';
    document.body.style.userSelect = 'none';
  }, [width]);

  useEffect(() => {
    const onMouseMove = (e: MouseEvent) => {
      if (!draggingRef.current) return;
      const delta = startXRef.current - e.clientX;
      const newWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, startWidthRef.current + delta));
      setWidth(newWidth);
    };
    const onMouseUp = () => {
      if (draggingRef.current) {
        draggingRef.current = false;
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        setWidth((w) => { saveWidth(w); return w; });
      }
    };
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);
    return () => {
      document.removeEventListener('mousemove', onMouseMove);
      document.removeEventListener('mouseup', onMouseUp);
    };
  }, []);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          {/* Quiet scrim */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            className={`fixed inset-0 z-30 ${isGlass ? 'bg-black/45 backdrop-blur-[2px]' : 'bg-[var(--scrim)]'}`}
            onClick={() => setSelectedTaskId(null)}
          />

          {/* Panel: critically damped spring, machined hairline border; static shell keeps handle & close fixed */}
          <motion.aside
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 36, stiffness: 380 }}
            style={{ width, boxShadow: isGlass ? undefined : 'var(--panel-shadow)' }}
            className={`fixed right-0 top-0 h-full border-l z-40 flex flex-col overflow-hidden ${isGlass ? 'glass-panel-strong border-[var(--line-subtle)]' : 'bg-[var(--surface-elevated)] border-[var(--line-hairline)]'}`}
          >
            {/* Left resize handle: pinned to static aside so it stays reachable at any scroll offset */}
            <div
              onMouseDown={onMouseDown}
              className="absolute left-0 top-0 bottom-0 w-[6px] cursor-ew-resize z-50 group"
              title="拖拽调整面板宽度"
            >
              <div className="absolute inset-y-0 left-0 w-[2px] bg-transparent group-hover:bg-[var(--line-strong)] transition-colors" />
              <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-9 rounded-full bg-[var(--surface-recessed)] border border-[var(--line-subtle)] opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                <GripVertical size={11} className="text-[var(--ink-tertiary)]" />
              </div>
            </div>

            {/* Close button: pinned to static aside (top-5 right-7, h-7) and always reachable even if ErrorBoundary triggers */}
            <button
              type="button"
              onClick={() => setSelectedTaskId(null)}
              className="absolute top-5 right-7 z-20 w-7 h-7 rounded-md flex items-center justify-center text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors pressable cursor-pointer"
              aria-label="关闭"
              title="关闭面板"
            >
              <X size={15} strokeWidth={1.8} />
            </button>

            {/* Editorial detail canvas: TaskDetail owns fixed header/tabs + independent scroll viewport */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
              <ErrorBoundary>
                <TaskDetail key={selectedTaskId} hasExternalClose />
              </ErrorBoundary>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
