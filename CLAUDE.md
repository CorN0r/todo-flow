# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

TodoFlow is a Windows desktop TODO app built with **Tauri v2** (Rust backend + React 19/TypeScript frontend).

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Desktop shell | Tauri v2 (Rust) |
| Frontend | React 19 + TypeScript |
| Styling | Tailwind CSS v4 (`@import "tailwindcss"` in index.css, no config file) |
| State — server | TanStack Query v5 |
| State — client | Zustand v5 |
| Routing | react-router-dom v7 (MemoryRouter) |
| Database | SQLite via rusqlite (bundled, WAL mode) |
| Icons | lucide-react |
| Toast | sonner |
| Animation | motion (framer-motion successor) |
| Notification | tauri-plugin-notification |
| i18n | react-i18next (keys defined, components use hardcoded Chinese) |

---

## Common Commands

```bash
npm run dev              # Vite dev server on port 1420
npm run tauri dev        # Tauri dev mode (Rust backend + frontend)
npm run build            # TypeScript check + Vite production build
npm run tauri build      # Full Tauri production build
npm test                 # Run vitest suite
npm run test:smoke       # Fast subset of tests
npm run test:rust        # Rust tests (cd src-tauri && cargo test，含 lib + 集成 + MCP 端到端)
cd src-tauri && cargo test --test ai_acceptance -- --ignored --nocapture   # AI 真实端到端验收(真实库+凭证+网络,手动)
npm run lint             # ESLint (flat config)
```

Port 1420 frequently conflicts. Kill the lingering process before launching:
```powershell
taskkill /F /IM todo-flow.exe; Start-Sleep -Seconds 1; npx tauri dev
```

**Important**: Vite HMR does NOT reliably update the widget, pomodoro, or note windows (separate WebViews). After changes to `WidgetPage.tsx`, `PomodoroWidgetPage.tsx`, `NotePage.tsx` or `NoteCard.tsx`, kill the process and restart — these windows load stale code otherwise.

**CRITICAL — 前端验证必须走 `npx tauri dev`**: plain `cargo build` 产出的 exe 以嵌入模式运行,WebView 加载 `tauri.localhost`(编译时打包进二进制的 `dist/`,与 vite 无关)。用它验证前端改动会看到"旧版行为永远修不好"。判别方法:computer-use 看 WebView textarea 值是 `tauri.localhost`(嵌入旧版)还是 `localhost:1420`(实时)。应用内 Ctrl+R/F5 被禁用,刷新=重启调试程序。

---

## Multi-Window Architecture

TodoFlow has three fixed Tauri WebView windows (created in `src-tauri/src/lib.rs`) plus dynamically created **desktop note windows**:

| Window | Label | Size | Flags |
|--------|-------|------|-------|
| **main** | `"main"` | 1200×800 | Default window, resizeable, can hide to tray |
| **widget** | `"widget"` | 300×420 (min 32×32) | `decorations(false)`, `always_on_top(true)`, `transparent(true)`, `skip_taskbar(true)` |
| **pomodoro** | `"pomodoro"` | 190×200 | `decorations(false)`, `always_on_top(true)`, `transparent(true)`, `skip_taskbar(true)`, `resizable(true)` |
| **note** | `note-<taskId>` | 280×auto (collapsed 280×36) | `decorations(false)`, `transparent(true)`, `skip_taskbar(true)`, `always_on_top` 按行 |

The widget window loads `/?widget=1`, pomodoro loads `/?pomodoro=1`, notes load `/?note=<taskId>`. MemoryRouter detects these query params in `src/platform/appSurface.ts` / `App.tsx` to route to the correct page.

**Cross-window communication** uses Tauri events (`emit`/`listen`):

| Event | Direction | Purpose |
|-------|-----------|---------|
| `theme-changed` | main → widget, pomodoro | Sync theme across windows |
| `pomodoro-state` | main → widget, pomodoro | Sync timer state (every second) |
| `pomodoro-control` | pomodoro → main | Control actions (pause/resume/skip/reset/stop) |
| `bubble-color-changed` | main → widget | Sync custom bubble gradient |
| `bubble-size-changed` | main → widget | Sync custom bubble diameter (28–64px) & compact window size |
| `task-changed` | broadcast | Task data changed; all windows invalidate queries |
| `task-notes-changed` | broadcast | task_notes 行增删/置顶/皮肤/折叠变更 |
| `note-style-changed` | main → `note-<id>` | 便签皮肤热切换 |
| `note-interact` | note ↔ note | 某便签内 mousedown 广播,其它便签关闭右键菜单 |
| `widget-shown` | main → widget | 悬浮窗被显示(关主窗/隐藏到托盘),前端收成气泡并收拢位置 |
| `ai-request-progress` | Rust → main | AI 生成流式增量,payload 带 `request_id`,前端按 id 过滤;只 emit_to main 不广播 |

Windows that are separate WebViews have their own React instances, Zustand stores, and DOM. They do NOT share state — all state sync is via Tauri events.

---

## Desktop Notes (任务桌面便签)

把一个任务以无边框透明小窗固定到桌面。入口:任务右键菜单 / 任务详情「固定到桌面」。一任务一便签（`task_notes.task_id` 主键），上限 8 个（`MAX_NOTES`）。

### 窗口生命周期的血泪教训（必须遵守）

1. **任何窗口都不能 destroy**。本进程内 destroy 任何 WebView2 窗口后，后续 `WebviewWindowBuilder::build()` 在 Windows 上**主线程死锁**（wry#583 / wry#1665，主 STA 线程同步建控制器重入）。`close_task_note` = hide + 删行；便签的 `CloseRequested` 已拦截（`api.prevent_close()` → hide + 删行）。被隐藏的僵尸窗口属正常，进程退出时清理。
2. **`open_task_note` 必须是 `async fn`**。同步 command 跑在主线程，build() 必死锁；async command 在线程池执行，build 经事件循环代理，安全。启动时 setup() 里建窗是安全的（事件循环尚未泵消息）。
3. **拖区语义**：裸 `data-tauri-drag-region` = self 模式，只有**直接点中元素本体**才触发拖动；`"deep"` = 子树任意位置（可点击元素 button/a/input 自动排除）。main Header、便签标题栏、迷你条都用/曾踩过 self 的坑。
4. **拖区会吃掉 click**：点在拖区上时 Tauri 调 `start_dragging` 进入 OS 模态拖动循环，后续的 mouseup/click 不再到达页面。所以可点击展开的区域（如迷你条）不能放拖区；拖区上的自定义 onClick 都会失效。
5. **独立小窗的 DOM focus/blur 事件不可靠**（可能从未获得 DOM focus）。"点了别的便签就关菜单"这类需求用 `note-interact` 广播，别用 blur。

### 便签结构

- 前端：`src/pages/NotePage.tsx`（窗口自适应高度 ResizeObserver、右键菜单、皮肤化菜单）+ `src/components/notes/NoteCard.tsx`（三皮肤 `SKINS` 令牌：glass/paper/minimal，皮肤自带底色、**不跟随应用主题**）+ `src/lib/noteCountdown.ts`（倒计时纯函数）+ `src/hooks/useTaskNotes.ts`。
- 皮肤：每张便签的皮肤存在 `task_notes.style`；**默认皮肤 = settings `note_default_style`（默认 `paper`，设置页可改）**，仅新建便签时读取。右键菜单可切换，皮肤化菜单样式在 NotePage 的 `MENU_SKINS`。
- 右键菜单两个要点：① 外点关闭监听必须挂 **capture 阶段**（Tauri 拖区处理器在 document 冒泡阶段 `stopImmediatePropagation`，冒泡监听收不到）；② 菜单高度可能超过窗口——打开时临时 `setSize` 加高窗口容纳菜单，关闭时恢复。
- 平铺：`find_free_position()`（note_commands.rs）按可见便签的实际占位矩形找空位，避免重叠；新钉和重开都走它。
- **Capabilities**：便签窗口 label 是动态的（`note-<taskId>`），`capabilities/default.json` 的 `windows` 用 `"note-*"` 通配匹配；新增窗口 API 权限时注意覆盖该模式。
- 透明窗口边界即裁剪边界：卡片外层留白必须 ≥ 阴影模糊半径（现 14px），否则阴影被裁成黑边。
- HMR 对便签窗口同样不可靠（同 widget/pomodoro），改 NotePage/NoteCard 后要重启进程或 reload 该窗口。

---

## Project Structure

```
src/
├── components/
│   ├── layout/       Sidebar, Header, TaskDetailPanel
│   ├── tasks/        TaskCard, TaskList, TaskDetail(双页签:任务内容/进展记录),
│   │                 TaskQuickAdd, UnifiedLayout, TaskViewBody(五种视图 → 组件的映射),
│   │                 KanbanBoard, MatrixBoard(接收当前范围任务的看板 / 四象限),
│   │                 SubtaskDescription(子任务描述预览/编辑,列表+详情共用),
│   │                 progress/ProgressTab(进展输入+分页时间线+状态事件)
│   ├── ai/           AiModelSettings(设置页区块), BreakdownPanel(拆解), PolishPanel(润色), useElapsedSeconds(生成计时)
│   ├── workspace/    WorkspaceSwitcher(侧边栏切换器), WorkspaceManagerDialog, RecoverFromBackupDialog
│   ├── notes/        NoteCard（桌面便签卡片,三皮肤 SKINS 令牌）
│   ├── calendar/     MonthView, WeekView, DayView
│   ├── shared/       CommandPalette, SearchBar, DatePicker, KeyCapture, ShortcutEditor,
│   │                 ErrorBoundary, PomodoroFullscreen, Portal, ...
│   └── attachments/  AttachmentZone, ImageLightbox
├── pages/            CalendarPage, TagPage, SearchPage, DashboardPage,
│                     SettingsPage, WidgetPage, PomodoroWidgetPage, NotePage(桌面便签窗口),
│                     ReviewPage(/review 日周回顾:事实/材料/文稿+AI 生成),
│                     FocusStatsPage, DateFilterPage(/date/:filter:全部任务 + 计划的四个日期范围), ...
├── hooks/            useTasks, useTags, useTheme, useKeyboardShortcuts, usePomodoroSync,
│                     useTaskNotes(便签固定/取消固定), useAiModels(AI 配置/验证/摘要),
│                     useWorkspaces(工作区列表与操作)
├── domain/           跨平台契约层:models/(含 ai.ts, workspace.ts), repositories/(含 AiModelRepository),
│                     adapters/(desktop 接 invoke,memory 为测试替身)——业务组件不直接碰 Tauri
├── stores/           uiStore(taskViewMode 全局视图状态、lastPlannedRange), shortcutStore, pomodoroStore, calendarStore, polishStore/breakdownStore(AI 会话,跨详情页存活)
├── lib/              db.ts (Tauri invoke wrappers), date.ts, cn.ts, priority.ts, dateRanges.ts(计划的日期范围), taskView.ts(视图容器的高度语义),
│                     noteCountdown.ts(便签倒计时), ...
├── sync-client/      conflicts.ts, engine.ts (本地优先跨端同步客户端,对接外部 sync-server)
├── types/            task.ts, tag.ts, attachment.ts, shortcuts.ts, pomodoro.ts, note.ts
└── i18n/             locales/zh-CN.json, locales/en-US.json
src-tauri/
├── src/
│   ├── bin/mcp.rs       todoflow-mcp 二进制入口(clap parse → serve 或 CLI 子命令)
│   ├── ai/             AI 模型接入(见下文专节):config_repo, credentials, adapter/,
│   │                    gateway, probe, presets, breakdown, apply, diagnostics, error,
│   │                    review(日/周回顾:有界上下文+四类结果校验)
│   ├── commands/        task_commands, reminder_commands, tag_commands, settings_commands,
│   │                    shortcut_commands, widget_commands, stats_commands, habit_commands,
│   │                    attachment_commands, sync_commands, note_commands(桌面便签),
│   │                    progress_commands(进展记录+留存+回顾基础,snake_case),
│   │                    ai_commands(AI 全部命令,均 rename_all=snake_case,
│   │                      含 ai_prepare_review_context/ai_generate_review),
│   │                    workspace_commands(工作区:列出/新建/添加/重命名/删除/激活,见下文专节),
│   │                    backup_recovery_commands(从备份找回:预览 inspect_backup + 执行 recover_from_backup)
│   ├── db/              task_repo, reminder_repo, tag_repo, attachment_repo, habit_repo,
│   │                    sync_repo, task_note_repo, migrations, connection,
│   │                    progress_repo(记录 CRUD+回执), history_repo(事件/覆盖/留存),
│   │                    review_repo(范围/事实/材料/保存稿), recovery_repo(从备份找回,单事务)
│   ├── mcp/             mod.rs(MCP server + #[tool] 注册), handlers.rs(纯函数), cli.rs(clap),
│   │                    target.rs(读写哪个工作区:--db-path / --profile / 跟随激活项)
│   ├── workspace/       工作区:registry(清单), files(只读校验+一致副本), store(新建/添加/删除),
│   │                    mod.rs(启动解析+重启标记)
│   ├── models/          task, task_reminder, tag, attachment, settings, habit, sync, task_note
│   ├── db_watcher.rs    DB 文件 mtime 轮询 → emit task-changed(外部写入检测)
│   ├── window_state.rs  主窗口位置/尺寸的保存与恢复(window-state.json)
│   ├── shortcuts.rs     Dynamic global shortcut registration + handler dispatch
│   └── reminders.rs     Background polling thread (60s interval)
```

---

## Keyboard Shortcuts

### Configurable (Settings → 快捷键)

| Default | ID | Scope |
|---------|-----|-------|
| Ctrl+Shift+T | global-show-window | Rust global — toggle main window show/hide |
| Alt+D | global-toggle-notes | Rust global — toggle all desktop note windows show/hide |
| Ctrl+K | command-palette | Frontend — open command palette |
| Ctrl+B | toggle-sidebar | Frontend — toggle sidebar |
| N | new-task | Frontend — focus quick-add input |
| Ctrl+Shift+P | pomodoro-toggle | Frontend — start pomodoro (no-op if already running) |

### Hardcoded

- **Escape** — exit selection mode, deselect task, or exit fullscreen (pomodoro window)
- **Browser shortcuts blocked**: Ctrl+P/S/U/R/H/J/D/O/T/W/N, F1/F3/F5/F11/F12, Alt+←/→, Backspace (outside inputs). Widget and pomodoro windows also block Ctrl+P/Shift+P to prevent print dialog.

### Shortcut Architecture

```
Settings UI (ShortcutEditor → KeyCapture)
       │ update shortcut
       ▼
shortcutStore (Zustand, persisted to SQLite settings key='keyboard_shortcuts')
       │
       ├── Frontend: useKeyboardShortcuts hook → actionMap → keydown handler dispatches
       │
       └── Rust: shortcuts::register_global_shortcuts() → OS hotkeys for RUST_SCOPE_IDS
```

`src/types/shortcuts.ts` is canonical: `SHORTCUT_DEFS`, defaults (`getDefaultShortcutMap`), normalization (`normalizeKeys`, `eventToNormalizedKeys`), conflict detection, validation. `scope: 'rust'` = OS-level global, `scope: 'frontend'` = app-level keydown listener.

---

## Pomodoro System

### Architecture

```
pomodoroStore (Zustand + localStorage persistence)
    │
    ├──→ Timer loop (store-managed setInterval, NOT per-component)
    │
    ├──→ usePomodoroSync hook (main window, invisible)
    │       · emits pomodoro-state to widget + pomodoro windows
    │       · listens for pomodoro-control from pomodoro window
    │       · shows/hides pomodoro standalone window
    │       · plays beep + sends Windows notification on completion
    │
    ├──→ PomodoroWidgetPage (standalone always-on-top window)
    │       · compact card (170px) with SVG ring + hover controls
    │       · drag-to-move with edge snapping (30px threshold, 400ms debounce)
    │       · fullscreen toggle (setFullscreen) with 400px ring
    │       · sends pomodoro-control events back to main window
    │
    └──→ PomodoroFullscreen (optional, main window)
            · route /pomodoro
            · calls win.setFullscreen(true) for true fullscreen
            · read-only display, no controls
```

### Key Design Decisions

- **Timer loop lives in the store** (`pomodoroStore.ts`). A Zustand `subscribe` watches `isRunning` and starts/stops a single `setInterval`. Components never create their own intervals — this prevents double-tick bugs when multiple components mount.
- **Completion detection** uses a `lastCompleted` signal field. Store sets `lastCompleted: 'focus'` when a phase ends. The sync hook watches this field → fires notification → clears it. This avoids the broken `minutes===0 && seconds===0` check (which never fires because `tick()` sets `minutes` to the next phase value in the same `set()` call).
- **Controls are on the standalone window only**. Main window has zero pomodoro UI. The sync hook (`<PomodoroSync />` in App.tsx) handles all cross-window logic invisibly.
- **sessionStartTime** determines window visibility. Only `stopTimer()` clears it. Phase transitions update it to a new ISO string — the window never disappears between phases.

### State Persistence

- `pomodoroConfig` → localStorage `pomodoroConfig`
- `dailyFocusMinutes` + `taskFocusMinutes` → localStorage `pomodoroHistory`
- 进行中的会话 → localStorage `pomodoroSession`(起点/模式/关联任务/已完成节数/写入时的剩余秒数/是否运行)。切换工作区会重启应用,靠它在重启后接着计时:运行中的会话扣掉应用不在的时间,暂停的原样恢复,恢复后仍在运行的会话重新接上计时循环。`totalSessionsToday` 不持久化。⚠️ 初始状态对象里**不要再写 `sessionStartTime: null`**:恢复出来的状态是展开在前面的,后面再写一个 null 会把它覆盖掉——计时在走但窗口不显示,落盘逻辑还会删掉存档(2026-11-24 真机验收踩到;测试已断言恢复后 `sessionStartTime` 非空)。⚠️ **只有主窗口负责番茄钟会话**(`ownsPomodoroSession()`:地址不带查询参数)。悬浮窗、番茄钟小窗、提醒、便签加载的是同一份前端代码,每个窗口各有一份本模块的实例;恢复会话、接计时循环、落盘都必须限定在主窗口,否则重启时每个窗口各恢复一份、各自写记录——主窗口点了停止,别的窗口还会把记录写回去(2026-11-24 真机验收踩到;测试覆盖了四种次要窗口的地址)

### Start Entries

1. TaskCard right-click → "开始番茄钟"
2. TaskDetail pill button → "番茄钟"
3. Ctrl+Shift+P (with or without selected task)

---

## Database Schema (migration v19)

- **tasks**: id, title, description, is_completed, is_archived, is_suspended, is_abandoned, is_pinned, priority (0-4), due_date, reminder, parent_task_id (self-ref, CASCADE), sort_order, recurrence (JSON), my_day_date, source (TEXT, `'agent'` = Agent 创建), reminded, created_at, updated_at + sync 字段 (deleted_at, server_revision, local_revision, last_modified_device_id, sync_status)
- **task_progress_records** (v19, 本机): 手写进展记录。id, task_id, root_task_id/root_tag_ids(保存时快照), record_date(用户可选过去补记), content(1..2000 字), content_hash, version(乐观并发), is_deleted(删除清正文留标记), created_at, updated_at
- **task_state_events** (v19, 本机): 真实状态转换事件(complete/reopen/suspend/resume/abandon/restore)。INTEGER PK 自增即顺序;local_date + tz_offset + occurred_at/occurred_utc;source(gui/agent);title_snapshot + root 快照。**由 `task_repo::update` 在同一事务内写入**(GUI/MCP/CLI 共用该咽喉点);同状态重写/普通编辑不产生事件;留存关闭(settings `task_history_retention`,默认开)时不写但不阻断任务
- **task_history_coverage** (v19, 本机): 覆盖说明。kind=baseline(v19 迁移日,之前历史缺失,不回填)/retention_off/cleanup/import;回顾按此显示 完整/部分可用/缺失
- **period_reviews** (v19, 本机): 每周期+标签范围一份当前稿(scope_key UNIQUE)。manual_text + ai_sections(四类 JSON) + 快照元数据(event_cutoff_at/prepared_at/timezone_offset/coverage_note/source_refs) + revision(期望版本)
- **progress_save_receipts** (v19, 本机): 保存幂等回执(operation_id PK, content_hash);同操作同内容重试不重复,同操作不同内容拒绝
- **task_tags**: task_id + tag_id 多对多关联表 (PRIMARY KEY(task_id, tag_id))，任务多标签的唯一真相。`Task.tag_ids: Vec<String>` 经 `json_group_array` 聚合读取；旧 `tasks.tag_id` 列保留但弃用
- **task_reminders**: id, task_id (FK CASCADE), offset, reminder_time, reminded, created_at
- **task_notes**: task_id (PK, FK CASCADE), x, y, width, height, always_on_top, style, collapsed, created_at, updated_at（桌面便签，1:1，不进 sync 系统）
- **tags**: id, name, color, icon, sort_order, parent_tag_id (self-ref nesting)
- **attachments**: id, task_id, original_name, storage_name, mime_type, file_size, created_at
- **habits**: id, name, color, icon, frequency, target_count, sort_order
- **habit_logs**: id, habit_id (FK CASCADE), log_date, count, note. UNIQUE(habit_id, log_date)
- **settings**: key TEXT PRIMARY KEY, value TEXT — stores serialized preferences
- **ai_connections / ai_models / ai_model_verifications / ai_invocations / ai_apply_receipts** (v17): AI 模型接入五表,全部本机数据不进 sync;凭证本体在 Windows 凭据管理器,库内只有 credential_version(参与验证指纹)。`ai_invocations` 只存调用摘要(用途/状态/耗时/错误码/usage),滚动保留 30 天/1000 条;`ai_apply_receipts` 是采纳幂等回执(operation_id 主键)

### Agent Integration (MCP / CLI)

让 Claude Desktop / Claude Code / Cursor 等 Agent 直接读写任务。内置 MCP server + CLI 同一二进制 `todoflow-mcp`，本地直连 SQLite，与 GUI 共用同一 `todo.db`（WAL 并发安全）。

- **双 bin**：`Cargo.toml` 声明 `[[bin]] todo-flow`(GUI) + `[[bin]] todoflow-mcp`，并设 `default-run = "todo-flow"` 保证 `cargo run` 仍跑 GUI。MCP bin 在 `src-tauri/src/bin/mcp.rs`，链接 `todo_flow_lib`（db 层不依赖 tauri，可直接复用）
- **构建**：`tauri build` 会自动构建并打包 `todoflow-mcp`——Cargo.toml 里声明的额外 `[[bin]]` 会被 Tauri 当作 external binary 自动嵌入安装包，安装后与 `todo-flow.exe` 同目录。⚠️ **不要在 `bundle.resources` 里手动加它**：会导致同一文件被打包两次（NSIS 重复 File、MSI 的 WiX `light.exe` 报重复 Component 失败）
- **安装包要处理被占用的 `todoflow-mcp.exe`**：MCP 客户端（Claude Desktop 等）会把这个程序常驻运行，而安装模板只检查主程序是否在运行。正在运行的 exe 不能覆盖也不能删除，但可以改名——`windows/installer-hooks.nsh`（经 `bundle.windows.nsis.installerHooks` 引入，挂钩点名 `NSIS_HOOK_PREINSTALL` / `POSTINSTALL` / `POSTUNINSTALL`）在安装前把它改名为 `todoflow-mcp.exe.old`（仍被占就依次用 `.old1`、`.old2`…），新文件按原名写入；`.old*` 在旧进程结束后由下次安装、卸载或重启时清理。正在运行的旧进程不受影响，客户端下次重启它才换新版。2026-11-26 升级 v0.10.0 时踩到：安装程序卡在“无法打开要写入的文件”，主程序已换成新版、其余文件还是旧版。⚠️ NSIS 那个框里的“中止”不会让安装程序退出，也不还原已写入的文件，只停止后面的步骤（本机用 NSIS 3.11 的最小安装包实测）；要自己点“取消”。
- **MCP server**：`todoflow-mcp serve`（stdio transport，`rmcp` 3.x）。⚠️ serve 模式 stdout 被协议独占，诊断一律 `eprintln!`
- **9 个 MCP 工具**（`#[tool_router(server_handler)]` + `#[tool]`，参数名 snake_case + doc 注释中文进 JSON Schema）：create_task / list_tasks / get_task / update_task / complete_task / reopen_task / delete_task / list_tags / create_tag
- **CLI 子命令**：add / list / get / update / done / reopen / delete / tags / create-tag，与 MCP 共享 `src-tauri/src/mcp/handlers.rs` 纯函数层
- **标签按名称自动创建**：`tag_names` 参数里不存在的标签自动建（写路径，`tag_repo::get_by_name` 查重）；`list_tasks` 过滤时未知标签名静默忽略
- **source 标记**：Agent 创建的任务写 `tasks.source = 'agent'`（GUI 手动创建为 NULL）。前端 `task.source === 'agent'` 时，列表/卡片标题前显示 Sparkles 图标，详情面板显示「由 Agent 创建」
- **GUI 实时刷新**：`src-tauri/src/db_watcher.rs` 轮询 `todo.db` + `todo.db-wal` 的 mtime（2s），检测外部写入后 emit `task-changed`。⚠️ WAL 写事务落在 -wal 文件，必须同时监控两个文件
- **目标解析**（`mcp/target.rs`）：`--db-path` > `--profile <名称>`（不区分大小写，与 `--db-path` 互斥）> 跟随应用当前激活的工作区（没有清单时就是现有默认路径，旧配置不用改）。跟随模式下**每次工具调用都重新解析**，另有 1 秒一次的定时检查：应用里切换工作区后，常驻的 MCP 进程自行换到新工作区并放开旧文件（用户随后才能删除旧工作区）。`--db-path` 指定的文件不登记为工作区
- **端到端测试**：`cargo test --test mcp_stdio`（子进程跑真实二进制做 initialize → tools/list → tools/call，`env!("CARGO_BIN_EXE_todoflow-mcp")`；含工作区目标场景：运行中切换、`--profile` 固定、参数互斥、无清单回退，测试用 `APPDATA` 环境变量指向临时数据目录）

## Workspaces（工作区）

同一时间只激活一个的独立数据空间。规格见主 spec `openspec/specs/workspaces`、`workspace-switching`、`backup-recovery`、`agent-workspace-targeting`；变更已归档到 `openspec/changes/archive/2026-11-25-add-workspaces`（审核记录、验收材料和后续优化建议在其 README）。

- **模型**：一个工作区 = 一个 `todo.db` + 同级 `attachments/`。清单 `workspaces.json` 在应用数据目录（所有库之外），数据目录存相对路径；“默认工作区”就是应用数据目录本身（升级后原地登记，不移动文件），其余在 `workspaces/<id>/`。`AppState.data_dir` 指**当前工作区**的数据目录，`AppState.app_data_dir` 指应用数据目录
- **切换 = 更新清单 + `AppHandle::request_restart()`**：不做运行中换连接，所以那批直接持有连接的后台代码（提醒轮询、便签回调、托盘）都不用改。⚠️ Tauri 的重启是“先拉起新进程、再退出旧进程”，新进程会被单实例检测当成第二实例而退出——必须靠重启标记 `restart.pending`：带标记启动时用 `single_instance::is_another_instance_running` 等旧实例放开锁（上限 15 秒）再走单实例检测。
- **`tauri dev` 下靠“锚”保住开发会话**（`workspace/dev_handover.rs`，只在开发构建里生效，仅 Windows）：Tauri 的 `request_restart()` 是“拉起新实例后以 0 退出”，`npx tauri dev` 只盯着它启动的那一个进程，会把它当成应用关闭——命令结束、开发服务器停掉，切换后的窗口加载不出前端，还留下一个挡住下一次 `tauri dev` 的进程。所以开发构建里被 `tauri dev` 直接启动的进程不初始化应用，只拉起一份真正的应用并等它（“锚”）；应用实例切换时拉起后继者，把进程号写进约定的临时文件，以约定的退出码结束，锚据此改为等待后继者。进程树因此是“cargo → 锚（约 10 MB）→ 应用”，切多少次都只有这两个应用进程；锚退出时应用实例跟着退出。⚠️ 看到两个 `todo-flow.exe` 是正常的，别把锚当成残留进程。独立构建和发布构建里 `cfg!(dev)` 为假，走的还是原来的重启。
- **启动解析**（`workspace::resolve_for_startup`）：清单缺失或损坏 → 重建（只有全新安装才允许新建空库）；激活项打不开 → 按最近使用顺序回退并经 `StartupNotice` 提示；全部不可用 → 报错退出
- **文件校验与复制**（`workspace/files.rs`）：只读打开（不走 `db::connection::open`，它会设 WAL 改动源文件）→ 完整性检查 → 必需的表 → `user_version ≤ migrations::LATEST_USER_VERSION`；复制用 `VACUUM INTO`，源文件带着未合并的 `-wal`（MCP 进程仍在用）时也拿到完整内容。读备份一律先做升级后的临时副本
- **删除**：先把库文件改名做占用探测（Windows 下被别的进程打开时改名失败 → 什么都不改并提示），成功后才清凭证、删条目和文件。删除**当前**工作区时库正被本进程占用 → 只登记（`pending_delete`）+ 换激活项 + 重启，由新进程在启动时完成；那时仍被占用（例如跟随激活项的 MCP 服务还没放开）最多重试 5×600ms，再不行就保留条目并提示
- **主窗口状态**（`window_state.rs`）：`tauri.conf.json` 的主窗口 `visible:false`，setup 里先按 `window-state.json` 恢复位置再 `show()`；常驻线程每秒落盘 + 退出时落盘——为此用 `builder.build()` + `app.run()`（不是 `Builder::run`）才能收到 `RunEvent::Exit`
- **从备份找回**（`db/recovery_repo.rs`）：取代了旧的整库 `import_database`（连同 `restore_progress_data` 一起移除）。先预览 → 勾选 → **单事务**执行；默认只找回当前库中没有的任务，任务整行以备份为准（带 `source` 标记）；带回所选任务的子任务及依赖的标签、提醒、便签、附件记录、进展记录。**进展记录**：本机仍有效的不动，随任务删除被清空正文的按备份恢复；**状态事件**只增不改（自增主键跨库撞号 → 保留本机）。习惯、设置、模型配置、同步状态不带；“同时恢复日／周回顾”是显式选项（同范围不同文稿、同 ID 不同内容都拒绝整次找回）；导入缺口每天只记一条
- **前端**：`components/workspace/`（WorkspaceSwitcher、WorkspaceManagerDialog、RecoverFromBackupDialog）与 `hooks/useWorkspaces`；方法挂在 `SettingsRepository`（与备份、导出并列）；切换器只在 `platform.kind === 'desktop'` 显示，折叠时用小字换行显示名称；展开时内嵌在侧边栏顶行（取代独立的品牌行），清单未返回或当前环境不提供工作区时该位置显示应用名；文案走 i18n（`workspace.*`、`recover.*`）
- **浮层必须遵守 Portal 约定**（见下文 Portal Dropdown Positioning）：切换菜单是 Portal + `fixed` + `z-[200]`，两个对话框 `z-[300]`。⚠️ 2026-11-24 真机实测：把菜单写成侧边栏内部的 `absolute` 定位，在玻璃主题下会被后面的导航项盖住、点击落到导航上。表面样式见 `popupSurface.ts`——玻璃主题会把 `bg-white` / `dark:bg-[#1E1E32]` 改写成很淡的半透明，所以菜单用接近不透明的 `menuSurface`（下面没有变暗背景），对话框用 `dialogSurface`（`glass-panel-strong`，和搜索下拉一致）
- **启动提示不带错误前缀**：直接展示给用户的说明用 `AppError::user_message()`（去掉 "Validation error: " 等英文前缀）；`Display` 保留前缀供日志和前端判别
- **管理界面的任务数只算顶层任务**（`workspace::store::task_count`）：要和“全部任务”页面标题上的数字一致，页面默认折叠子任务，把子任务算进去会显示 176 对 124 这样的不一致
- **切换耗时实测**（独立调试构建，2026-11-24）：从点击到新窗口出现 3–7 秒，进入数据多的工作区更慢；经界面连续切换 10 次全部成功，窗口位置不变
- **真机验收**：需要界面操作的验收受限于两点——这台机器的屏幕会很快自动锁定（实测 1–10 分钟不等；锁屏时截图和点击都不可用），WebView2 的 a11y 树内容陈旧不可靠。可靠的做法：给 exe 设 `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` 后启动，用调试口**只读**地取元素位置和文字（`src-tauri/target/acceptance-tools/cdp.mjs at|find` 直接给出截图坐标），再按坐标点击；不需要界面的部分（重启交接、窗口位置、回退、重启后完成删除、MCP）可以纯进程级验证（`headless.py`）。排查“本地存储里的值丢了”：直接看 `%LOCALAPPDATA%\com.todoflow.desktop\EBWebView\Default\Local Storage\leveldb\*.log`，记录是明文的，能分清“没写盘”和“被删了”。主窗口的 a11y 树这次实测可用：按钮和菜单项按 `AXPress` 触发比坐标点击稳（“更多操作”按钮坐标点了两下都没展开，可访问性一按就开）；但按名字找元素要避开同名的——标题栏的“关闭”会把主窗口收进气泡，而面板右上角的关闭键离它很近，关面板改点列表的空白处。坐标点击默认同时走鼠标和可访问性两条路，可能产生真人做不出的操作组合，验证“用户会不会遇到”时用纯鼠标（`strategy: 'event'`）
- **附件缺失**：`get_attachment_file_path` 在文件不在磁盘上时返回 null（从 `.db` 添加的工作区只有记录、没有文件），AttachmentZone 显示“文件缺失”占位，仍可删除该记录

## 侧边栏与任务视图（Navigation & Task Views）

侧边栏信息架构与“范围 × 视图”的分离。规格见主 spec `openspec/specs/sidebar-navigation`、`planned-view`、`task-view-switching`；变更已归档到 `openspec/changes/archive/2026-11-26-streamline-sidebar-navigation`，主 spec 已同步（`task-status-filtering` 改了两条需求）。实施与验收记录在该目录的 `tasks.md`，取舍见 `design.md`。

- **侧边栏只有三组**：顶行（折叠按钮 + 工作区切换器）、目的地（全部任务、我的一天、计划、日历、习惯追踪，顺序固定）、标签分组（可折叠）、底部组（数据面板、设置）。单个日期范围和任务视图 MUST NOT 再加回侧边栏。固定部分高度不超过 380px。分组标题用 `.sidebar-section-label`（12px、无 `uppercase`），目的地 / 标签 / 分组标题三组文字在六套主题下对比度都不低于 4.5:1——新引入的色值类要在 `index.css` 的 warm、lumina 覆盖表里补行
- **地址只表达范围，视图是一份全局状态**：`/date/all`（全部任务）、`/date/<today|tomorrow|this-week|this-month>`（计划）、`/myday`、`/tag/:id`。视图是 `uiStore.taskViewMode`（`list | wall | unified | kanban | matrix`，持久化），换范围时保持。页面经 `TaskViewBody` 渲染当前视图；`lib/taskView.ts` 的 `taskViewBodyClass` 给容器高度语义——一体式 / 看板 / 四象限占满剩余高度并在内部滚动，列表 / 便签墙随页面滚动
- **看板、四象限只放根任务卡片**：`TaskViewBody` 去掉任务的 `children` 再传给它们（`TaskCard` 会读 `task.children`）。四象限只放未完成且未放弃的任务；状态筛选对五种视图都生效
- **`setTaskViewMode` 的副作用收在 store 里**：离开一体式时清除 `selectedTaskId`（一体式不开侧边详情）；切到看板 / 四象限时退出多选。页面里不要再各写一遍
- **计划范围在页面内切换**：`DateFilterPage` 标题「计划」+ 范围分段控件；侧边栏「计划」指向 `uiStore.lastPlannedRange`（会话内，默认 `this-week`）。`Sidebar` 不能 import 懒加载的页面模块，范围的公共定义在 `lib/dateRanges.ts`
- **旧路由**：`/` → `/myday`；`/kanban`、`/matrix` → `/date/all` 并启用对应视图（`App.tsx` 的 `LegacyViewRedirect`）。主区域路由是 `MainRoutes`，可以脱离整个应用单独测试
- **详情面板只对当前清单里的任务保持打开**：`useDesktopTaskStatusFilter` 会清掉不在可见集合里的选中任务。所以“从别处带着一个任务跳进来”要落到包含它的清单——`ReviewPage` 的“打开任务”显式导航到 `/date/all` 并带上 `statusFilter: 'all'`（和数据看板的数字卡片同一写法），不能靠 `/` 的重定向落到“我的一天”
- **界面验收**：`src-tauri/target/acceptance-tools/ui_harness.mjs`（git 忽略）在无头 Edge（与 WebView2 同内核）里加载构建产物并注入假的 Tauri 接口，切主题、量尺寸、截图、点击，不碰真实数据。先 `npx vite preview --port 4173 --strictPort --host 127.0.0.1`，再 `node ui_harness.mjs`；端口由浏览器自选、结束时按配置目录清理进程树（固定端口会被没退干净的实例占着，连到旧实例上拿到的是上次的状态）。`drops` 场景会逐个打开各处的下拉（头部两个菜单、快速添加栏、右键菜单、详情面板、编辑器工具条、搜索页）并记下算出来的背景色和按内容量出来的宽度，`DROP_TAG`/`DROP_THEME` 控制文件名后缀和主题；`contrast` 场景按实际画出来的底色量侧边栏选中项的对比度；`kandrag` 场景真的拖一张看板卡片，量浮起来的那张。⚠️ 这台机器上无头浏览器在后台会被系统节流、不出帧（和主题无关）：截图调用一直等，带退场动画的面板关不完，但页面本身有响应。脚本启动浏览器时已关掉后台节流（`--disable-backgrounding-occluded-windows` 等），每个浏览器调用也带超时，截图超时会重试
- **在真实的 WebView2 里验收、又不动用户正在用的安装版**：两者冲突的是代码里写死的单实例互斥量（`lib.rs` 的 `MUTEX_NAME`，不随应用标识变化）。做法是临时给互斥量名加后缀，`npx tauri dev --no-watch --config '{"identifier":"com.todoflow.desktop.verify"}'` 起一个隔离实例（自己的数据目录、WebView 配置目录），起来后立刻 `git checkout` 还原源码，再用 `CDP_PORT=9222 node ui_harness.mjs` 连上去；示例数据用 `ui_seed.py` 经命令行工具写进它自己的库。用完关掉实例并删除 `com.todoflow.desktop.verify` 的两个数据目录。⚠️ 真实窗口不在前台时动画帧会被节流：量颜色要等过渡走完，带退场动画的面板没走完会吃掉后面的点击
- **重拍文档截图**（`docs/images/`，1200×800）：演示数据在仓库里，`scripts/db-backups/demo-db-20260610-235412.db`（`scripts/seed-demo-data.mjs` 生成，22 个任务；它的“今天”是 2026-06-09，直接用会全部显示成逾期）。`ui_demo_copy.py <演示库> <验收实例数据目录>/todo.db 2026-06-09` 把它复制过去并把日期整体平移到当天（只改副本），起隔离实例后 `CDP_PORT=9222 node ui_harness.mjs shots` 按 2 倍缩放拍，再 `ui_shots_post.py <输出目录>` 缩到 1200×800。`scripts/db-backups/` 里的 `user-db-*.db` 和演示库逐字节相同；`D:\Claude\Todo-Flow Res\todoflow-backup-2026-06-08.db` 是真实数据，不要拿来做截图。快速新建里日期要写在句子开头才会被识别（`明天9点 写周报 #工作 每天`），优先级用结尾的 `!`

## AI 模型接入（AI Model Access）

用户自带 API Key 的 OpenAI 兼容模型接入 + 任务拆解 + 描述润色。规格见 `openspec/specs/ai-model-access`、`openspec/specs/task-breakdown`、`openspec/specs/ai-description-polish`；设计全文 `docs/AI_MODEL_ACCESS_DESIGN.md`；实施记录 `openspec/changes/archive/`(2026-10-25-add-ai-model-access、2026-10-29-add-ai-description-polish)。

- **模块**（`src-tauri/src/ai/`）：`error`(AiError) / `credentials`(keyring) / `config_repo`(连接/模型/验证) / `presets`(智谱/OpenAI/DeepSeek/Gemini/自定义) / `adapter/openai_chat`(纯函数:URL 拼接/请求体/SSE 解析/错误分类) / `gateway`(运行时) / `probe`(三类验证) / `breakdown`(上下文+校验) / `polish`(润色上下文+输出校验,MAX_POLISH_CHARS=4000,可选润色方向≤200 字) / `apply`(采纳事务) / `diagnostics`(调用摘要)。命令层 `commands/ai_commands.rs` 共 22 个,全部 `rename_all = "snake_case"`（见上文 CRITICAL 节,漏写会报 missing camelCase 键）
- **凭证**：Windows 凭据管理器,keyring 条目 `com.todoflow.desktop/ai/<connection_id>`;库内只存 credential_version。保存次序=先写凭证再提交配置,失败补偿不留悬挂引用；前端永远拿不到原始 Key
- **错误契约**：AI 命令返回 `AiError { code, message, detail? }` 对象（15 类 snake_case code）,与 `AppError`（纯字符串）并存,勿混用；前端 `isAiError()` 判别
- **网关铁律**：任何 `await` 前必须 drop `MutexGuard<Connection>`（网关不持库锁）；并发槽 `Semaphore(2)`；默认总超时 120s（连接级 timeout_secs 覆盖）；取消走 in_flight 注册表（oneshot）,取消后晚响应直接丢弃;响应体上限 2MiB
- **拆解生命周期**：候选 proposal 只存 `AiRuntime` 内存（重启即弃=预览过期,回执在库所以重试仍幂等）；上下文指纹=标题+描述文本+子任务(标题,完成态),采纳前重算比对,变化即拦截;采纳幂等键 `operation_id`（同一 proposal 生命周期内前端复用,重复提交相同内容返回原结果）,事务内任一失败整批回滚,子任务经 `task_repo::create` 创建（source='agent',同步记录随之生成）——**不走 MCP**
- **地址规则**：基础地址 + `/chat/completions` 拼接,不强加 `/v1`,误填完整端点在保存时被 `normalize_base_url` 拦截;`response_format` JSON 被拒(400)自动降级纯文本重试一次
- **描述润色**：命令 `ai_polish_description(task_id, note?, request_id?)`,note=润色方向(≤200 字,提示词在不丢失原有信息前提下优先遵循);结果不落库(纯预览文本),采纳直接走 `update_task` 仅替换描述;输出校验 1..=4000 字、finish_reason 必须 stop
- **前端会话模式**：`polishStore`/`breakdownStore`(zustand)持有生成会话(状态/结果/编辑/方向/发起时间戳),面板只是视图 → 退出详情再进能看到进行中请求与上次候选;`request_id` 由前端生成传入(进度过滤/取消/接续);进度框显示已等待秒数+已生成字数(useElapsedSeconds,计时跨进出连续);生成前 `TaskDetail.flushSave` 带 8 秒超时兜底(TanStack mutate 回调在组件卸载后不触发,不设兜底会话会永久"生成中");取消按钮乐观置为已取消(保存阶段卡死也可解除);同任务润色/拆解共用后端单飞,前端两侧按钮互斥禁用
- **测试**：单测/集成测试全 mock(含 TcpListener 手写 SSE 服务器,不碰真网);真实验收 `cargo test --test ai_acceptance -- --ignored --nocapture`（真实库+真实凭证+真实服务调用,会往任务列表写带【AI验收】/【AI润色冒烟】前缀的虚构任务）;keyring spike 同为 `--ignored`
- **前端**：契约在 `src/domain/repositories` 的 `AiModelRepository`(desktop 接 `lib/db.ts` 包装,memory 替身供测试);UI 为 `src/components/ai/`;流式进度监听 `ai-request-progress` 事件并按 `request_id` 过滤;错误文案统一走 `src/lib/aiErrors.ts`(timeout→"模型服务响应超时"等)

## 任务进展与日/周回顾（Progress & Reviews）

规格见 `openspec/changes/add-task-progress-and-reviews`(实施记录与验收材料在其 README/§9)。核心语义:

- **完全自愿**:进展记录只在用户主动进入"进展记录"页签时出现;完成任务/结束专注/关闭详情不弹填写要求,无补写提醒。草稿按任务存 `progressDraftStore`(会话内,operation_id 失败前不变→保存幂等)
- **详情双页签**:公共头部(标题/完成/属性摘要/我的一天/开始专注/更多操作菜单)+ "任务内容/进展记录"两页签;**两页签都保持挂载用原生 `hidden` 属性切换**(保留 TipTap 编辑器、草稿与滚动;不用 class,测试环境无 Tailwind 时 class 不生效)。切换任务默认内容页(`tabState{taskId,tab}` 派生重置,不在 effect 里 setState——项目 eslint 规则 `react-hooks/set-state-in-effect`)
- **状态事件唯一写入点** = `task_repo::update`(GUI/MCP/CLI 全走它):真实转换(complete/reopen/suspend/resume/abandon/restore)在**同一 `unchecked_transaction`** 内写 `task_state_events`;事件写失败→任务变化一并回滚。同状态重写/标题编辑不产生事件。MCP/CLI 传 `status_event_source="agent"`。留存开关 settings `task_history_retention`(默认开),关闭写覆盖缺口行,重新开启不回补
- **完成时间**:`TaskDetail.completed_at` 只来自最近一次 complete 事件(`history_repo::confirmed_completed_at`);无事件显示"完成时间未记录",**绝不用 updated_at 代替**。旧看板统计(`stats_commands`)仍是旧口径,新回顾用独立事实查询
- **回顾事实口径**:"本期完成"=期内有 complete 事件且截至截止时点最近一次 complete/reopen 仍为 complete 的去重任务;完成后重开单列;根/子任务分列不相加;放弃不算完成;标签按事件/记录保存时的根任务快照筛(当前改标签不改写历史)。覆盖三态 complete/partial/missing 由 `task_history_coverage` 决定
- **AI 回顾**(`ai/review.rs`):准备快照(存 `AiRuntime.review_contexts`,重启即弃)→ 边界:40 分组/每根 5 子事实/60 记录/标题 120/单条 400/重点 300/请求体 128KiB → 生成(复用 execute_chat,同范围单飞 `active_review_scopes`)→ 输出四类 JSON(8/5/5/5 项,每项 ≤500 字+引用必须在候选内,`parse_and_validate` 拒候选外引用/截断/超界)→ 保存(前端把快照元数据原样回传 `save_review`,形成"按此快照保存";保存只写 `period_reviews`,不动任务)
- **删除语义**:删记录=清正文留 content_hash 标记;删任务=清该任务+子任务记录正文,事件保留(来源标"任务已删除"禁打开);清理事实区间=删事件+写 cleanup 缺口行。已保存回顾是独立文稿,来源删后显示不可用不恢复
- **备份恢复**：备份=整库复制(新表自动含);找回走 `db/recovery_repo.rs`(见 Workspaces 节)——所选任务缺失的进展记录/事件随任务带回,随任务删除被清空正文的记录按备份恢复,本机仍有效的不动;"同时恢复日/周回顾"为显式选项(冲突拒绝整次找回,不动 ai_* 模型配置)。想原样回到某个时间点,把备份**添加为新工作区**
- **真实验收**:`cargo test --test review_acceptance -- --ignored --nocapture`(隔离库+真实智谱凭证;覆盖有记录无完成/重开/父子并行/历史清理/原因不明样例)

## Settings Keys

| Key | Value | Used By |
|-----|-------|---------|
| `theme` | `light`/`dark`/`system`/`glass`/`warm`/`lumina` | useTheme, WidgetPage |
| `widget_enabled` | `"0"`/`"1"` | SettingsPage, WidgetPage, lib.rs |
| `widget_x`/`widget_y` | pixel strings | WidgetPage, lib.rs |
| `widget_size` | `"compact"`/`"normal"` | WidgetPage |
| `widget_bubble_color` | JSON `{from, via, to}` hex colors | WidgetPage, SettingsPage |
| `pomodoro_x` / `pomodoro_y` | pixel strings | PomodoroWidgetPage, lib.rs |
| `keyboard_shortcuts` | JSON `ShortcutMap` | shortcutStore |
| `shortcuts_enabled` | `"0"`/`"1"` | shortcuts.rs（总开关关闭时不注册任何全局热键） |
| `note_default_style` | `glass`/`paper`/`minimal`（默认 `paper`） | SettingsPage, note_commands.open_task_note |
| `task_history_retention` | `0`/`1`（默认 `1`） | history_repo, SettingsPage 任务历史与回顾 |
| `ai_default_model` | ai_models.id（全局默认模型,可空） | config_repo;**不在 sync 白名单**,按设备管理 |
| `pomodoroConfig` | localStorage, not DB | pomodoroStore |

---

## Key Architecture Patterns

### Scroll Container Clipping (App.tsx)
`<main>` wraps an inner `<div className="h-full overflow-y-auto">`. Per CSS spec, `overflow-y: auto` forces `overflow-x: auto` too, creating a **clipping container**. Use `<Portal>` (renders to `document.body`) for dropdowns/popups that must escape this container.

### Page Height — Never calc(100vh - Npx)
Layout: `h-screen → flex → Sidebar | flex-1 flex-col | TaskDetailPanel → Header → main flex-1 → div.h-full.overflow-y-auto → <Routes>`. Use `h-full flex flex-col` + `flex-1 min-h-0` on scrollable areas.

### Tauri invoke Parameters — CRITICAL
Tauri v2 defaults to **camelCase** for `invoke()` parameter names. Every `#[tauri::command]` MUST have explicit `rename_all = "snake_case"`.

### Portal Dropdown Positioning
ALL dropdowns/popups MUST use `<Portal>` + `fixed` positioning with `getBoundingClientRect()`. Context menus: `z-[200]`, confirm dialogs: `z-[300]`, pomodoro fullscreen: `z-[300]`.

这条不是风格偏好：侧边栏（玻璃主题下带 `backdrop-filter`）是独立的层叠上下文，放在它里面的 `absolute` 浮层会被后面的导航项盖住，点击也落到导航上（2026-11-24 工作区切换菜单实测）。另外玻璃主题会改写 `bg-white` / `dark:bg-[#1E1E32]`，浮层的表面样式要单独处理，见 `components/workspace/popupSurface.ts`。

**盖住全屏的层里再弹出的菜单必须压过这一层**：层级只在各自的层叠上下文里比，`Portal` 把菜单挂到 `body` 上并不会自动在上面。普通页面里的菜单是遮罩 `z-40` + 菜单 `z-50`；从全屏层里弹出的要高于那一层——便签墙展开详情是 `z-[250]`，里面的日期选择和标签选择都是 `z-[260]` / `z-[270]`。标签选择曾沿用通用的 40/50，按钮点了有反应、菜单却压在详情底下看不见也点不到，标签加不上也换不了（v0.7.0 起就有，2026-11-28 用户报告后修掉）。守护测试：`src/test/components/ExpandedNote.test.tsx`。

菜单里的行要写成块级（`flex` 或 `block`）。行是默认的行内块 `<button>` 时，浏览器会把浮层的“内容宽度”算成所有行并排：搜索页的标签下拉曾被撑到 628px，提醒下拉会被撑到窗口边缘（2026-11-27）。`drops` 场景会记下每个浮层按内容量出来的宽度。

### TanStack Query Invalidation
```tsx
queryClient.invalidateQueries({
  predicate: (q) => Array.isArray(q.queryKey) && q.queryKey[0] === 'tasks'
});
```

### Error Toasts
`toast.error()` only renders text. A mutation's `onError` gets whatever was thrown — a string from the backend, an `Error` from the frontend, an object with `message` — so it always goes through `errMessage()` (`src/lib/errMessage.ts`): `onError: (err) => toast.error(errMessage(err))`. Passing the value itself took the whole window down (white screen) as soon as a save threw an `Error`, because `<Toaster>` sits outside every error boundary. Guard: `src/test/hooks/mutationErrorToasts.test.tsx` covers all 15 write hooks.

### Due Date Format
`due_date` stores `"YYYY-MM-DD"` (date-only) or `"YYYY-MM-DD HH:mm"` (with time). Comparisons use `.slice(0, 10)`. `parseISO()` needs `.replace(' ', 'T')` first.

### Delete Flow & Undo
Call `setSelectedTaskId(null)` BEFORE `deleteTask.mutate(id)`. Undo via toast with 8s duration, recreating via `createTask.mutateAsync`. Recreate calls MUST pass `description` from the deleted object — for parent tasks also for every child in the recreate loop (spec: `subtask-description`); undo dropping descriptions is a recurring bug, don't reintroduce it.

### Tag Nesting — Two Levels Max
Tags support `parent_tag_id` (self-ref FK). UI only shows "添加子标签" when `depth === 0`.

### Widget Window — Edge Snapping & Screen Clamping
Bubble drag triggers `shouldSnapRef.current = true`. The `onMoved` event (400ms debounce) calls `snapToEdge()` — checks distance to screen edges (< 30px threshold) and snaps. `clampInScreen()` prevents widget from moving off-screen during expand/collapse. Multi-monitor: `getScreenBounds()` falls back to `availableMonitors()` if `currentMonitor()` returns null for the transparent window.

**Show 路径统一为气泡**：关主窗（X）和「隐藏到浮窗」都会 `emit_to("widget", "widget-shown")`，WidgetPage 收到后：面板态 → `collapseToBubble()`，气泡态 → `clampInScreen(60,60)`。挂载时也会校正"建窗 300×420 但模式是气泡"的尺寸错配并收拢位置——否则贴边保存的气泡位置会以 300×420 展开到屏幕外。

The Pomodoro standalone window uses the same edge snapping pattern (`PomodoroWidgetPage.tsx`) when dragged, and persists position via `pomodoro_x`/`pomodoro_y` settings. 番茄钟小窗无自定义右键菜单，已用 document 级 `contextmenu` preventDefault 禁用 WebView 原生菜单（WidgetPage/NotePage 有自定义右键处理，不需要）。

---

## Theme System

6 themes: `light`, `dark`, `system`, `glass`, `warm`, `lumina`. CSS variables defined in `src/index.css` per theme class (`.dark`, `.glass`, `.warm`, `.lumina`). The `.glass`/`.warm`/`.lumina` sections also contain Tailwind arbitrary value overrides for explicit hex colors (e.g., `.warm .text-[#7C72F6] { color: #C9A84C; }`).

WidgetPage uses JS ternary (`resolvedTheme === 'dark' ? X : Y`) instead of Tailwind `dark:` variants — so CSS theme overrides for widget must target direct classes (no `dark:` prefix). Widget bubble gradient is user-customizable via Settings (5 presets + custom color pickers, stored in `widget_bubble_color` setting).

**Popover surfaces use `.popover-surface`, never `bg-white` / `dark:bg-[#1E1E32]`.** The glass rules above live in `@layer utilities` and rewrite those two classes into a 4% translucent white + blur, so a menu on them lets the text and tags behind bleed through (user report 2026-11-26). `.popover-surface` sits in `@layer base` with one opaque rule per theme (glass: solid `#1E1E32`; 95% still ghosted). Convention:

- Menus with no dimmed backdrop (dropdowns, context menus, date/reminder/recurrence pickers, the editor bubble toolbar): `popover-surface border` — or `menuSurface()` from `components/workspace/popupSurface.ts`. The element must not also carry a `bg-*` or `glass-panel` class: utilities beat the base layer.
- Dialogs over a dimmed backdrop keep the glass look via `dialogSurface()` / `glass-panel-strong`.

Guard: `components/workspace/popupSurface.test.ts` (helper, stylesheet opacity per theme, no component pairs the class with a thinned background).

**Selected sidebar items use `.sidebar-selected`, not `text-[#7C72F6]`.** The accent on its own 10% tint is about 3:1 in the light themes. `.sidebar-selected` is a darker accent per theme (light `#594BD3`, lumina `#4F5E73`); dark themes keep white text through `dark:text-white` on the element. Used by destinations, tags, footer links and the current-workspace row of the switcher menu. Measured ≥ 5:1 in every theme (`node ui_harness.mjs contrast`). Guard: the contrast tests in `Sidebar.test.tsx` / `WorkspaceSwitcher.test.tsx` compute it from the real class names and CSS values (`src/test/contrast.ts`).

---

## Design Tokens

| Token | Light | Dark |
|-------|-------|------|
| Primary | `#7C72F6` | `#7C72F6` |
| Card bg | `#FFFFFF` | `#1E1E32` |
| Card border | `#F3F4F6` | `white/0.06` |
| Main text | `#111827` | `white/90` |
| Input bg | `#F9FAFB` | `white/0.03` |

- Use explicit hex colors (`bg-[#7C72F6]`) rather than generic Tailwind utilities
- `cn()` for conditional class merging
- All UI text in Chinese (简体中文)
- No JSDoc — self-documenting identifiers
- No premature abstraction — three similar lines beats a shared helper

---

## Rich Text Editor (TipTap/ProseMirror)

Task descriptions use a TipTap WYSIWYG editor (`src/components/shared/RichTextEditor.tsx`) that stores HTML content in the `description` TEXT column. The editor supports: text formatting, images (pasted/dragged), tables, task lists, links, and a fullscreen mode.

### CSP: `img-src` 必须含 `data:`（否则 release 图片不显示）

图片以 `data:` URL 存储（粘贴/拖放都是 base64 data: URL）。生产 CSP（`tauri.conf.json` 的 `app.security.csp`）的 `img-src` 必须包含 `data:` 源，否则 **release 构建里图片被浏览器拦截，只显示 broken image 图标**。dev 模式不注入该 CSP（由 Vite 提供），所以 **dev 正常、release 才失败**——排查图片问题务必先看 CSP。

### Critical: ProseMirror DOMParser Strips `data:` URLs

**ProseMirror's built-in HTML parser silently discards `<img>` tags with `data:` URL src attributes.** This is the single most important fact about the rich text system:

- **Paste**: Works because `ImagePasteHandler` extension creates ProseMirror nodes directly via `view.dispatch(tr)`, bypassing HTML parsing.
- **Drag-drop (Tauri)**: Works because `getCurrentWindow().onDragDropEvent()` → `readFile()` → base64 → `insertContentAt({ type: 'image', attrs: { src } })`, bypassing HTML parsing.
- **Loading saved content / sync / fullscreen exit**: Must use `safeSetHTMLContent()` in `RichTextEditor.tsx`, which parses HTML with browser `DOMParser`, extracts images separately, and inserts them via `view.dispatch(editor.state.tr.insert(pos, imageNode))` — **never through `editor.commands.setContent()` or `insertContentAt()` with raw HTML**.

### Extensions

| Extension | Purpose |
|-----------|---------|
| `Image` | Node type + parse/serialize rules (plain TipTap Image) |
| `ImagePasteHandler` | ProseMirror plugin: paste handler, `handleDOMEvents.dragover` (for focus) |
| `ImageSelectionHighlight` | ProseMirror decoration plugin: adds `.img-in-selection` class to images within text selection range. Complements `ProseMirror-selectednode` (which only applies to NodeSelection). |

### Tauri Drag-Drop

Desktop file drag-drop bypasses the browser's DOM drop event. Uses:
```typescript
import { getCurrentWindow } from '@tauri-apps/api/window';
import { readFile } from '@tauri-apps/plugin-fs';

getCurrentWindow().onDragDropEvent((event) => {
  if (event.payload.type === 'drop') {
    // event.payload.paths, event.payload.position
  }
});
```
The listener is registered ONCE (empty `useEffect` deps) via `editorRef` to prevent duplicate listeners. `readFile` reads file bytes → chunked base64 encoding (`btoa` with 8192-byte chunks to avoid stack overflow) → `insertContentAt` with `{ type: 'image', attrs: { src: dataUrl } }`.

### Multi-Image Paste/Drag

Uses module-level `pendingImageInserts` counter. The sync `useLayoutEffect` checks `pendingImageInserts > 0` and skips syncing to prevent `safeSetHTMLContent` from wiping images that haven't finished loading yet. Counter is incremented at paste/drag start and decremented in each `reader.onload` / `readFile.then` callback.

### Fullscreen Mode

`FullscreenEditor` sub-component with independent TipTap instance. On close, uses `safeSetHTMLContent` to transfer content back. `FullscreenEditor` also uses `safeSetHTMLContent` in a `useLayoutEffect` for initial content loading.

### TaskDetail Auto-Save

Description is included in the debounced auto-save (800ms). Two places must include `description`:
- `hasChanges` check in the save-triggering `useEffect`
- `doSave` function diffing against `taskRef.current`

`onBlur` on RichTextEditor flushes pending description saves immediately using `localRef` (a ref tracking latest `local` state) to avoid stale closures.

### Common Mistakes

1. **Never use `useEditor({ content: htmlWithImages })`** — images will be lost because `content` option goes through ProseMirror's DOMParser.
2. **Never use `editor.commands.setContent(htmlWithImages)`** — same reason.
3. **Memoize extensions**: `SHARED_EXTENSIONS(placeholder)` returns a new array each call, causing `useEditor` to recreate the editor on every render. Use `useMemo(() => SHARED_EXTENSIONS(placeholder), [placeholder])`.
4. **React StrictMode**: `useRef` initial values persist across the double-mount (mount → unmount → mount). Don't rely on `useRef(initialValue)` for comparisons; update refs in `useEffect` instead.
5. **Stale closures in save**: Use `localRef` (updated via `useEffect`) rather than `local` directly in callbacks that fire during unmount.

---

## TaskDetailPanel Resizability

`TaskDetailPanel.tsx` slide-in panel is resizable:
- Default width 540px, range 400–800px
- Left edge has a drag handle (5px wide, hover shows blue indicator + `GripVertical` icon)
- Width persisted to `localStorage` key `taskDetailPanelWidth`
- `mousemove`/`mouseup` listeners attached to `document` during drag
- ⚠️ `<TaskDetail key={selectedTaskId} />` 必须带 key(和 `UnifiedLayout` 一样按任务重建)。面板不关也能换任务:搜索结果里选一个,或者关闭动画还没结束就点了另一条。`TaskDetail` 里存着正在编辑的内容,沿用同一个实例会把它当成“未保存的修改”合并到新任务上并自动保存,上一个任务没来得及保存的修改也会写到新任务上。2026-11-24 真机验收时表现为“关掉详情后马上点开另一个任务,后者的标题变成了前者的”。守护测试:`src/test/components/TaskDetailPanel.switchTask.test.tsx`(用真实的 `TaskDetail` 和 `useTask`)

---

## PageTitle Component

`src/components/shared/PageTitle.tsx` — the header bar with title, filter chips, sort, view menu, expand/collapse subtasks, multi-select, and new-task button. Key props: `filterMode`, `onFilterChange`, `sortMode`, `onSortChange`, `taskViewMode`, `onViewChange(mode)`. 排序和视图两个下拉共用文件内的 `HeaderDropdown`（Portal + `fixed`，按项目浮层约定）。右侧操作成一组（`ml-auto flex-wrap justify-end`）：窗口放不下时整组换到下一行并靠右。看板与四象限视图下不渲染「展开子任务」和「多选」。
