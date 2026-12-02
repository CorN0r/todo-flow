import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, PanelBottom, RotateCcw } from 'lucide-react';
import { emit, listen } from '@tauri-apps/api/event';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { getRepositories } from '../../domain/repositories/current';
import { invalidateTaskNotes } from '../../lib/queryKeys';
import {
  BADGE_SOURCE_OPTIONS,
  BUBBLE_COLOR_PRESETS,
  BUBBLE_SIZE_PRESETS,
  BUBBLE_SIZE_STEP,
  DEFAULT_BUBBLE_COLORS,
  DEFAULT_BUBBLE_SIZE,
  DRAWER_HANDLE_OPTIONS,
  MAX_BUBBLE_SIZE,
  MIN_BUBBLE_SIZE,
  WIDGET_FORM_OPTIONS,
  clampBubbleSize,
  getBubbleFontSize,
  getGradientWidgetVisual,
  getThemeWidgetVisual,
  parseBadgeSource,
  parseBubbleColors,
  parseBubbleSize,
  parseDrawerHandleStyle,
  parseDrawerSide,
  parseWidgetForm,
  resolveBubbleMode,
  type BubbleAppearanceMode,
  type BubbleColors,
  type DrawerHandleStyle,
  type DrawerSide,
  type WidgetBadgeSource,
  type WidgetForm,
  type WidgetTheme,
} from '../../lib/bubble';
import { cn } from '../../lib/cn';
import { useTaskNotes, useToggleTaskNote } from '../../hooks/useTaskNotes';
import { useTasks } from '../../hooks/useTasks';
import { useUIStore } from '../../stores/uiStore';
import type { NoteStyle } from '../../types/note';
import { SettingsCard, SettingsRow, SettingsSectionHeader, SettingsToggle } from './SettingsPrimitives';

const NOTE_STYLE_LABELS: Record<NoteStyle, string> = { glass: '玻璃', paper: '便签纸', minimal: '极简' };
const MAX_TASK_NOTES = 8;

export function DesktopWidgetSettingsPanel() {
  const appTheme = useUIStore((s) => s.theme) as WidgetTheme;
  const appResolvedTheme = useUIStore((s) => s.resolvedTheme);

  const [widgetEnabled, setWidgetEnabled] = useState(true);
  const [widgetForm, setWidgetForm] = useState<WidgetForm>('bubble');
  const [drawerHandle, setDrawerHandle] = useState<DrawerHandleStyle>('ear');
  const [drawerSide, setDrawerSide] = useState<DrawerSide>('right');
  const [drawerHoverOpen, setDrawerHoverOpen] = useState(true);
  const [bubbleMode, setBubbleMode] = useState<BubbleAppearanceMode>('theme');
  const [bubbleColors, setBubbleColors] = useState<BubbleColors>(DEFAULT_BUBBLE_COLORS);
  const [bubbleSize, setBubbleSize] = useState<number>(DEFAULT_BUBBLE_SIZE);
  const [badgeSource, setBadgeSource] = useState<WidgetBadgeSource>('myday');
  const [showCustom, setShowCustom] = useState(false);
  const [noteDefaultStyle, setNoteDefaultStyle] = useState<NoteStyle>('paper');

  const queryClient = useQueryClient();
  const { data: taskNotes = [] } = useTaskNotes();
  const { data: allTasks = [] } = useTasks();
  const toggleTaskNote = useToggleTaskNote();
  const taskTitleById = new Map(allTasks.map((t) => [t.id, t.title]));

  useEffect(() => {
    const settings = getRepositories().settings;
    settings.get('widget_enabled').then((v) => setWidgetEnabled(v !== '0')).catch(() => {});
    settings.get('widget_form').then((v) => setWidgetForm(parseWidgetForm(v))).catch(() => {});
    settings
      .get('widget_drawer_handle')
      .then((v) => setDrawerHandle(parseDrawerHandleStyle(v)))
      .catch(() => {});
    settings
      .get('widget_drawer_side')
      .then((v) => setDrawerSide(parseDrawerSide(v)))
      .catch(() => {});
    settings
      .get('widget_drawer_hover_open')
      .then((v) => setDrawerHoverOpen(v !== '0'))
      .catch(() => {});
    Promise.all([
      settings.get('widget_bubble_mode').catch(() => null),
      settings.get('widget_bubble_color').catch(() => null),
    ]).then(([rawMode, rawColor]) => {
      setBubbleMode(resolveBubbleMode(rawMode, rawColor));
      setBubbleColors(parseBubbleColors(rawColor));
    });
    settings
      .get('widget_bubble_size')
      .then((raw) => setBubbleSize(parseBubbleSize(raw)))
      .catch(() => {});
    settings
      .get('widget_badge_source')
      .then((raw) => setBadgeSource(parseBadgeSource(raw)))
      .catch(() => {});
    settings
      .get('note_default_style')
      .then((v) => {
        if (v === 'glass' || v === 'paper' || v === 'minimal') setNoteDefaultStyle(v);
      })
      .catch(() => {});
  }, []);

  // 监听跨窗口配置变化（来自悬浮窗右键菜单等）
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
    void reg<boolean>('widget-enabled-changed', () => {
      getRepositories()
        .settings.get('widget_enabled')
        .then((v) => {
          if (!cancelled) setWidgetEnabled(v !== '0');
        })
        .catch(() => {});
    });
    void reg<WidgetForm>('widget-form-changed', (next) => {
      setWidgetForm(parseWidgetForm(next));
    });
    void reg<DrawerSide>('widget-drawer-side-changed', (next) => {
      setDrawerSide(parseDrawerSide(next));
    });
    return () => {
      cancelled = true;
      unlisteners.forEach((u) => u());
    };
  }, []);

  const toggleWidget = (enabled: boolean) => {
    setWidgetEnabled(enabled);
    getRepositories().settings.set('widget_enabled', enabled ? '1' : '0');
    emit('widget-enabled-changed', enabled).catch(() => {});
  };

  const saveWidgetForm = (form: WidgetForm) => {
    setWidgetForm(form);
    getRepositories().settings.set('widget_form', form);
    emit('widget-form-changed', form).catch(() => {});
  };

  const saveDrawerHandle = (handle: DrawerHandleStyle) => {
    setDrawerHandle(handle);
    getRepositories().settings.set('widget_drawer_handle', handle);
    emit('widget-drawer-handle-changed', handle).catch(() => {});
  };

  const saveDrawerSide = (side: DrawerSide) => {
    setDrawerSide(side);
    getRepositories().settings.set('widget_drawer_side', side);
    emit('widget-drawer-side-changed', side).catch(() => {});
  };

  const toggleDrawerHoverOpen = (enabled: boolean) => {
    setDrawerHoverOpen(enabled);
    getRepositories().settings.set('widget_drawer_hover_open', enabled ? '1' : '0');
    emit('widget-drawer-hover-changed', enabled).catch(() => {});
  };

  const saveBubbleMode = (mode: BubbleAppearanceMode) => {
    setBubbleMode(mode);
    getRepositories().settings.set('widget_bubble_mode', mode);
    emit('bubble-mode-changed', mode).catch(() => {});
  };

  const saveBubbleColors = (colors: BubbleColors) => {
    setBubbleColors(colors);
    if (bubbleMode !== 'gradient') {
      setBubbleMode('gradient');
      getRepositories().settings.set('widget_bubble_mode', 'gradient');
      emit('bubble-mode-changed', 'gradient').catch(() => {});
    }
    getRepositories().settings.set('widget_bubble_color', JSON.stringify(colors));
    emit('bubble-color-changed', colors).catch(() => {});
  };

  const saveBubbleSize = (next: number) => {
    const clamped = clampBubbleSize(next);
    setBubbleSize(clamped);
    getRepositories().settings.set('widget_bubble_size', String(clamped));
    emit('bubble-size-changed', clamped).catch(() => {});
  };

  const saveBadgeSource = (source: WidgetBadgeSource) => {
    setBadgeSource(source);
    getRepositories().settings.set('widget_badge_source', source);
    emit('widget-badge-source-changed', source).catch(() => {});
  };

  // open_task_note 后端幂等:窗口已存在则 show+focus,即"定位"
  const handleLocateNote = async (taskId: string) => {
    try {
      await getRepositories().taskNotes.open(taskId);
      invalidateTaskNotes(queryClient);
    } catch (e) {
      toast.error(String(e));
    }
  };

  const themeVisual = getThemeWidgetVisual(appTheme, appResolvedTheme);
  const previewVisual =
    bubbleMode === 'gradient' ? getGradientWidgetVisual(bubbleColors) : themeVisual;

  return (
    <div className="space-y-6">
      {/* 桌面悬浮窗 */}
      <section>
        <SettingsSectionHeader
          title="桌面悬浮窗"
          description="主窗口隐藏到托盘时显示为桌面伴随组件，展开支持钉住常驻与主窗共存"
        />
        <SettingsCard divided>
          <SettingsRow
            icon={<PanelBottom size={16} />}
            title="显示悬浮窗"
            description="关闭主窗口时最小化为桌面悬浮伴侣，随时查看、勾选与自然语言快录待办"
            control={
              <SettingsToggle
                checked={widgetEnabled}
                onChange={toggleWidget}
                ariaLabel="显示悬浮窗"
              />
            }
          />

          {widgetEnabled && (
            <>
              {/* 黄金三态选择器 */}
              <div className="px-4 py-3.5 space-y-2.5">
                <div>
                  <div className="text-[13px] font-medium text-[var(--ink-primary)]">桌面形态</div>
                  <p className="text-[11.5px] text-[var(--ink-tertiary)] mt-0.5">
                    三种收起形态共享同一套展开面板、NLP 快录与番茄融合控制
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="桌面悬浮窗形态">
                  {WIDGET_FORM_OPTIONS.map((opt) => {
                    const active = widgetForm === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        data-testid={`widget-form-${opt.key}`}
                        onClick={() => saveWidgetForm(opt.key)}
                        className={cn(
                          'flex flex-col items-start gap-2 p-2.5 rounded-xl border text-left transition-colors cursor-pointer',
                          active
                            ? 'border-[var(--ink-primary)] bg-[var(--surface-selected)] text-[var(--ink-primary)]'
                            : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                        )}
                      >
                        {/* 微型形态示意图 */}
                        <div className="w-full h-10 rounded-lg bg-[var(--surface-elevated)] border border-[var(--line-hairline)] relative overflow-hidden flex items-center justify-center">
                          {opt.key === 'bubble' && (
                            <span
                              className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold tabular-nums"
                              style={{
                                background: themeVisual.background,
                                color: themeVisual.textColor,
                                border: themeVisual.border,
                              }}
                            >
                              4
                            </span>
                          )}
                          {opt.key === 'drawer' && (
                            <div className="absolute right-0 inset-y-1.5 flex items-center">
                              <span
                                className="w-3.5 h-7 rounded-l-md flex items-center justify-center text-[9px] font-bold tabular-nums"
                                style={{
                                  background: themeVisual.solidFill,
                                  color: themeVisual.textColor,
                                }}
                              >
                                4
                              </span>
                            </div>
                          )}
                          {opt.key === 'ticker' && (
                            <div
                              className="w-[82%] h-5 rounded-full px-1.5 flex items-center gap-1 border border-[var(--line-subtle)] bg-[var(--surface-window)]"
                            >
                              <span className="w-2 h-2 rounded-full border border-[var(--ink-tertiary)] shrink-0" />
                              <span className="h-1.5 flex-1 rounded-full bg-[var(--line-subtle)]" />
                              <span className="text-[8px] font-semibold text-[var(--ink-secondary)] tabular-nums">4</span>
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="text-[12px] font-medium leading-tight">{opt.label}</div>
                          <div className="text-[10.5px] text-[var(--ink-tertiary)] mt-0.5 leading-snug">
                            {opt.hint}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 形态专属设置：精工悬浮球 */}
              {widgetForm === 'bubble' && (
                <>
                  {/* 悬浮球大小 */}
                  <div className="px-4 py-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[13px] font-medium text-[var(--ink-primary)]">悬浮球大小</div>
                        <p className="text-[11.5px] text-[var(--ink-tertiary)] mt-0.5">
                          低分辨率或小尺寸屏幕可调小至 28–40px，调节后即时生效
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className="text-[12px] font-semibold tabular-nums px-2 py-0.5 rounded-md bg-[var(--surface-recessed)] text-[var(--ink-primary)]"
                          data-testid="bubble-size-value"
                        >
                          {bubbleSize} px
                        </span>
                        {bubbleSize !== DEFAULT_BUBBLE_SIZE && (
                          <button
                            type="button"
                            onClick={() => saveBubbleSize(DEFAULT_BUBBLE_SIZE)}
                            className="inline-flex items-center gap-1 text-[11px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors"
                            title="恢复默认大小"
                          >
                            <RotateCcw size={11} />
                            恢复默认
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      {/* Live preview */}
                      <div
                        className="w-[76px] h-[76px] rounded-xl border border-dashed border-[var(--line-subtle)] bg-[var(--surface-recessed)]/50 flex items-center justify-center shrink-0"
                        aria-label="悬浮球实时预览"
                      >
                        <div
                          data-testid="bubble-size-preview"
                          className="rounded-full flex items-center justify-center transition-[width,height] duration-150 select-none"
                          style={{
                            width: bubbleSize,
                            height: bubbleSize,
                            background: previewVisual.background,
                            border: previewVisual.border,
                            boxShadow: previewVisual.boxShadow,
                          }}
                        >
                          <span
                            className="font-bold leading-none tabular-nums"
                            style={{
                              color: previewVisual.textColor,
                              fontSize: getBubbleFontSize(bubbleSize, 1),
                            }}
                          >
                            5
                          </span>
                        </div>
                      </div>

                      {/* Presets & slider */}
                      <div className="flex-1 min-w-0 space-y-3">
                        <div className="grid grid-cols-4 gap-1.5">
                          {BUBBLE_SIZE_PRESETS.map((preset) => {
                            const active = bubbleSize === preset.size;
                            return (
                              <button
                                key={preset.label}
                                type="button"
                                onClick={() => saveBubbleSize(preset.size)}
                                title={preset.hint}
                                aria-pressed={active}
                                className={cn(
                                  'px-2 py-1.5 rounded-lg text-center border transition-colors',
                                  active
                                    ? 'border-[var(--ink-primary)] bg-[var(--surface-selected)] text-[var(--ink-primary)] font-medium'
                                    : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                                )}
                              >
                                <div className="text-[12px] leading-tight">{preset.label}</div>
                                <div className="text-[10px] opacity-75 tabular-nums mt-0.5">{preset.size}px</div>
                              </button>
                            );
                          })}
                        </div>

                        <div className="flex items-center gap-2.5">
                          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums shrink-0">{MIN_BUBBLE_SIZE}px</span>
                          <input
                            type="range"
                            aria-label="悬浮球大小"
                            min={MIN_BUBBLE_SIZE}
                            max={MAX_BUBBLE_SIZE}
                            step={BUBBLE_SIZE_STEP}
                            value={bubbleSize}
                            onChange={(e) => saveBubbleSize(Number(e.target.value))}
                            className="flex-1 accent-[var(--action-primary)] cursor-pointer h-1.5"
                          />
                          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums shrink-0">{MAX_BUBBLE_SIZE}px</span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 悬浮球外观风格：跟随主题 / 渐变色 */}
                  <div className="px-4 py-3.5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="text-[13px] text-[var(--ink-primary)] font-medium block">
                          气泡外观
                        </span>
                        <p className="text-[11.5px] text-[var(--ink-tertiary)] mt-0.5">
                          默认随 6 套主题自动切换精工材质，也可选渐变预设或自定义三色
                        </p>
                      </div>
                      <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--surface-recessed)] shrink-0">
                        {(
                          [
                            ['theme', '跟随主题'],
                            ['gradient', '渐变色'],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            data-testid={`bubble-mode-${mode}`}
                            aria-pressed={bubbleMode === mode}
                            onClick={() => saveBubbleMode(mode)}
                            className={cn(
                              'px-2.5 py-1 rounded-md text-[12px] transition-colors cursor-pointer',
                              bubbleMode === mode
                                ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs font-medium'
                                : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {bubbleMode === 'gradient' && (
                      <div className="pt-1">
                        <div className="flex items-start justify-between gap-2 mb-2">
                          {BUBBLE_COLOR_PRESETS.map((p) => {
                            const isSelected =
                              bubbleColors.from === p.colors.from && bubbleColors.to === p.colors.to;
                            return (
                              <button
                                key={p.label}
                                type="button"
                                onClick={() => saveBubbleColors(p.colors)}
                                className="flex flex-col items-center gap-1 cursor-pointer group"
                              >
                                <div
                                  className={cn(
                                    'w-8 h-8 rounded-full transition-shadow',
                                    isSelected &&
                                      'ring-2 ring-[var(--ink-primary)] ring-offset-2 ring-offset-[var(--surface-elevated)]',
                                  )}
                                  style={{
                                    background: `linear-gradient(135deg, ${p.colors.from}, ${p.colors.via}, ${p.colors.to})`,
                                  }}
                                />
                                <span className="text-[11px] text-[var(--ink-tertiary)] group-hover:text-[var(--ink-primary)] transition-colors">
                                  {p.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={() => setShowCustom(!showCustom)}
                          className="flex items-center gap-1 text-[11.5px] text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)] transition-colors mt-1.5"
                        >
                          {showCustom ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                          自定义渐变色
                        </button>

                        {showCustom && (
                          <div className="mt-2.5 pt-2.5 border-t border-[var(--line-hairline)]">
                            <div
                              className="w-full h-5 rounded-full mb-2.5"
                              style={{
                                background: `linear-gradient(135deg, ${bubbleColors.from}, ${bubbleColors.via}, ${bubbleColors.to})`,
                              }}
                            />
                            <div className="flex items-center gap-4">
                              {(['from', 'via', 'to'] as const).map((key) => (
                                <div key={key} className="flex items-center gap-1.5">
                                  <span className="text-[11px] text-[var(--ink-tertiary)]">
                                    {key === 'from' ? '起' : key === 'via' ? '中' : '终'}
                                  </span>
                                  <label
                                    className="w-6 h-6 rounded-full cursor-pointer block relative border border-black/10 dark:border-white/15"
                                    style={{ backgroundColor: bubbleColors[key] }}
                                  >
                                    <input
                                      type="color"
                                      value={bubbleColors[key]}
                                      onChange={(e) =>
                                        saveBubbleColors({ ...bubbleColors, [key]: e.target.value })
                                      }
                                      className="absolute opacity-0 w-0 h-0 pointer-events-none"
                                    />
                                  </label>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}

              {/* 形态专属设置：侧边抽屉条 */}
              {widgetForm === 'drawer' && (
                <>
                  <div className="px-4 py-3.5 space-y-2.5">
                    <div>
                      <div className="text-[13px] font-medium text-[var(--ink-primary)]">贴边拉手样式</div>
                      <p className="text-[11.5px] text-[var(--ink-tertiary)] mt-0.5">
                        支持拖至屏幕左缘或右缘自动镜像贴合，上下拖动可自由调节停靠高度
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {DRAWER_HANDLE_OPTIONS.map((opt) => {
                        const active = drawerHandle === opt.key;
                        return (
                          <button
                            key={opt.key}
                            type="button"
                            data-testid={`drawer-handle-${opt.key}`}
                            aria-pressed={active}
                            onClick={() => saveDrawerHandle(opt.key)}
                            className={cn(
                              'flex items-center gap-3 p-2.5 rounded-xl border text-left transition-colors cursor-pointer',
                              active
                                ? 'border-[var(--ink-primary)] bg-[var(--surface-selected)] text-[var(--ink-primary)]'
                                : 'border-[var(--line-hairline)] bg-[var(--surface-recessed)]/50 text-[var(--ink-secondary)] hover:text-[var(--ink-primary)] hover:bg-[var(--surface-hover)]',
                            )}
                          >
                            <div className="w-11 h-11 rounded-lg bg-[var(--surface-elevated)] border border-[var(--line-hairline)] relative flex items-center justify-end overflow-hidden shrink-0">
                              {opt.key === 'ear' ? (
                                <svg width="14" height="36" viewBox="0 0 14 36">
                                  <path
                                    d="M 14 0 C 14 6, 0 8, 0 13 L 0 23 C 0 28, 14 30, 14 36 Z"
                                    fill={themeVisual.solidFill}
                                    stroke={themeVisual.stroke}
                                    strokeWidth="1"
                                  />
                                </svg>
                              ) : (
                                <svg width="26" height="16" viewBox="0 0 26 16">
                                  <path
                                    d="M 6 0 L 26 0 L 26 16 L 6 16 L 0 12 L 4 8 L 0 4 Z"
                                    fill={themeVisual.ribbonFill}
                                  />
                                </svg>
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-[12px] font-medium leading-tight">{opt.label}</div>
                              <div className="text-[10.5px] text-[var(--ink-tertiary)] mt-0.5 leading-snug">
                                {opt.hint}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <SettingsRow
                    title="停靠屏边"
                    description="支持停靠在屏幕左缘或右缘，也可直接把展开的抽屉拖到另一侧边缘自动吸附"
                    control={
                      <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--surface-recessed)]">
                        {(
                          [
                            ['left', '左屏边'],
                            ['right', '右屏边'],
                          ] as const
                        ).map(([side, label]) => (
                          <button
                            key={side}
                            type="button"
                            data-testid={`drawer-side-${side}`}
                            aria-pressed={drawerSide === side}
                            onClick={() => saveDrawerSide(side)}
                            className={cn(
                              'px-2.5 py-1 rounded-md text-[12px] transition-colors cursor-pointer',
                              drawerSide === side
                                ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs font-medium'
                                : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    }
                  />

                  <SettingsRow
                    title="悬停屏边自动滑出"
                    description="关闭后需单击拉手才会展开侧边抽屉，避免鼠标经过边缘时误触发"
                    control={
                      <SettingsToggle
                        checked={drawerHoverOpen}
                        onChange={toggleDrawerHoverOpen}
                        ariaLabel="悬停屏边自动滑出"
                      />
                    }
                  />
                </>
              )}

              {/* 形态专属提示：当前聚焦条 */}
              {widgetForm === 'ticker' && (
                <div className="px-4 py-3 text-[12px] text-[var(--ink-tertiary)] leading-relaxed">
                  当前聚焦浮动条开箱即用：直接点左侧圆圈勾选即可自动翻页至下一项待办；拖到屏幕上沿吸附可当「顶部灵动条」，拖到底部即「底部聚焦条」。
                </div>
              )}

              {/* 公共设置：计数口径 */}
              <SettingsRow
                title="角标数字统计口径"
                description="锁定悬浮球、抽屉拉手与聚焦条的待办计数来源，不随临时切换标签跳变"
                control={
                  <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--surface-recessed)]">
                    {BADGE_SOURCE_OPTIONS.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        data-testid={`badge-source-${opt.key}`}
                        aria-pressed={badgeSource === opt.key}
                        onClick={() => saveBadgeSource(opt.key)}
                        className={cn(
                          'px-2 py-1 rounded-md text-[11.5px] transition-colors cursor-pointer',
                          badgeSource === opt.key
                            ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs font-medium'
                            : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                }
              />
            </>
          )}
        </SettingsCard>
      </section>

      {/* 桌面便签 */}
      <section>
        <SettingsSectionHeader
          title="桌面便签"
          description="将重点任务固定到桌面，可随时查看进度与倒计时"
          trailing={
            <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[var(--surface-recessed)] text-[var(--ink-secondary)] tabular-nums">
              {taskNotes.length}/{MAX_TASK_NOTES}
            </span>
          }
        />

        {taskNotes.length >= MAX_TASK_NOTES && (
          <div className="mb-2.5 px-3 py-2 rounded-lg bg-[var(--signal-warning-soft)] text-[12px] text-[var(--signal-warning)]">
            便签数量已达上限
          </div>
        )}

        <SettingsCard divided>
          <SettingsRow
            title="新建便签默认皮肤"
            description="仅对后续新建的桌面便签生效，已有便签可在右键菜单单独切换"
            control={
              <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-[var(--surface-recessed)]">
                {(Object.keys(NOTE_STYLE_LABELS) as NoteStyle[]).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setNoteDefaultStyle(s);
                      getRepositories().settings.set('note_default_style', s);
                    }}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-[12px] transition-colors',
                      noteDefaultStyle === s
                        ? 'bg-[var(--surface-elevated)] text-[var(--ink-primary)] shadow-xs font-medium'
                        : 'text-[var(--ink-tertiary)] hover:text-[var(--ink-primary)]',
                    )}
                  >
                    {NOTE_STYLE_LABELS[s]}
                  </button>
                ))}
              </div>
            }
          />

          {taskNotes.length === 0 ? (
            <div className="px-4 py-4">
              <p className="text-[12px] text-[var(--ink-muted)]">
                还没有固定的便签。在任务右键菜单里选择『固定到桌面』即可创建。
              </p>
            </div>
          ) : (
            taskNotes.map((note) => {
              const status = [
                note.always_on_top ? '置顶中' : '',
                note.collapsed ? '已折叠' : '',
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <div key={note.task_id} className="flex items-center gap-3 px-4 py-3">
                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] text-[var(--ink-primary)] font-medium truncate">
                      {taskTitleById.get(note.task_id) ?? '（任务已删除）'}
                    </div>
                    <div className="text-[11px] text-[var(--ink-muted)] mt-0.5">
                      {NOTE_STYLE_LABELS[note.style]}
                      {status && ` · ${status}`}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleLocateNote(note.task_id)}
                    className="flex-shrink-0 text-[12px] px-2.5 py-1 rounded-md text-[var(--ink-primary)] hover:bg-[var(--surface-hover)] transition-colors"
                  >
                    定位
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleTaskNote(note.task_id, true)}
                    className="flex-shrink-0 text-[12px] px-2.5 py-1 rounded-md text-[var(--signal-danger)] hover:bg-[var(--signal-danger-soft)] transition-colors"
                  >
                    取消固定
                  </button>
                </div>
              );
            })
          )}
        </SettingsCard>
      </section>
    </div>
  );
}
