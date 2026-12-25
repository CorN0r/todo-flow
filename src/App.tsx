import { useEffect, Suspense, lazy } from 'react';
import { MemoryRouter, Navigate, Routes, Route, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster, toast } from 'sonner';
import { listen } from '@tauri-apps/api/event';
import './i18n';
import { useLanguage } from './i18n/useLanguage';
import { getRepositories } from './domain/repositories/current';
import { invalidateTasks, invalidateTask, invalidateTags, invalidateHabits, invalidateDashboardStats, invalidateTaskNotes } from './lib/queryKeys';
import { Sidebar } from './components/layout/Sidebar';
import { Header } from './components/layout/Header';
import { TaskDetailPanel } from './components/layout/TaskDetailPanel';
import { WidgetPage } from './pages/WidgetPage';
import { PomodoroWidgetPage } from './pages/PomodoroWidgetPage';
import { NotePage } from './pages/NotePage';
import { ReminderAlertPage } from './pages/ReminderAlertPage';
import { CommandPalette } from './components/shared/CommandPalette';
import { AiIntakeDialog } from './components/ai/AiIntakeDialog';
import { BulkActionBar } from './components/shared/BulkActionBar';
import { OnboardingOverlay } from './components/shared/OnboardingOverlay';
import { MobileApp } from './mobile/MobileApp';
import { Loader2 } from 'lucide-react';
import { usePomodoroSync } from './hooks/usePomodoroSync';
import { ErrorBoundary } from './components/shared/ErrorBoundary';
import { useTheme } from './hooks/useTheme';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { useUIStore, type TaskViewMode } from './stores/uiStore';
import { usePomodoroStore } from './stores/pomodoroStore';
import { useShortcutStore } from './stores/shortcutStore';
import { getBrowserInitialEntryRoute } from './platform/appSurface';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

// 非首屏路由懒加载，减小入口 bundle
const CalendarPage = lazy(() => import('./pages/CalendarPage').then((m) => ({ default: m.CalendarPage })));
const TagPage = lazy(() => import('./pages/TagPage').then((m) => ({ default: m.TagPage })));
const SettingsPage = lazy(() => import('./pages/SettingsPage').then((m) => ({ default: m.SettingsPage })));
const DateFilterPage = lazy(() => import('./pages/DateFilterPage').then((m) => ({ default: m.DateFilterPage })));
const MyDayPage = lazy(() => import('./pages/MyDayPage').then((m) => ({ default: m.MyDayPage })));
const HabitPage = lazy(() => import('./pages/HabitPage').then((m) => ({ default: m.HabitPage })));
const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })));
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })));
const ReviewPage = lazy(() => import('./pages/ReviewPage').then((m) => ({ default: m.ReviewPage })));
const PomodoroFullscreen = lazy(() => import('./components/shared/PomodoroFullscreen').then((m) => ({ default: m.PomodoroFullscreen })));

function PomodoroSync() {
  usePomodoroSync();
  return null;
}

// 旧的四象限、看板页面地址:落到“全部任务”并启用对应的视图
function LegacyViewRedirect({ view }: { view: TaskViewMode }) {
  useEffect(() => {
    useUIStore.getState().setTaskViewMode(view);
  }, [view]);
  return <Navigate to="/date/all" replace />;
}

// 主区域的页面路由。地址只表达“看哪一批任务”,用哪种视图看是全局状态(uiStore.taskViewMode)
export function MainRoutes() {
  return (
    <Suspense fallback={
      <div className="h-full flex items-center justify-center text-[var(--ink-tertiary)]">
        <Loader2 className="w-6 h-6 animate-spin" />
      </div>
    }>
      <Routes>
        {/* 独立的“今天”页面已并入“计划 › 今天”和“我的一天” */}
        <Route path="/" element={<Navigate to="/myday" replace />} />
        <Route path="/kanban" element={<LegacyViewRedirect view="kanban" />} />
        <Route path="/matrix" element={<LegacyViewRedirect view="matrix" />} />
        <Route path="/calendar/*" element={<CalendarPage />} />
        <Route path="/myday" element={<MyDayPage />} />
        <Route path="/date/:filter" element={<DateFilterPage />} />
        <Route path="/tag/:tagId" element={<TagPage />} />
        <Route path="/habits" element={<HabitPage />} />
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/search" element={<SearchPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/pomodoro" element={<PomodoroFullscreen />} />
        <Route path="/focus-stats" element={<Navigate to="/dashboard" state={{ tab: 'focus' }} replace />} />
        <Route path="/review" element={<ReviewPage />} />
      </Routes>
    </Suspense>
  );
}

function GlobalThemeSync() {
  useTheme();
  return null;
}

const SELF_THEMED_ROUTES = new Set(['/widget', '/pomodoro-widget', '/note']);

function AppLayout() {
  const { pathname } = useLocation();
  const managesOwnTheme = SELF_THEMED_ROUTES.has(pathname);

  return (
    <>
      {!managesOwnTheme && <GlobalThemeSync />}
      <Routes>
        <Route path="/widget" element={<WidgetPage />} />
        <Route path="/pomodoro-widget" element={<PomodoroWidgetPage />} />
        <Route path="/note" element={<NotePage />} />
        <Route path="/reminder-alert" element={<ReminderAlertPage />} />
        <Route path="/mobile/*" element={<MobileApp />} />
        <Route path="*" element={<MainLayout />} />
      </Routes>
    </>
  );
}

function MainLayout() {
  const theme = useUIStore((s) => s.theme);
  const resolvedTheme = useUIStore((s) => s.resolvedTheme);
  const isGlass = theme === 'glass';
  const isWarm = theme === 'warm';
  const setShowQuickAdd = useUIStore((s) => s.setShowQuickAdd);
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // 切换主导航页面时自动退出整理模式，防止跨页残留
  useEffect(() => {
    if (useUIStore.getState().organizeMode) {
      useUIStore.getState().exitOrganizeMode();
    }
  }, [pathname]);

  useKeyboardShortcuts({
    onNewTask: () => setShowQuickAdd(true),
    onPomodoroStart: () => {
      const store = usePomodoroStore.getState();
      if (!store.sessionStartTime) {
        const selectedId = useUIStore.getState().selectedTaskId;
        store.startTimer(selectedId, selectedId ? '' : '番茄钟');
      }
    },
  });

  useEffect(() => {
    let unlisten2: (() => void) | null = null;
    let unlisten3: (() => void) | null = null;
    let cancelled = false;

    (async () => {
      const u2 = await listen('task-changed', () => {
        invalidateTasks(queryClient);
        // 详情查询键是 ['task', id],不在 ['tasks'] 前缀内;不一起失效的话
        // AI 采纳子任务等后端写入后,任务详情的子任务列表不会即时刷新
        invalidateTask(queryClient);
        invalidateTags(queryClient);
        invalidateHabits(queryClient);
        invalidateDashboardStats(queryClient);
      });
      // 便签行增删/置顶/皮肤/折叠变更时即时刷新(如系统方式销毁便签、其它窗口改动)
      const u3 = await listen('task-notes-changed', () => {
        invalidateTaskNotes(queryClient);
      });
      if (cancelled) {
        u2();
        u3();
        return;
      }
      unlisten2 = u2;
      unlisten3 = u3;
    })();

    return () => {
      cancelled = true;
      unlisten2?.();
      unlisten3?.();
    };
  }, []);

  // 启动时要告知用户的事,例如激活的工作区打不开而回退到了另一个
  useEffect(() => {
    if (getRepositories().platform.kind !== 'desktop') return;
    let cancelled = false;
    try {
      void Promise.resolve(getRepositories().settings.getStartupNotice())
        .then((notice) => {
          if (!cancelled && notice) toast.warning(notice, { duration: 12000 });
        })
        .catch(() => { /* 读不到就不提示 */ });
    } catch { /* 读不到就不提示 */ }
    return () => { cancelled = true; };
  }, []);


  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let unlistenOpenTask: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      const u = await listen('navigate-to-settings', () => {
        navigate('/settings');
      });
      const uTask = await listen<{ taskId?: string }>('open-task-in-main', (event) => {
        const taskId = event.payload?.taskId;
        if (!taskId) return;
        useUIStore.getState().setSelectedTaskId(taskId);
        navigate('/myday');
      });
      if (cancelled) {
        u();
        uTask();
        return;
      }
      unlisten = u;
      unlistenOpenTask = uTask;
    })();
    return () => {
      cancelled = true;
      unlisten?.();
      unlistenOpenTask?.();
    };
  }, [navigate]);

  const hasBackdrop = isGlass || isWarm;

  return (
    <div
      className={`flex h-screen overflow-hidden text-[var(--ink-primary)] relative ${hasBackdrop ? 'bg-transparent' : 'bg-[var(--surface-canvas)]'}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Glass theme — luminous sapphire & crystal-iris aurora backdrop for real frosted refraction */}
      {isGlass && (
        <>
          <div className="fixed inset-0 z-0 pointer-events-none"
            style={{
              background: 'linear-gradient(135deg, #161830 0%, #152346 36%, #103766 72%, #191B38 100%)',
            }}
          />
          <div className="fixed inset-0 z-0 pointer-events-none opacity-50"
            style={{
              background: 'radial-gradient(ellipse 56% 50% at 16% 36%, rgba(124,112,248,0.22) 0%, transparent 60%), radial-gradient(ellipse 48% 42% at 84% 18%, rgba(86,142,235,0.14) 0%, transparent 56%), radial-gradient(ellipse 54% 46% at 54% 86%, rgba(108,96,232,0.16) 0%, transparent 58%)',
            }}
          />
        </>
      )}
      {/* Warm theme — smoked walnut-charcoal study gradient with soft brass hearth glow */}
      {isWarm && (
        <>
          <div className="fixed inset-0 z-0 pointer-events-none"
            style={{
              background: 'linear-gradient(140deg, #171411 0%, #1B1815 52%, #201C18 100%)',
            }}
          />
          <div className="fixed inset-0 z-0 pointer-events-none"
            style={{
              background: 'radial-gradient(ellipse 65% 50% at 82% 12%, rgba(207, 160, 76, 0.075) 0%, transparent 65%)',
            }}
          />
        </>
      )}
      <div className="relative z-10 flex h-full w-full">
        <ErrorBoundary>
          <Sidebar />
        </ErrorBoundary>
        <div className="flex flex-1 flex-col min-w-0">
          <ErrorBoundary>
            <Header />
          </ErrorBoundary>
          <main className={`flex-1 min-h-0 overflow-hidden ${hasBackdrop ? 'bg-transparent' : 'bg-[var(--surface-canvas)]'}`}>
            <div className="h-full w-full overflow-hidden">
              <ErrorBoundary>
                <MainRoutes />
              </ErrorBoundary>
            </div>
          </main>
        </div>
        <TaskDetailPanel />
        <ErrorBoundary><CommandPalette /></ErrorBoundary>
        <ErrorBoundary><AiIntakeDialog /></ErrorBoundary>
        <ErrorBoundary><BulkActionBar /></ErrorBoundary>
        <ErrorBoundary><OnboardingOverlay /></ErrorBoundary>
      </div>
      <PomodoroSync />
      <Toaster
        position="bottom-right"
        theme={resolvedTheme}
        toastOptions={{
          style: {
            background: 'var(--surface-popover)',
            color: 'var(--ink-primary)',
            border: '1px solid var(--popover-border)',
            boxShadow: 'var(--popover-shadow)',
          },
        }}
      />
    </div>
  );
}

function App() {
  const { loadSavedLanguage } = useLanguage();
  useEffect(() => { loadSavedLanguage(); }, [loadSavedLanguage]);

  // 在应用启动时加载快捷键配置
  const loadShortcuts = useShortcutStore((s) => s.load);
  useEffect(() => { loadShortcuts(); }, [loadShortcuts]);

  return (
    <MemoryRouter initialEntries={[getBrowserInitialEntryRoute()]}>
      <QueryClientProvider client={queryClient}>
        <AppLayout />
      </QueryClientProvider>
    </MemoryRouter>
  );
}

export default App;
