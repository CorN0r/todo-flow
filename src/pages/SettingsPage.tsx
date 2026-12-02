import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Bot,
  Database,
  Info,
  Keyboard,
  PanelBottom,
  SlidersHorizontal,
  Timer,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '../lib/cn';
import { APP_META } from '../lib/appInfo';
import { AiModelSettings } from '../components/ai/AiModelSettings';
import { GeneralSettingsPanel } from '../components/settings/GeneralSettingsPanel';
import { DesktopWidgetSettingsPanel } from '../components/settings/DesktopWidgetSettingsPanel';
import { PomodoroSettingsPanel } from '../components/settings/PomodoroSettingsPanel';
import { ShortcutSettingsPanel } from '../components/settings/ShortcutSettingsPanel';
import { DataSettingsPanel } from '../components/settings/DataSettingsPanel';
import { AboutSettingsPanel } from '../components/settings/AboutSettingsPanel';
import { PageChrome } from '../components/layout/PageShell';
import { useScrollShadow } from '../hooks/useScrollState';

export type SettingsSectionId =
  | 'general'
  | 'desktop'
  | 'focus'
  | 'shortcuts'
  | 'ai'
  | 'data'
  | 'about';

interface SettingsNavItem {
  id: SettingsSectionId;
  label: string;
  summary: string;
  icon: LucideIcon;
}

interface SettingsNavCluster {
  clusterLabel: string;
  items: SettingsNavItem[];
}

const NAV_CLUSTERS: SettingsNavCluster[] = [
  {
    clusterLabel: '基础与桌面',
    items: [
      {
        id: 'general',
        label: '常规',
        summary: '外观主题、开机启动与提醒通知',
        icon: SlidersHorizontal,
      },
      {
        id: 'desktop',
        label: '桌面组件',
        summary: '悬浮球大小与配色、桌面便签管理',
        icon: PanelBottom,
      },
    ],
  },
  {
    clusterLabel: '效率与智能',
    items: [
      {
        id: 'focus',
        label: '番茄钟',
        summary: '专注与休息时长、阶段自动流转',
        icon: Timer,
      },
      {
        id: 'shortcuts',
        label: '快捷键',
        summary: '全局热键与应用内快捷操作',
        icon: Keyboard,
      },
      {
        id: 'ai',
        label: 'AI 模型',
        summary: '模型服务连接、API Key 与默认模型',
        icon: Bot,
      },
    ],
  },
  {
    clusterLabel: '数据与软件',
    items: [
      {
        id: 'data',
        label: '数据与工作区',
        summary: '工作区切换、备份恢复、导出与任务历史',
        icon: Database,
      },
      {
        id: 'about',
        label: '关于',
        summary: '软件版本、运行环境与项目链接',
        icon: Info,
      },
    ],
  },
];

const ALL_NAV_ITEMS: SettingsNavItem[] = NAV_CLUSTERS.flatMap((c) => c.items);
const VALID_SECTIONS = new Set<SettingsSectionId>(ALL_NAV_ITEMS.map((i) => i.id));

const ACTIVE_TAB =
  'bg-[var(--surface-active)] sidebar-selected font-medium text-[var(--ink-primary)]';
const INACTIVE_TAB =
  'text-[var(--ink-secondary)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink-primary)]';

export function SettingsPage({ initialSection }: { initialSection?: SettingsSectionId }) {
  const [searchParams] = useSearchParams();
  const queryTab = searchParams.get('tab') as SettingsSectionId | null;
  const resolvedInitial: SettingsSectionId =
    initialSection ?? (queryTab && VALID_SECTIONS.has(queryTab) ? queryTab : 'general');

  const [activeSection, setActiveSection] = useState<SettingsSectionId>(resolvedInitial);
  const { scrollRef, scrolled, onScroll, resetScroll } = useScrollShadow();
  const currentMeta = ALL_NAV_ITEMS.find((item) => item.id === activeSection) ?? ALL_NAV_ITEMS[0];
  const CurrentIcon = currentMeta.icon;

  const selectSection = (id: SettingsSectionId) => {
    setActiveSection(id);
    resetScroll();
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Fixed Page Title */}
      <PageChrome maxWidthClass="max-w-[920px]" className="pb-5">
        <h3 className="text-[22px] font-semibold tracking-[-0.025em] text-[var(--ink-primary)]">设置</h3>
        <p className="text-[12.5px] text-[var(--ink-tertiary)] mt-1">
          按类别管理外观、桌面组件、效率工具、AI 模型与本地数据
        </p>
      </PageChrome>

      {/* Fixed-height responsive two-column Master-Detail layout */}
      <div className="flex-1 min-h-0 overflow-hidden px-6 md:px-9">
        <div className="h-full max-w-[920px] mx-auto w-full flex flex-col md:flex-row gap-4 md:gap-9 overflow-hidden">
          {/* Single responsive navigation rail (horizontal hidden-scrollbar pills on <md, fixed vertical rail on md+) */}
          <nav
            aria-label="设置导航"
            className="shrink-0 flex flex-col md:w-[196px] md:h-full md:overflow-y-auto scroll-panel gap-4 pb-1 md:pb-6"
          >
            <div
              role="tablist"
              aria-label="设置分类"
              className="flex md:flex-col items-center md:items-stretch gap-1.5 md:gap-5 overflow-x-auto md:overflow-visible scroll-hidden pb-1 md:pb-0 -mx-1 px-1 md:mx-0 md:px-0"
            >
              {NAV_CLUSTERS.map((cluster) => (
                <div
                  key={cluster.clusterLabel}
                  className="flex md:flex-col items-center md:items-stretch gap-1.5 md:gap-0.5 shrink-0"
                >
                  <div className="hidden md:block px-2.5 pb-1.5 text-[11px] font-medium tracking-[0.04em] text-[var(--ink-muted)]">
                    {cluster.clusterLabel}
                  </div>
                  {cluster.items.map((item) => {
                    const Icon = item.icon;
                    const selected = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        id={`settings-tab-${item.id}`}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-controls={`settings-panel-${item.id}`}
                        onClick={() => selectSection(item.id)}
                        className={cn(
                          'flex items-center gap-2 md:gap-2.5 px-2.5 py-1.5 md:py-0 md:h-[32px] md:w-full rounded-lg text-[12.5px] md:text-[13px] whitespace-nowrap transition-colors text-left shrink-0',
                          selected ? ACTIVE_TAB : INACTIVE_TAB,
                        )}
                      >
                        <Icon size={14} className="shrink-0 opacity-75" />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>

            <div className="hidden md:block pt-3 border-t border-[var(--line-hairline)] px-2.5 shrink-0">
              <button
                type="button"
                onClick={() => selectSection('about')}
                className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink-primary)] transition-colors tabular-nums"
              >
                {APP_META.name} v{APP_META.fallbackVersion}
              </button>
            </div>
          </nav>

          {/* Right content area: fixed section header + independent scroll viewport */}
          <div
            id={`settings-panel-${activeSection}`}
            role="tabpanel"
            aria-labelledby={`settings-tab-${activeSection}`}
            className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
          >
            <div
              data-scrolled={scrolled ? 'true' : undefined}
              className="shrink-0 flex items-start gap-2.5 pb-4 border-b border-[var(--line-hairline)] scroll-header-divider"
            >
              <CurrentIcon size={16} className="text-[var(--ink-tertiary)] mt-0.5 shrink-0" />
              <div className="min-w-0">
                <h4 className="text-[15px] font-semibold tracking-[-0.015em] text-[var(--ink-primary)] leading-tight">
                  {currentMeta.label}
                </h4>
                <p className="text-[12px] text-[var(--ink-tertiary)] mt-1 truncate">
                  {currentMeta.summary}
                </p>
              </div>
            </div>

            <div
              ref={scrollRef}
              onScroll={onScroll}
              className="flex-1 min-h-0 overflow-y-auto scroll-page pt-5 pb-12 pr-2"
            >
              <div className="max-w-[640px]">
                {activeSection === 'general' && <GeneralSettingsPanel />}
                {activeSection === 'desktop' && <DesktopWidgetSettingsPanel />}
                {activeSection === 'focus' && <PomodoroSettingsPanel />}
                {activeSection === 'shortcuts' && <ShortcutSettingsPanel />}
                {activeSection === 'ai' && <AiModelSettings />}
                {activeSection === 'data' && <DataSettingsPanel />}
                {activeSection === 'about' && <AboutSettingsPanel />}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
