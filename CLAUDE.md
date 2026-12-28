# CLAUDE.md

This file provides authoritative engineering guidance for Claude Code and developers working in this repository.

## Project Overview

TodoFlow is a local-first Windows desktop TODO & focus management app built with **Tauri v2** (Rust backend + Win32 native window integration) and **React 19 / TypeScript** frontend, backed by bundled **SQLite (WAL mode)**. It also includes an Android mobile preview shell (`src/mobile/`) and local-first sync client (`src/sync-client/`) sharing the same `src/domain/` repository contracts, plus a bundled dual-purpose MCP stdio server / CLI binary (`todoflow-mcp`).

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Desktop shell | Tauri v2 (`2.11+`, Rust + `windows` 0.61 Win32 APIs) |
| Frontend | React 19 + TypeScript 6 + Vite 8 |
| Styling | Tailwind CSS v4 (`@import "tailwindcss"` in `src/index.css`, semantic CSS variables, no tailwind config file) |
| State — server | TanStack Query v5 |
| State — client | Zustand v5 |
| Routing | react-router-dom v7 (`MemoryRouter`) |
| Database | SQLite via `rusqlite` 0.32 (bundled, WAL mode, schema `user_version = 20`) |
| Rich text | TipTap 2 / ProseMirror |
| Drag & virtual list | `@dnd-kit` + `@tanstack/react-virtual` |
| Icons / Toast / Motion | `lucide-react`, `sonner`, `motion` |
| Notifications / OS | `tauri-plugin-notification`, `tauri-plugin-autostart`, `tauri-plugin-global-shortcut`, `keyring` (Windows Credential Manager) |
| Agent / AI | `rmcp` 3 (stdio MCP server), `clap` 4, `reqwest` 0.12 (`rustls-tls` + streaming) |
| i18n | `react-i18next` (keys defined; desktop UI primarily uses Simplified Chinese) |

---

## Common Commands

```bash
npm run dev                 # Vite dev server on port 1420
npm run tauri dev           # Tauri dev mode (Rust backend + Vite frontend)
npm run build               # TypeScript check (tsc -b) + Vite production build
npm run tauri build         # Full NSIS release build (auto-bundles todoflow-mcp.exe)
npm run tauri:fast          # Fast dev-release profile build
npm test                    # Run full Vitest suite (vitest run)
npm run test:smoke          # Fast smoke subset (utils, TaskCard, stores)
npm run test:visual         # Visual snapshot matrix tests (src/test/visual)
npm run test:updated-snapshots # Update Vitest snapshots
npm run test:rust           # Rust tests (cd src-tauri && cargo test: lib + integration + mcp_stdio E2E)
npm run test:all            # Frontend coverage + Rust tests
npm run lint                # ESLint (flat config)
npm run check               # Full self-check script (tsc, ESLint, Vitest, cargo test, cargo clippy -D warnings)
npm run analyze             # Bundle analysis (ANALYZE=true build + scripts/analyze-bundle.mjs)

# Manual live-network acceptance suites (real DB + real Windows credentials):
cd src-tauri && cargo test --test ai_acceptance -- --ignored --nocapture
cd src-tauri && cargo test --test review_acceptance -- --ignored --nocapture
```

### Dev & Verification Pitfalls (CRITICAL)

- **Port 1420 conflicts**: Kill lingering processes before launching dev:
  ```powershell
  taskkill /F /IM todo-flow.exe; Start-Sleep -Seconds 1; npx tauri dev
  ```
- **Multi-WebView HMR limitation**: Vite HMR does NOT reliably update `widget`, `pomodoro`, `reminder-alert`, or `note-*` windows (separate WebViews). After editing `WidgetPage.tsx`, `PomodoroWidgetPage.tsx`, `ReminderAlertPage.tsx`, `NotePage.tsx`, or `NoteCard.tsx`, kill and restart the process.
- **Frontend verification MUST use `npx tauri dev`**: Plain `cargo build` embeds the stale `dist/` snapshot via `tauri.localhost` (ignoring Vite). In-app `Ctrl+R` / `F5` are blocked; refreshing = restarting the app.
- **`tauri dev` runs TWO `todo-flow.exe` processes by design**: See `workspace/dev_handover.rs` below (the ~10 MB anchor process keeps the dev session alive across workspace restarts). Do not mistake the anchor for a leaked process.

---

## Multi-Window Architecture

TodoFlow creates **four fixed Tauri WebView windows** in `src-tauri/src/lib.rs` plus dynamic **desktop note windows**:

| Window | Label | Route Query | Initial Logical Size | Key Flags |
|--------|-------|-------------|----------------------|-----------|
| **main** | `"main"` | `/` | 1200×800 (min 800×500) | `visible: false` at startup (restored via `window-state.json` before `show()`), `decorations(false)`, close hides to tray |
| **widget** | `"widget"` | `/?widget=1` | 356×492 (min 28×28) | `decorations(false)`, `always_on_top(true)`, `transparent(true)`, `shadow(false)`, `skip_taskbar(true)`, `resizable(false)` |
| **pomodoro** | `"pomodoro"` | `/?pomodoro=1` | 208×212 | `decorations(false)`, `always_on_top(true)`, `transparent(true)`, `shadow(false)`, `skip_taskbar(true)`, `resizable(true)` |
| **reminder-alert** | `"reminder-alert"` | `/?reminder=1` | 420×380 | `decorations(false)`, `always_on_top(true)`, `skip_taskbar(true)`, `resizable(false)`, centered, close prevented → hide |
| **note** | `note-<taskId>` | `/?note=<taskId>` | 280×auto (collapsed 280×36) | `decorations(false)`, `transparent(true)`, `skip_taskbar(true)`, Win32 desktop-layer or topmost per row |

`src/platform/appSurface.ts` maps query params to `/widget`, `/pomodoro-widget`, `/note`, `/reminder-alert`, or `/mobile/*`. Separate WebViews have **independent React trees, Zustand stores, QueryCaches, and DOM** — all cross-window coordination uses Tauri events (`emit` / `emit_to` / `listen`):

| Event | Direction | Purpose |
|-------|-----------|---------|
| `theme-changed` | main → widget, pomodoro | Sync active theme across windows |
| `task-changed` | broadcast / db_watcher | Task mutations or external DB writes; invalidate task/tag/stats caches |
| `task-notes-changed` | broadcast | `task_notes` insert/delete/pin/style/collapse changes |
| `note-style-changed` | main → `note-<id>` | Hot-swap desktop note skin |
| `note-interact` | note ↔ note | Mousedown broadcast so other notes dismiss open context menus |
| `alerts-updated` | Rust reminder thread → reminder-alert | New due reminders enqueued; alert window refreshes & chimes only on unseen IDs |
| `pomodoro-state` | main → widget, pomodoro | Broadcast timer snapshot (1s ticks + phase/config changes) |
| `pomodoro-request-state` | widget / pomodoro → main | Request immediate state snapshot on mount |
| `pomodoro-control` | widget / pomodoro → main | Control actions (`pause`/`resume`/`skip`/`reset`/`stop`) |
| `pomodoro-enter-fullscreen` | Rust → pomodoro | Trigger fullscreen state inside pomodoro window |
| `widget-shown` | Rust → widget | Widget revealed (tray hide / close X / fullscreen exit); reconcile compact bounds |
| `widget-visibility-changed` | Rust → all | Track widget visibility across main & settings |
| `widget-enabled-changed` | Settings / menu ↔ widget | Sync `widget_enabled` |
| `widget-form-changed` | Settings / menu ↔ widget | Switch `bubble` / `drawer` / `ticker` |
| `widget-drawer-handle-changed` | Settings → widget | Switch drawer handle `ear` / `ribbon` |
| `widget-drawer-side-changed` | Settings / menu ↔ widget | Dock drawer to `left` / `right` monitor edge |
| `widget-drawer-hover-changed` | Settings → widget | Toggle hover-to-open for drawer |
| `widget-pinned-changed` | Menu / panel ↔ Settings | Toggle pin coexistence with main window |
| `widget-badge-source-changed` | Settings → widget | Switch badge source (`myday`/`today`/`overdue`/`all`) |
| `bubble-mode-changed` | Settings → widget | Switch bubble appearance (`theme` / `gradient`) |
| `bubble-color-changed` | Settings → widget | Sync custom 3-stop gradient `{from, via, to}` |
| `bubble-size-changed` | Settings → widget | Sync bubble diameter (28–64px) & compact bounds |
| `open-task-in-main` | Rust (`show_main_from_widget`) → main | Open and select specific `taskId` in main window |
| `navigate-to-settings` | Tray menu → main | Navigate main window to `/settings` |
| `ai-request-progress` | Rust → main (`emit_to` only) | Streaming delta tagged with `request_id`; never broadcast |

---

## Desktop Widget — Golden 3-Forms & Window Stability

Implemented in `src/pages/WidgetPage.tsx`, `src/components/widget/*`, `src/lib/bubble.ts`, `src/lib/windowGeometry.ts`, `src/lib/widgetTasks.ts`, and `src-tauri/src/commands/widget_commands.rs`.

### Golden 3-Forms (`widget_form`)

1. **`bubble`（精工悬浮球）**: 28–64px (`MIN_BUBBLE_SIZE`..`MAX_BUBBLE_SIZE`, default 48px), `theme` mode adapts visual dial tokens to all 6 app themes (`getThemeWidgetVisual`), `gradient` mode supports 5 presets + custom 3-stop colors. Automatically morphs into a **dynamic progress capsule** (`WIDGET_PILL_CARD` 220×44) while a Pomodoro session is running.
2. **`drawer`（侧边抽屉条）**: Docks to `left` or `right` monitor edge with two handle styles (`ear` 连弧索引签 48×136 window / `ribbon` 燕尾书签 74×64 window), optional hover-to-open (`widget_drawer_hover_open`), and vertical drag repositioning.
3. **`ticker`（当前聚焦条）**: Single-row 340×44 floating bar (`WidgetFocusTicker`) surfacing the top actionable task for 0-expand checkbox completion and auto-advance; snaps cleanly to top or bottom screen edges.

All three forms share a unified expanded panel (`WIDGET_EXPANDED_CARD` 320×456) featuring:
- **Zero-clipping shadow canvas**: `WIDGET_WINDOW_PADDING = 18` logical px padding around card bounds (drawer omits outer padding on the docked screen edge).
- **Pin coexistence (`widget_pinned`)**: When pinned, showing the main window via tray / shortcut / `show_main_from_widget` does NOT hide the widget (`hide_widget_if_unpinned`).
- **88% translucent toggle (`widget_opacity`)**, NLP quick-add (`WidgetQuickAdd` with IME protection), interactive Pomodoro control bar (`WidgetPomodoroBar`), hover task actions (`WidgetTaskRow`), keyboard nav, and native right-click menu (`show_widget_context_menu` with a **single app-level `app.on_menu_event` handler** registered once in `lib.rs` to prevent listener leaks).

### Critical Window Coordination Invariants

- **Win32 atomic `set_widget_bounds`**: On Windows, resizing + moving via separate `set_size` + `set_position` flashes intermediate frames. `widget_commands::set_widget_bounds` executes a single Win32 `SetWindowPos(..., SWP_NOZORDER | SWP_NOACTIVATE)` call with fallback.
- **OS cursor hover watchdog (`isCursorInsideWidgetWindow`)**: Transparent WebView2 + `backdrop-filter` causes CSS `:hover` and `mouseleave` to misfire when the mouse sits still or leaves fast. Drawer collapse checks real OS `cursorPosition()` against `outerPosition()` + `outerSize()`.
- **HiDPI corner placement**: `compute_default_corner_physical_pos` multiplies logical dimensions and margins by monitor `scale_factor` against `monitor.work_area()` physical coordinates.
- **Pomodoro fusion & fullscreen handoff**:
  - When `widget` is visible, `show_pomodoro_window` is a no-op (the widget carries Pomodoro via capsule/ticker/bar to prevent duplicate windows).
  - Entering fullscreen (`enter_pomodoro_fullscreen`) temporarily hides the visible widget (tracking `WIDGET_HIDDEN_FOR_POMO_FULLSCREEN`) so topmost widgets never cover fullscreen focus; `exit_pomodoro_fullscreen` / `hide_pomodoro_window` restores the widget without corrupting saved coordinates.
- **Midnight local date rollover**: `WidgetPage` schedules a timer via `msUntilNextMidnight()` so "today / overdue" queries never go stale past 00:00.

---

## Desktop Notes & Windows Z-Order Engine

Pin any task as a frameless transparent desktop sticky note (`task_notes` table, PK `task_id`, `MAX_NOTES = 8`).

### WebView2 Lifecycle Rules (MUST OBEY)

1. **NEVER `destroy()` any WebView2 window in this process.** Destroying any WebView2 window causes subsequent `WebviewWindowBuilder::build()` calls to **deadlock the Windows STA main thread** (wry#583 / wry#1665). `close_task_note` = `hide` + DB row delete; `CloseRequested` on notes and `reminder-alert` calls `api.prevent_close()` + `hide()`. Hidden zombie windows are expected and cleaned up on process exit.
2. **`open_task_note` MUST remain `async fn`.** Synchronous Tauri commands execute on the main thread and deadlock `WebviewWindowBuilder::build()`. Calling `build()` inside `setup()` at startup is safe because the event loop has not begun pumping messages yet.
3. **Drag region semantics**: Bare `data-tauri-drag-region` is `self`-only (only clicking the exact element drags); `data-tauri-drag-region="deep"` covers descendants (auto-excluding interactive elements like `button`/`a`/`input`).
4. **Drag regions swallow `click`**: Starting OS modal window drag consumes `mouseup`/`click`. Never put clickable expand targets inside a drag region.
5. **DOM `focus`/`blur` on standalone small windows is unreliable**: Use `note-interact` event broadcast to dismiss menus on sibling notes.
6. **Dynamic capabilities**: `src-tauri/capabilities/default.json` matches `"note-*"` for dynamic note labels.

### Windows Desktop Layer Management (`src-tauri/src/note_window.rs` & `note_window/windows.rs`)

Rebuilt in `note_window/windows.rs` (all operations dispatched to the UI thread via `run_on_main_thread`, cleaned up in `lib.rs::on_exit` via `note_window::shutdown()`):

- **Non-topmost notes (`always_on_top == false`) live on the desktop layer** — above desktop icons, below ordinary apps, immune to focus stealing and `Win+D` minimize:
  - Applies `WS_EX_TOOLWINDOW` (strips `WS_EX_APPWINDOW`) and installs a Win32 window subclass (`SetWindowSubclass` → `note_proc`) that injects `SWP_NOZORDER` on `WM_WINDOWPOSCHANGING` so clicking or dragging an embedded note never lifts it above application windows.
  - Maintains a hidden bottom-most reference `Static` window (`"TodoFlow desktop note reference"`), installs `SetWinEventHook(EVENT_SYSTEM_FOREGROUND)` plus a 150ms poll timer to inspect Explorer's `SHELLDLL_DefView` icon host (`Progman` / `WorkerW`).
  - Switches notes between `Layer::BelowApps` (`HWND_BOTTOM`) during normal work and `Layer::AboveDesktop` (just behind the backmost topmost window, restoring `IsIconic` notes via `SW_SHOWNOACTIVATE`) when Show Desktop (`Win+D`) raises Explorer's desktop host.
- **Topmost notes (`always_on_top == true`)** are removed from desktop-layer tracking and placed at `HWND_TOPMOST`.

### Note Frontend Structure

- `src/pages/NotePage.tsx` (ResizeObserver auto-height, skin-matched loading state, capture-phase outside-click listener for context menu, temporary window height expansion while context menu is open) + `src/components/notes/NoteCard.tsx` (3 independent skins `glass`/`paper`/`minimal`, **does NOT follow app theme**; default skin from `note_default_style`, default `paper`) + `src/lib/noteCountdown.ts`.
- Outer wrapper padding around transparent card MUST remain ≥ shadow blur radius (`14px`) to avoid dark clipped edges.

---

## Theme Semantic Token System & WCAG AA Invariants

**DO NOT hardcode hex colors like `bg-[#7C72F6]` or `text-[#9CA3AF]` in components.** The entire app uses a **CSS semantic variable token system** defined in `src/index.css` across 6 themes (`light`, `dark`, `system`, `lumina`, `warm`, `glass`):

| Theme | Selector | Aesthetic | Canvas Base | Primary Action / Accent |
|-------|----------|-----------|-------------|-------------------------|
| **Light** | `:root` | Cool Daylight Studio (冷灰极简) | `#F7F8FA` | `#171B24` / `#2D5480` |
| **Dark** | `.dark` | Precision Obsidian Slate (曜石冷静) | `#131720` | `#E6ECF5` / `#84A9DC` |
| **Lumina** | `.lumina` | Warm Paper & Slate Blue (暖纸雾岩蓝) | `#F6F3ED` | `#305A84` |
| **Warm** | `.warm` | Smoked Bronze & Charcoal (烟熏古铜金) | `#1B1815` | `#CFA04C` |
| **Glass** | `.glass` | Deep Sea Indigo Glass (深海琉璃紫) | `#152346` | `#6E5EE8` |
| **System** | matches OS | Follows `prefers-color-scheme` | Light / Dark | Light / Dark |

### Core Token Families (`src/index.css`)

- **Surfaces**: `--surface-window`, `--surface-sidebar`, `--surface-elevated`, `--surface-recessed`, `--surface-popover` (strictly opaque `alpha = 1`), `--surface-overlay-solid` (opaque), `--surface-hover`, `--surface-active`, `--surface-selected`, `--task-card-bg`, `--pomo-overlay`, `--toggle-thumb`
- **Ink**: `--ink-primary`, `--ink-subtask`, `--ink-secondary`, `--ink-tertiary`, `--ink-muted`
- **Borders & Shadows**: `--line-hairline`, `--line-subtask`, `--line-subtle`, `--line-strong`, `--popover-border`, `--popover-shadow`, `--card-shadow`, `--card-shadow-expanded`, `--panel-shadow`
- **Actions & Accents**: `--action-primary`, `--action-primary-hover`, `--action-primary-ink`, `--action-danger`, `--action-danger-ink`, `--accent-ink`, `--accent-soft`, `--accent-ring`, `--check-done-bg`, `--check-done-ink`
- **Priority & Signals**: `--priority-0`..`--priority-4` (mapped via `src/lib/priority.ts` `PRIORITY_CSS_VAR`), `--signal-danger`, `--signal-danger-soft`, `--signal-danger-border`, `--signal-warning`, `--signal-warning-soft`, `--signal-info`, `--signal-success`, `--signal-success-soft`
- **Overdue treatment**: Light themes (`light`, `lumina`) preserve unstained clean paper (`--overdue-wash: none`, `--overdue-border: var(--line-hairline)`, `--overdue-check-bg: transparent`); dark themes (`dark`, `warm`, `glass`) use subtle luminous gradient wash and `--overdue-check-bg: var(--signal-danger-soft)`.

### Mandatory Contrast & Surface Guards

- **Guard test `src/test/themeTokens.test.ts`**: Parses all 5 concrete theme blocks in `src/index.css` and enforces:
  1. Matching `color-scheme` (`light` vs `dark`) and strictly opaque `--surface-popover` / `--surface-overlay-solid` (`alpha === 1`).
  2. **WCAG AA ≥ 4.5:1** contrast for danger chips, solid danger buttons (`--action-danger-ink` on `--action-danger`), and `--priority-1`..`--priority-4` against both `--task-card-bg` and `--surface-elevated`.
  3. Unchecked toggle thumb (`--toggle-thumb`) separation ≥ 1.5:1 against `--line-strong` (prevents invisible switches in Glass theme).
  4. Light-theme clean paper vs dark-theme luminous overdue wash invariants.
- **Popovers & Dialogs (`src/components/workspace/popupSurface.ts`)**:
  - Menus without a dimmed backdrop MUST use `.popover-surface border` (or `menuSurface()`), NEVER paired with `bg-*` or `glass-panel` utilities (utilities override `@layer base`). Guard: `src/components/workspace/popupSurface.test.ts`.
  - Dialogs over a dimmed scrim use `dialogSurface(isGlass)` (`glass-panel-strong` in glass, elevated solid surface otherwise).
- **Selected navigation items**: Use `.sidebar-selected` (defined per theme in `src/index.css`, measured ≥ 5:1 contrast; guarded by `Sidebar.test.tsx` / `WorkspaceSwitcher.test.tsx` + `src/test/contrast.ts`).
- **Sonner `<Toaster>`**: Bound to `theme={resolvedTheme}` and styled with `--surface-popover`, `--ink-primary`, `--popover-border`, `--popover-shadow` in `src/App.tsx`.
- **Coding style**: Use `cn()` for conditional class merging, Simplified Chinese for all UI copy, no JSDoc spam on trivial helpers, avoid premature abstraction.

---

## PageShell Layout & 4-Tier Quiet Scrollbar System

Pages no longer rely on a single `<main>` outer scroll wrapper. Instead, `<main>` is a fixed viewport container and each page owns a fixed chrome header + independent scroll viewport using **`src/components/layout/PageShell.tsx`** and **`src/hooks/useScrollState.ts`**:

- **`PageChrome`**: Fixed header region (`shrink-0 pt-4 scroll-header-divider`) that reveals a subtle hairline + shadow when `scrolled` is true (via `useScrollShadow()`).
- **`PageScrollViewport`**: Independent scrollable body (`flex-1 min-h-0 overflow-y-auto scroll-page`). Uses pixel-aligned padding pair (`PAGE_CHROME_PAD = 'px-6 md:px-9'` vs `PAGE_SCROLL_PAD = 'pl-6 pr-[10px] md:pl-9 md:pr-[22px]'`) to compensate for `.scroll-page`'s 14px `scrollbar-gutter: stable` so centered `max-w-*` content aligns to the exact pixel with the fixed header above.
- **`PageCanvasBody`**: Fixed-height canvas container (`flex-1 min-h-0 flex flex-col overflow-hidden`) for internally scrolling views (Unified, Kanban, Matrix, Calendar, Settings master-detail).
- **`PageStateWrapper`**: Full-height padded wrapper for loading skeletons and error states.
- **Never use `calc(100vh - Npx)`**: Always chain `h-screen` → `flex` → `flex-1 min-h-0`.

### 4-Tier Quiet Scrollbar Classes (`src/index.css`)

`src/main.tsx` activates global scroll observation (`useScrollState.ts`), which toggles `data-scrolling="true"` on the active scrolling container so quiet scrollbars wake smoothly during scroll:

| Tier | Class | Hitbox / Behavior | Use Case |
|------|-------|-------------------|----------|
| L1 | `.scroll-page` | 14px hitbox, 6px pill, `scrollbar-gutter: stable`, `overscroll-behavior: contain` | Primary page & task detail viewports |
| L2 | `.scroll-panel` | 12px hitbox, **invisible at rest**, wakes on hover / focus-within / `data-scrolling` | Sidebar, Kanban columns, Matrix quadrants, Widget list, Settings nav rail |
| L3 | `.scroll-popover` | 10px compact inset pill | Dropdowns, popovers, dialogs, horizontal charts |
| L4 | `.scroll-hidden` | Scrollbar completely hidden | Narrow responsive pills & mobile horizontal filter rails |

---

## Project Structure

```
src/
├── components/
│   ├── ai/            AiModelSettings (incl. 1-click sequential 3-step verify), AiIntakeDialog,
│   │                  BreakdownPanel, PolishPanel, useElapsedSeconds
│   ├── attachments/   AttachmentZone, ImageLightbox
│   ├── calendar/      MonthView, WeekView, DayView (7-day load strip), CalendarBacklogRail
│   ├── layout/        Sidebar, Header, PageShell, TaskDetailPanel
│   ├── myday/         MyDayActionCard, MyDayAiPanel, MyDayFocusPlan
│   ├── notes/         NoteCard (3 independent skins: glass/paper/minimal)
│   ├── settings/      GeneralSettingsPanel, DesktopWidgetSettingsPanel, PomodoroSettingsPanel,
│   │                  ShortcutSettingsPanel, DataSettingsPanel, AboutSettingsPanel, SettingsPrimitives
│   ├── shared/        CommandPalette (w/ NLP quick-create), SearchBar, DatePicker (DateTimePickerSurface),
│   │                  NlpHighlightInput, RecurrencePicker, ReminderList, ReminderPicker,
│   │                  RichTextEditor, RichTextViewer, PageTitle, BulkActionBar, KeyCapture,
│   │                  ShortcutEditor, TaskStatusFilterControl, PomodoroFullscreen,
│   │                  OnboardingOverlay, ErrorBoundary, Portal, EmptyState, LoadingSkeleton
│   ├── tasks/         TaskCard, TaskList, VirtualTaskList, TaskQuickAdd, TaskViewBody,
│   │                  TaskDetail (fixed header + content/progress tabs + inline subtask creator),
│   │                  UnifiedLayout, KanbanBoard (folding scroll / dual-pane pin), MatrixBoard,
│   │                  BoardTaskCard, PlannedWorkspace (5 windows / 7-day strip / overdue shelf),
│   │                  OrganizeWorkspace, OrganizeContextMenus,
│   │                  StickyWall, StickyNote, ExpandedNote, taskCardContext (HideMyDayBadgeContext),
│   │                  SubtaskActionMenu (+ SubtaskStatusButton), SubtaskDateChip,
│   │                  SubtaskDescription, SubtaskReminderButton, progress/ProgressTab
│   ├── widget/        WidgetBubble, WidgetDrawerHandle, WidgetFocusTicker, WidgetPomodoroBar,
│   │                  WidgetQuickAdd, WidgetTaskRow, types
│   └── workspace/     WorkspaceSwitcher, WorkspaceManagerDialog, RecoverFromBackupDialog, popupSurface
├── domain/            Cross-platform contracts: models/, repositories/, adapters/ (desktop, memory, platformServices)
├── hooks/             useTasks, useTags, useHabits, useAttachments, useTaskNotes, useWorkspaces,
│                      useAiModels (incl. useVerifyAiModelAll), useProgress, useCalendarEvents,
│                      useDesktopTaskStatusFilter, useTaskNlpInput, useScrollState, useTheme,
│                      useKeyboardShortcuts, usePomodoroSync
├── lib/               db.ts (Tauri invoke wrappers), queryKeys.ts, errMessage.ts, appInfo.ts, cn.ts,
│                      date.ts, dateRanges.ts, holidays.ts (2026–2027), priority.ts, recurrence.ts,
│                      sortTasks.ts, taskOrder.ts, taskStatusFilter.ts, taskView.ts, tagTree.ts,
│                      subtask.ts, calendarHelpers.ts, myDaySuggestions.ts, noteCountdown.ts,
│                      bubble.ts, windowGeometry.ts, widgetTasks.ts, aiErrors.ts, html.ts,
│                      intakeFiles.ts, listDragInsertion.ts, organize.ts,
│                      nlp.ts + nlp/ (index, extractors, numbers, protected, types)
├── mobile/            MobileApp, MobileNavigation, MobilePrimitives, MobileQuickAddSheet,
│                      MobileTaskCard, MobileTaskActionSheet, MobileTaskDetailSheet,
│                      MobileManualSyncButton, tokens.ts, pages/ (Tasks, Calendar, Habits, Focus, Settings)
├── pages/             MyDayPage, DateFilterPage, TagPage, CalendarPage, HabitPage, DashboardPage,
│                      ReviewPage, SearchPage, SettingsPage, FocusStatsPage,
│                      WidgetPage, PomodoroWidgetPage, NotePage, ReminderAlertPage
├── platform/          appSurface.ts
├── stores/            uiStore, calendarStore, pomodoroStore, shortcutStore,
│                      breakdownStore, polishStore, myDayPlanStore, intakeStore, progressDraftStore, reviewStore
├── sync-client/       engine.ts, conflicts.ts, repository.ts
├── sync-server/       api.ts, store.ts, types.ts (reference sync server)
└── types/             task, tag, attachment, habit, note, pomodoro, progress, shortcuts

src-tauri/src/
├── main.rs            GUI binary entry
├── bin/mcp.rs         todoflow-mcp dual MCP stdio server + CLI binary entry
├── lib.rs             Window setup, tray, global shortcuts, invoke_handler, exit cleanup
├── ai/                adapter/openai_chat, gateway, probe, presets, config_repo, credentials,
│                      breakdown, apply, polish, my_day, my_day_apply, intake, intake_apply, review, diagnostics, error
├── commands/          task, reminder, alert, tag, attachment, settings, shortcut, widget, note,
│                      stats, habit, sync, workspace, backup_recovery, progress, ai, ai_my_day
├── db/                connection, migrations (v20), task_repo, reminder_repo, tag_repo,
│                      attachment_repo, habit_repo, task_note_repo, sync_repo,
│                      progress_repo, history_repo, review_repo, recovery_repo
├── mcp/               mod.rs (9 #[tool] handlers), handlers.rs, cli.rs, target.rs
├── models/            task, task_reminder, tag, attachment, settings, habit, sync, task_note, progress, review
├── note_window.rs + note_window/windows.rs  Win32 desktop-layer z-order engine for notes
├── workspace/         mod.rs, registry.rs, files.rs, store.rs, dev_handover.rs
├── alerts.rs          Due reminder pending queue
├── reminders.rs       Background 60s reminder polling thread
├── db_watcher.rs      2s mtime poller on todo.db + todo.db-wal → emit task-changed
├── shortcuts.rs       Dynamic OS global shortcut registration & dispatch
├── window_state.rs    Main window position/size persistence (window-state.json)
└── error.rs           AppError (Display + user_message())
```

---

## Natural Language Task Input (NLP) Architecture

Four-stage modular parser in `src/lib/nlp/` (`types.ts`, `protected.ts`, `numbers.ts`, `extractors.ts`, `index.ts`; re-exported via `src/lib/nlp.ts`):

1. **Protected range scan (`protected.ts`)**: Excludes paired quotes (`《》`, `「」`, `『』`, `“”`, `"..."`, `'...'`), URLs (`http(s)://`, `www.`), language tokens (`C#`, `F#`, `C++`), and semver (`v1.2.3`).
2. **Independent entity extractors (`extractors.ts`)**: Extracts dates (ISO/CN/short `M/D` filtering progress fractions like `1/3`, relative offsets, ISO Monday-first natural weeks, period shorthands `今早`/`明晚`, bare day `15号` filtering `3号楼`/`2号线`, English dates), times (relative durations `半小时后`, `HH:MM`, CN clock expressions, AM/PM, period keywords), recurrences (CN & EN), reminders (`提前15分钟提醒`, `准时提醒`, contextual `提醒我`), priorities (standalone ASCII `!`–`!!!!`), and multi-tags (`#tag`).
3. **Refiner & non-overlapping selection (`index.ts`)**: Resolves conflicts (longer > higher priority > earlier), merges adjacent date + time, absorbs孤立介词/截止语气词 (`在 ... 之前`/`前`, protecting verbs like `前往`/`前端`), respects `baseDate` context, and reconstructs clean title.
4. **UI integration**:
   - `src/hooks/useTaskNlpInput.ts` manages context defaults, manual overrides, and **stable span suppression keys** (`suppressedKeys`, e.g. `"date:下周六"`) so users can click any chip to revert it to plain text.
   - `src/components/shared/NlpHighlightInput.tsx` renders an inline mirror highlight layer with **zero horizontal padding and zero font-weight shift** to keep caret alignment exact, syncs `scrollLeft`, and disables the mirror during IME composition (`onCompositionStart`..`End`).
   - Wired into **all 7 quick-add entry points**: `TaskQuickAdd`, `CommandPalette`, `KanbanBoard` column inline add, `PlannedWorkspace` day add, Calendar `MonthView`/`WeekView`/`DayView`, `WidgetQuickAdd`, and `MobileQuickAddSheet`.

---

## Subtask Architecture & Recurrence Inheritance

- **Two-level max nesting**: Enforced in `src-tauri/src/db/task_repo.rs` (`Maximum subtask depth is 2 levels`).
- **Unified progress semantics (`src/lib/subtask.ts`)**:
  - `getSubtaskProgress(children, fallbackTotal, today)` excludes `is_abandoned` subtasks from both numerator and denominator, and computes `overdueCount` and `dueTodayCount` for active incomplete subtasks so parent cards surface warnings across all views.
  - `shouldPromptCompleteParent()` detects when completing a subtask makes all active subtasks done on an incomplete parent.
  - `buildSubtaskRestoreInput()` + `getSubtaskStatusRestorePatch()` guarantee undo after deleting a subtask (or parent with subtasks) restores `description`, `due_date`, `priority`, `tag_ids`, `reminder`, `recurrence`, `my_day_date`, `source`, and `is_completed`/`is_suspended`/`is_abandoned`.
- **Cross-view consistency**:
  - `TaskDetail` provides a 14px `MiniProgressRing` + inline 1-step subtask creator (title + description + due date + reminder).
  - `SubtaskStatusButton` + `SubtaskActionMenu` (`src/components/tasks/SubtaskActionMenu.tsx`) are shared across `TaskCard` list expansion and `TaskDetail` (complete, pomodoro, view detail/progress, suspend, abandon, copy, edit description, set due date, manage reminders, **promote to top-level task** via `parent_task_id: null`, delete).
  - `ExpandedNote` (Sticky Wall) supports on-demand inline subtask addition (title + description) and status toggles.
  - **Planned & Calendar synergy**: `DateFilterPage` aggregates active due/overdue subtasks whose parent is outside the current window into a collapsible synergy bar; `CalendarPage` + `useCalendarEvents` expose a persisted `showSubtasks` toggle (`calendarShowSubtasks`).
- **Recurring task carryover (`src-tauri/src/db/task_repo.rs::update`)**:
  - Completing a recurring task advances `due_date` and shifts both legacy `reminder` and multi-reminders (`reminder_repo::copy_reminders_for_next_occurrence`).
  - For recurring **root tasks**, all non-abandoned subtasks are automatically carried over to the next occurrence (reset to incomplete), with each subtask's own `due_date`, `reminder`, and `task_reminders` shifted by the same date delta (`shift_due_date_by_delta`).

---

## Navigation, Views, Planning & Calendar

### Sidebar & Routes

- **Sidebar has 3 fixed sections + tags** (specs: `openspec/specs/sidebar-navigation`, `planned-view`, `task-view-switching`):
  1. Top row: collapse button + `WorkspaceSwitcher` (desktop only)
  2. Destinations (fixed order): 全部任务 (`/date/all`), 我的一天 (`/myday`), 计划 (`/date/${lastPlannedRange}`), 日历 (`/calendar`), 习惯追踪 (`/habits`)
  3. Collapsible Tags group (max 2 nesting levels; right-click menu uses `<Portal>`)
  4. Footer: 数据面板 (`/dashboard`, stays highlighted on `/review`), 设置 (`/settings`)
  - Individual date ranges and task views MUST NOT be added back to the sidebar.
- **Route = scope, `uiStore.taskViewMode` = view**: `list | wall | unified | kanban | matrix` (persisted in `localStorage`). Pages render via `TaskViewBody`; `lib/taskView.ts` determines flow vs full-height canvas layout (`isFlowTaskView`).
- **`setTaskViewMode` side effects live in `uiStore`**: Leaving `unified` clears `selectedTaskId`; entering `kanban`/`matrix` exits selection mode.
- **Legacy redirects (`App.tsx`)**: `/` → `/myday`; `/kanban`, `/matrix` → `/date/all` with corresponding view; `/focus-stats` → `/dashboard` (`state: { tab: 'focus' }`).
- **Task status filtering (`useDesktopTaskStatusFilter`, `TaskStatusFilterControl`, `uiStore`)**: Defaults to `'incomplete'` (`active` + `suspended`), scoped per page (`myday`, `date:*`, `tag:*`) so navigating between pages never cross-contaminates filters; exposes a zero-click independent overdue pill when overdue tasks exist, an inline reset-to-default button, and one-time override when navigating from ReviewPage.
- **Visual Organize Workspace (`OrganizeWorkspace.tsx`, `OrganizeContextMenus.tsx`, `src/lib/organize.ts`)**: Full-screen workspace launched from `PageTitle` with static two-state header (filter/scope vs multi-select batch actions), drag reparenting/reordering/tag-drop (`Shift` toggles replace vs append, inline tag creation), context menus, and atomic undo/redo (`Ctrl+Z`/`Ctrl+Y`). Backend `task_repo::reorder` supports cross-parent moves while enforcing the 2-level subtask depth invariant.
- **List drag insertion (`src/lib/listDragInsertion.ts`, `TaskList.tsx`)**: Continuous vertical gap slot mapping with 64px max span for expanded cards. Clicking a task title opens detail directly; inline title edit uses a hover/focus pencil button.
- **Detail panel visibility**:
  - `useDesktopTaskStatusFilter` clears `selectedTaskId` if it leaves the visible filtered set (unless whitelisted via extra IDs, e.g., MyDay planning candidates).
  - `TaskDetailPanel` suppresses the slide-in panel ONLY when `taskViewMode === 'unified'` AND the current route is a unified host route (`/myday`, `/date/*`, `/tag/*`). Clicking tasks from Calendar, Dashboard, Search, or Review always opens the slide-in panel cleanly.
  - **`<TaskDetail key={selectedTaskId} />` MUST keep `key`**: Prevents dirty draft state from bleeding into a newly selected task. Guard: `TaskDetailPanel.switchTask.test.tsx`.

### View-Specific Architectures

- **Kanban (`KanbanBoard.tsx`)**: Root tasks only (children stripped in `TaskViewBody`, subtask counts/warnings preserved via `BoardTaskCard`). 4 grouping modes (`date | status | priority | tag`, persisted in `uiStore.kanbanGroupBy`), folding scroll spines with density bars, **dual-pane pin** (`Pin` keeps one column permanently open alongside the active column), optional hover-dwell expand (`localStorage: kanbanHoverExpand`), inline NLP column quick-add, `←`/`→` keyboard column navigation, and undoable quick-move / drag.
- **Matrix (`MatrixBoard.tsx`)**: Incomplete & non-abandoned root tasks only. Persisted urgent window threshold (`uiStore.matrixUrgentDays`: `0 | 3 | 7`, default `3`). Cross-quadrant drag uses `withPreservedTime()` to keep existing due clock time and avoids downgrading higher priority unnecessarily.
- **Planned (`DateFilterPage.tsx` + `PlannedWorkspace.tsx`)**: 5 windows in `src/lib/dateRanges.ts`: `today` (0), `tomorrow` (+1), `this-week` (0..+6, exactly 7 days), `this-month` (0..+29, exactly 30 days), `later` (≥ +30). Features collapsible top overdue shelf, 7-day CN weekday load strip (click to focus single day; drag any task card onto a day chip to reschedule with preserved time), due-subtask synergy bar, and on `today` a one-click "Sync to My Day" bar with hover preview and 6s undo toast.
- **My Day (`MyDayPage.tsx`)**: Local-date yesterday calculation (`format(subDays(now, 1), 'yyyy-MM-dd')`, never `toISOString()` which breaks 00:00–08:00 UTC+8). Unified collapsible planning bar in flow views / right-side planning drawer in canvas views (`yesterday | rule | ai`), deduplicating yesterday items out of rule suggestions (`buildSuggestions`). Wraps task views in `HideMyDayBadgeContext` (`src/components/tasks/taskCardContext.ts`) to suppress redundant "我的一天" badges.
- **Calendar (`CalendarPage.tsx` + `calendarStore.ts` + `CalendarBacklogRail.tsx`)**: Month / Week / Day views, 2026–2027 CN holidays (`src/lib/holidays.ts`), `tagTree.ts` flattened tag filter, `calendarHelpers.ts` (time extraction, same-day ordering, recurrence ghost expansion), right-side backlog rail (unscheduled + overdue drag-to-schedule), DayView top 7-day drag strip, persisted toggles (`calendarWeekStartsOn` default Monday `1`, `calendarHideCompleted`, `calendarShowGhosts`, `calendarShowSubtasks`, `calendarBacklogOpen`), and keyboard nav (`←`/`→`/`T`/`M`/`W`/`D`).
- **DateTimePickerSurface (`src/components/shared/DatePicker.tsx`)**: Shared 276px single-column date+time surface used by both `DatePicker` and `ReminderList` custom reminders. Supports quick presets (`09:00`/`14:00`/`17:30`/`20:00`), AM/PM/evening slot grid, typed-time normalization (`1645` → `16:45`, `930` → `09:30`), `maxDate` (used by progress backfill), and `allowClearTime`.

---

## Dashboard Statistics, Task Progress & Daily/Weekly Reviews

### Dashboard (`DashboardPage.tsx` + `stats_commands.rs`)

- **4 tabs (`overview | tasks | focus | habits`) + multi-period (`week | 30d | all`)**: Integrates focus stats (formerly `/focus-stats`) and 7-day habit check-in matrix alongside 12-week heatmap and KPI drill-downs.
- **Strict Rust backend stats (`stats_commands.rs`)**:
  - Counts non-archived, non-deleted root tasks; **excludes `is_abandoned = 1` from both `completed_tasks` and `incomplete_tasks`** (aligns with reviews and status filters).
  - Resolves completion dates by prioritizing the latest `complete` event's `local_date` in `task_state_events`, falling back to `substr(updated_at, 1, 10)` only for legacy pre-v19 tasks without events.
  - Returns 84-day `daily_activity` (completed + created + habit logs), per-tag completed/incomplete splits (`tasks_by_tag`), `untagged_tasks` / `untagged_completed`, and `habit_logs_recent` (7 days).
- **Dashboard ↔ Review round-trip**: Navigating to `/review` passes `{ kind, anchorDate, returnTo, returnTab, returnPeriod }` in router state so Back restores the exact Dashboard tab and period.

### Task Progress & Reviews (v19)

- **Voluntary progress logging**: Only shown when opening the "进展记录" tab in `TaskDetail` (zero nagging prompts on completion/focus end). Both "任务内容" and "进展记录" tabs stay mounted and switch via the native **`hidden` attribute** (preserves TipTap editor, drafts, and scroll; never toggle via Tailwind classes which break in unit tests without CSS). Tab resets on task change via derived state `{ taskId, tab }` (respecting ESLint `react-hooks/set-state-in-effect`).
- **Single source of truth for state events**: `task_repo::update` writes `task_state_events` (complete/reopen/suspend/resume/abandon/restore) inside the **same `unchecked_transaction`** for GUI, MCP, and CLI (`status_event_source = "agent"` for MCP/CLI). Event write failure rolls back the task change. Retention is controlled by `task_history_retention` (default `"1"`); turning it off logs a `retention_off` gap in `task_history_coverage` without blocking edits.
- **Completion time**: `TaskDetail.completed_at` comes strictly from `history_repo::confirmed_completed_at` — **never substitute `updated_at`**.
- **Review facts & AI reviews (`ai/review.rs`, `db/review_repo.rs`)**: Distinguishes completed root vs subtask counts without summing them; tracks reopened tasks separately; excludes abandoned; filters tags by saved root snapshots. AI review snapshots live in `AiRuntime.review_contexts` (bounds: 40 groups, 5 child facts/root, 60 records, 128KiB body) and validate 4-section JSON strictly against candidate source refs.

---

## Pomodoro System & Reminder Alert Window

### Pomodoro (`pomodoroStore.ts`, `usePomodoroSync.ts`, `PomodoroWidgetPage.tsx`)

- **Single store-owned interval**: A Zustand subscriber on `isRunning` drives one `setInterval` — components never create their own timers.
- **Completion signal**: `tick()` sets `lastCompleted` when a phase ends; `usePomodoroSync` observes it, plays chime + sends Windows notification, and clears it.
- **Local date recording**: `dailyFocusMinutes` uses local date keys (never UTC `toISOString()`).
- **Session persistence across restarts (`localStorage: pomodoroSession`)**:
  - ⚠️ **NEVER write `sessionStartTime: null` after spreading restored session state** in the initial store object — it overwrites restored sessions and hides the window while deleting persistence.
  - ⚠️ **Only the main window owns Pomodoro sessions (`ownsPomodoroSession()`: URL has no query params).** Secondary windows (`widget`, `pomodoro`, `note`, `reminder-alert`) load the same bundle and MUST NOT restore, tick, or persist `pomodoroSession`, otherwise stopping in main gets overwritten by sibling windows.

### Reminder Alert Window (`alerts.rs`, `reminders.rs`, `alert_commands.rs`, `ReminderAlertPage.tsx`)

- `reminders.rs` polls every 60s (and immediately after setup once `reminder-alert` exists), enqueuing due reminders into `AlertState`, emitting `alerts-updated`, showing the alert window, and optionally firing a Windows notification if `reminder_system_notify !== '0'`.
- `ReminderAlertPage.tsx` tracks `seenRef` so its Web Audio double-chime plays **only when a new reminder ID enters the queue**, not on every 60s refresh. Supports Complete, Snooze (5/10/30/60m), Dismiss, and Open in Main.

---

## AI Model Access (BYOK)

Implemented across `src-tauri/src/ai/`, `commands/ai_commands.rs`, `commands/ai_my_day_commands.rs`, `src/components/ai/`, `src/components/myday/`, and `src/stores/{breakdownStore,polishStore,myDayPlanStore,intakeStore,reviewStore}.ts`.
- **AI Task Intake (`ai/intake.rs`, `ai/intake_apply.rs`, `AiIntakeDialog.tsx`, `intakeStore.ts`, `intakeFiles.ts`)**: Accepts free text + up to 5 Markdown/text docs (≤ 16,000 chars total, ≤ 200 KB each) + up to 4 images (`Ctrl+V` paste supported, ≤ 2 MB each / ≤ 6 MB total) with per-run model override, streaming progress that survives closing the dialog, and idempotent batch apply via `ai_intake_apply_receipts` (v20) with undo.

- **Credentials**: Stored ONLY in Windows Credential Manager (`keyring` entry `com.todoflow.desktop/ai/<connection_id>`). SQLite stores only `credential_version` (part of verification fingerprint). Write credential before committing DB config with rollback compensation; frontend never sees plaintext keys.
- **One-click sequential verification (`useVerifyAiModelAll`)**: Runs `basic` → `streaming` → `breakdown` in order, halting immediately if `basic` fails; each capability can also be re-verified individually.
- **Error contract**: AI commands return structured `AiError { code, message, detail? }` (15 `snake_case` codes), distinct from `AppError` strings; check with `isAiError()` and format via `src/lib/aiErrors.ts`.
- **Gateway invariants**:
  - **Drop `MutexGuard<Connection>` before any `.await`** — never hold the SQLite lock across network I/O.
  - Concurrency cap `Semaphore(2)`, default timeout 120s (connection-overridable), cancellation via `in_flight` oneshot registry, response cap 2MiB.
  - Base URL + `/chat/completions` (never force `/v1`; `normalize_base_url` rejects full endpoint paths); auto-downgrades 400 `response_format` JSON rejection to plain text retry once.
- **Frontend session stores**: `breakdownStore`, `polishStore`, `myDayPlanStore`, `reviewStore` hold in-flight sessions so leaving and re-entering a page preserves progress (`request_id`-filtered `ai-request-progress` events + `useElapsedSeconds`). `TaskDetail.flushSave` uses an 8s timeout guard so unmounted TanStack `mutate` callbacks cannot wedge sessions.
- **Diagnostics**: `ai_invocations` keeps summary-only metadata (rolling 30 days / 1000 rows), never raw prompts/responses.

---

## Agent Integration (MCP / CLI) & Workspaces

### MCP / CLI (`src-tauri/src/mcp/`, `src-tauri/src/bin/mcp.rs`)

- **Dual binary**: `Cargo.toml` declares `[[bin]] todo-flow` (`default-run = "todo-flow"`) + `[[bin]] todoflow-mcp`. Tauri automatically bundles `todoflow-mcp.exe` into the NSIS installer — **NEVER also add it to `bundle.resources`** (causes duplicate File/Component build errors).
- **In-use upgrade & install safety**: `src-tauri/tauri.conf.json` embeds the WebView2 bootstrapper (`webviewInstallMode: embedBootstrapper`, avoiding `NSISdl` HTTPS failures) and blocks silent downgrades (`allowDowngrades: false`). `src-tauri/windows/installer.nsi` checks directory writability before install, replaces `nsis_tauri_utils` `FindProcessCurrentUser`/`KillProcessCurrentUser` (v0.5.3 `get_sid` UAF + elevated blindspot + fixed 500ms wait) with mutex + `CreateFileW` lock detection and a 5s unlock-poll loop (`EnsureAppStoppedAndUnlocked`), runs it **before** `NSIS_HOOK_PREINSTALL` so cancelling never moves `todoflow-mcp.exe`, fixes WiX migration `Quit` semantics, and syncs the `HKCU\...\Run` autostart path. `src-tauri/windows/installer-hooks.nsh` (`NSIS_HOOK_PREINSTALL` / `POSTINSTALL` / `PREUNINSTALL` / `POSTUNINSTALL`) renames an occupied `todoflow-mcp.exe` to `.old` / `.old1`..`.old20` (plus tick fallback) before writing, avoids `/REBOOTOK` under `currentUser`, and cleans `.old*` and running sidecars in `PREUNINSTALL` before `RMDir "$INSTDIR"`.
- **9 MCP tools + matching CLI subcommands**: `create_task`, `list_tasks`, `get_task`, `update_task`, `complete_task`, `reopen_task`, `delete_task`, `list_tags`, `create_tag`. Serve mode (`todoflow-mcp serve`) owns stdout for JSON-RPC — all diagnostics MUST use `eprintln!`.
- **Target resolution (`mcp/target.rs`)**: `--db-path` > `--profile <name>` (case-insensitive, mutually exclusive with `--db-path`) > follow app's active workspace (re-resolved on every tool call + 1s background check so switching workspaces releases old DB handles).
- **Live GUI refresh**: `src-tauri/src/db_watcher.rs` polls mtime of **both `todo.db` and `todo.db-wal`** every 2s (WAL transactions write to `-wal` first) and emits `task-changed`.

### Workspaces & Backup Recovery (`src-tauri/src/workspace/`, `db/recovery_repo.rs`)

- **Layout**: `workspaces.json` sits in `AppState.app_data_dir` (outside all workspace DBs). Default workspace lives at app data dir itself; additional workspaces live under `workspaces/<id>/` with their own `todo.db` + `attachments/`. `AppState.data_dir` = active workspace dir.
- **Switching**: Updates `workspaces.json` + calls `AppHandle::request_restart()` (avoids hot-swapping DB handles across background threads). Writes `restart.pending` marker so the new process waits up to 15s (`single_instance::is_another_instance_running`) for the old instance to release the global mutex before single-instance detection.
- **`tauri dev` anchor (`workspace/dev_handover.rs`, Windows dev builds only)**: Spawns the real app as a child and hands over waiting to successor PIDs across workspace restarts so `npx tauri dev` and Vite stay alive.
- **Read-only inspection & copy (`workspace/files.rs`)**: Validates external `.db` files strictly read-only (never `db::connection::open`, which mutates WAL headers), checks integrity + required tables + `user_version <= LATEST_USER_VERSION`, copies via `VACUUM INTO` for WAL consistency.
- **Selective Backup Recovery (`db/recovery_repo.rs`)**: Preview → select → **single transaction** restore. Defaults to missing tasks only; carries subtasks, tags, reminders, notes, attachment rows, progress records, and additive state events; explicit opt-in for reviews (rejects entire recovery on review conflict). Never touches `ai_*` tables or habits/settings.
- **Deletion safety**: Probes file lock via atomic rename before modifying registry/credentials/files; deleting the active workspace defers deletion via `pending_delete` until after restart (with 5×600ms retry).
- **User-facing error text**: Display `AppError::user_message()` (strips English prefixes like `"Validation error: "`). Workspace manager task count counts **root tasks only** (`workspace::store::task_count`).

---

## Database Schema (Migration v20) & Settings Keys

### Core Tables (`src-tauri/src/db/migrations.rs`, `LATEST_USER_VERSION = 20`)

- `tasks`: id, title, description, is_completed, is_archived, is_suspended, is_abandoned, is_pinned, priority (0–4), due_date, reminder, parent_task_id (self-ref CASCADE), sort_order, recurrence (JSON), my_day_date, source (`'agent'` or NULL), reminded, created_at, updated_at + sync columns (`deleted_at`, `server_revision`, `local_revision`, `last_modified_device_id`, `sync_status`)
- `task_tags`: `(task_id, tag_id)` composite PK (sole source of truth for multi-tag; `tasks.tag_id` is legacy/deprecated)
- `task_reminders`: id, task_id (FK CASCADE), offset, reminder_time, reminded, created_at
- `task_notes`: task_id (PK, FK CASCADE), x, y, width, height, always_on_top, style, collapsed, created_at, updated_at (local-only)
- `tags`: id, name, color, icon, sort_order, parent_tag_id
- `attachments`: id, task_id, original_name, storage_name, mime_type, file_size, thumbnail_name, created_at
- `habits` & `habit_logs` (`UNIQUE(habit_id, log_date)`)
- `settings`: `key TEXT PRIMARY KEY, value TEXT`
- `ai_connections`, `ai_models`, `ai_model_verifications`, `ai_invocations`, `ai_apply_receipts` (v17, local-only)
- `ai_my_day_plans` (v18, local-only, 30-day retention)
- `task_progress_records`, `task_state_events`, `task_history_coverage`, `period_reviews`, `progress_save_receipts` (v19, local-only)
- `ai_intake_apply_receipts` (v20, local-only, idempotency receipts for AI Task Intake apply)

### Settings Keys (SQLite `settings` table)

| Key | Value | Used By |
|-----|-------|---------|
| `theme` | `light`/`dark`/`system`/`glass`/`warm`/`lumina` | `useTheme`, `WidgetPage`, `PomodoroWidgetPage` |
| `language` | `zh-CN`/`en-US` | `useLanguage` |
| `reminder_system_notify` | `"0"`/`"1"` (default `"1"`) | `GeneralSettingsPanel`, `reminders.rs` |
| `widget_enabled` | `"0"`/`"1"` (default `"1"`) | `DesktopWidgetSettingsPanel`, `widget_commands.rs` |
| `widget_form` | `bubble`/`drawer`/`ticker` (default `bubble`) | `WidgetPage`, `widget_commands.rs`, Settings |
| `widget_drawer_handle` | `ear`/`ribbon` (default `ear`) | `WidgetPage`, Settings |
| `widget_drawer_side` | `left`/`right` (default `right`) | `WidgetPage`, `widget_commands.rs`, Settings |
| `widget_drawer_hover_open` | `"0"`/`"1"` (default `"1"`) | `WidgetPage`, Settings |
| `widget_pinned` | `"0"`/`"1"` (default `"0"`) | `WidgetPage`, `widget_commands.rs` |
| `widget_opacity` | `"solid"`/`"translucent"` (or numeric) | `WidgetPage` |
| `widget_bubble_mode` | `theme`/`gradient` | `WidgetPage`, Settings |
| `widget_bubble_color` | JSON `{from, via, to}` | `WidgetPage`, Settings |
| `widget_bubble_size` | `"28"`..`"64"` (default `"48"`) | `WidgetPage`, Settings |
| `widget_badge_source` | `myday`/`today`/`overdue`/`all` | `WidgetPage`, Settings |
| `widget_active_tab` | tab key string | `WidgetPage` |
| `widget_size` / `widget_x` / `widget_y` | compact/normal & physical pixel strings | `WidgetPage`, `lib.rs` |
| `pomodoro_x` / `pomodoro_y` | physical pixel strings | `PomodoroWidgetPage`, `lib.rs` |
| `note_default_style` | `glass`/`paper`/`minimal` (default `paper`) | Settings, `note_commands.rs` |
| `keyboard_shortcuts` | JSON `ShortcutMap` | `shortcutStore`, `shortcuts.rs` |
| `shortcuts_enabled` | `"0"`/`"1"` (default `"1"`) | `shortcutStore`, `shortcuts.rs` |
| `task_history_retention` | `"0"`/`"1"` (default `"1"`) | `history_repo.rs`, `DataSettingsPanel` |
| `ai_default_model` | `ai_models.id` (local-only, excluded from sync) | `config_repo.rs`, `AiModelSettings` |
| `sync_enabled` | `"0"`/`"1"` | `sync-client` |

### Key `localStorage` Keys

- UI preferences: `theme`, `taskViewMode`, `kanbanGroupBy`, `kanbanHoverExpand`, `matrixUrgentDays`, `taskDetailPanelWidth`
- Calendar preferences: `calendarWeekStartsOn`, `calendarHideCompleted`, `calendarShowGhosts`, `calendarShowSubtasks`, `calendarBacklogOpen`
- Pomodoro: `pomodoroConfig`, `pomodoroHistory`, `pomodoroSession` (main window only!)

---

## Rich Text Editor (TipTap / ProseMirror)

`src/components/shared/RichTextEditor.tsx` stores HTML in `tasks.description`, exposes an external `RichTextEditorActions` ref handle (for external fullscreen trigger), and supports **soft reading-mode folding** for long content to eliminate nested scrollbars.

### Critical Invariants (NEVER VIOLATE)

1. **CSP `img-src` MUST include `data:`** (`tauri.conf.json` → `app.security.csp`). Pasted/dropped images are base64 `data:` URLs; dev mode does not enforce Tauri CSP, so missing `data:` passes in dev and breaks all images in release builds.
2. **Base64 `data:` images in ProseMirror**:
   - Configure `Image.configure({ allowBase64: true })` AND continue loading external HTML updates through `safeSetHTMLContent()` (which parses via browser `DOMParser`, extracts top-level and paragraph-nested `<img>` nodes, and dispatches image nodes directly without losing plain text or nested images).
   - Paste uses `ImagePasteHandler` plugin; Tauri file drag-drop registers `getCurrentWindow().onDragDropEvent` ONCE via `editorRef` and chunks base64 encoding in 8192-byte slices.
   - Multi-image inserts guard against sync wipes with module-level `pendingImageInserts` counter.
3. **Memoize extensions**: `useMemo(() => SHARED_EXTENSIONS(placeholder), [placeholder])`.
4. **Auto-save**: `TaskDetail` 800ms debounced auto-save and `onBlur` flush MUST track latest state via `localRef` (avoid stale closures on unmount).

---

## Key Cross-Cutting Engineering Patterns

1. **Tauri invoke parameter casing (CRITICAL)**: Tauri v2 defaults to camelCase; every `#[tauri::command]` taking multi-word parameters MUST declare `#[tauri::command(rename_all = "snake_case")]`.
2. **Portal dropdowns & z-index layering**:
   - ALL popups/dropdowns/context menus MUST use `<Portal>` + `fixed` positioning via `getBoundingClientRect()` (avoids clipping by `overflow-y-auto` and Glass `backdrop-filter` stacking contexts).
   - Standard menus: backdrop `z-40`, menu `z-50`; context menus: `z-[200]` / `z-[220]`; StickyWall `ExpandedNote`: `z-[250]` (popovers launched inside it MUST be `z-[260]`/`z-[270]`; guard: `ExpandedNote.test.tsx`); confirm dialogs & Pomodoro fullscreen: `z-[300]`.
   - Menu items MUST be block/flex (`w-full flex` or `block`), never default inline-block buttons (which stretch menus horizontally to viewport width).
3. **Error toasts**: `toast.error()` only accepts renderable content; `<Toaster>` sits outside ErrorBoundaries. Always wrap unknown caught errors with `errMessage(err)` (`src/lib/errMessage.ts`). Guard: `src/test/hooks/mutationErrorToasts.test.tsx`.
4. **Due date format**: `"YYYY-MM-DD"` or `"YYYY-MM-DD HH:mm"`. Date-only comparisons slice `.slice(0, 10)`; `parseISO()` requires `.replace(' ', 'T')` first. Use local date helpers (`todayISO()`, `format(d, 'yyyy-MM-dd')`), never `toISOString().slice(0, 10)` for local calendar days.
5. **TanStack Query invalidation**: Use helpers in `src/lib/queryKeys.ts` (`invalidateTasks`, `invalidateTask`, `invalidateTags`, `invalidateHabits`, `invalidateDashboardStats`, `invalidateTaskNotes`, `invalidateReminders`). Note `['task', id]` is separate from `['tasks', ...]` — always invalidate both when backend writes mutate subtasks/details.
6. **Delete & Undo**: Clear `setSelectedTaskId(null)` BEFORE `deleteTask.mutate(id)`. Undo toast (8s) MUST recreate with `description` and full metadata for both parent and every child (`buildSubtaskRestoreInput` + `getSubtaskStatusRestorePatch`).
7. **Shortcuts**: Canonical definitions in `src/types/shortcuts.ts` (`SHORTCUT_DEFS`: `global-show-window` `Ctrl+Shift+T`, `global-toggle-notes` `Alt+D`, `command-palette` `Ctrl+K`, `toggle-sidebar` `Ctrl+B`, `new-task` `N`, `pomodoro-toggle` `Ctrl+Shift+P`). Browser shortcuts (`Ctrl+P/S/U/R/H/J/D/O/T/W/N`, `F1/F3/F5/F11/F12`, `Alt+←/→`, non-input `Backspace`) are globally blocked.
8. **PageTitle (`src/components/shared/PageTitle.tsx`)**: Header bar with title, scoped status filter control (+ independent overdue pill), unified display settings popover (view / sort / expand-subtasks via Portal + `fixed`), Organize Workspace button, multi-select, and split new-task / AI intake button. Kanban and Matrix hide expand-subtasks and multi-select buttons.

---

## Testing & Verification Tooling

- **Unit & Integration**: `npm test` (Vitest + Testing Library + jsdom) and `npm run test:rust` (`cargo test`, including `tests/mcp_stdio.rs` spawning real `CARGO_BIN_EXE_todoflow-mcp` against temporary `APPDATA`).
- **Key Guard Tests**:
  - `src/test/themeTokens.test.ts` — 5-theme WCAG AA contrast & opaque surface invariants
  - `src/components/workspace/popupSurface.test.ts` — Popover surface opacity & class pairing rules
  - `src/test/hooks/mutationErrorToasts.test.tsx` — Safe `errMessage()` wrapping across all write hooks
  - `src/test/components/ExpandedNote.test.tsx` — Z-index layering inside fullscreen sticky overlay
  - `src/test/components/TaskDetailPanel.switchTask.test.tsx` — No draft bleed across task switches
  - `src/test/visual/` — Snapshot matrix tests (`TaskCard`, `PageStates`, etc.)
- **Headless UI / Screenshot Harness**: `src-tauri/target/acceptance-tools/ui_harness.mjs` (gitignored) drives headless Edge with mocked Tauri APIs (`drops`, `contrast`, `kandrag`, `shots` scenarios) against `npx vite preview --port 4173 --strictPort --host 127.0.0.1` or an isolated WebView2 dev instance (`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222`). Demo DB template lives at `scripts/db-backups/demo-db-20260610-235412.db` (baseline date `2026-06-09`, date-shifted via `ui_demo_copy.py` when reshooting `docs/images/` at 1200×800).
