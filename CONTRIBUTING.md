# 贡献指南

感谢你对 TodoFlow 的关注！欢迎提交 Issue、功能建议与 Pull Request。在动手修改之前，建议先浏览 [CLAUDE.md](CLAUDE.md) 了解架构约定与多窗口防坑要点。

## 开发环境

- **Node.js**：18+（推荐 20 LTS）
- **Rust**：1.80+（含 Cargo 与 MSVC 构建工具链）
- **操作系统**：Windows 10 / 11（64 位，内置 WebView2 运行时）

## 常用开发命令

```bash
npm install              # 安装前端依赖
npm run tauri dev        # 启动 Tauri 桌面开发模式（Vite 1420 + Rust）
npm run build            # TypeScript 类型检查 + Vite 生产构建
npm run tauri build      # 构建完整 NSIS 安装包（自动打包 todoflow-mcp.exe）
npm run tauri:fast       # 快速构建 dev-release 验证包
npm test                 # 运行前端 Vitest 全量测试
npm run test:smoke       # 运行轻量冒烟测试
npm run test:visual      # 运行视觉快照矩阵测试
npm run test:rust        # 运行 Rust 单元测试、集成测试与 MCP 端到端测试
npm run lint             # 运行 ESLint 检查
npm run check            # 运行完整自检（scripts/self-check.ps1）
```

> 提示：修改独立副窗口（悬浮窗、番茄钟、提醒弹窗、桌面便签）的前端代码后，请关闭并重启 `tauri dev` 进程以加载最新代码，避免依赖 Vite HMR。

## 代码与界面规范

- **语义配色令牌**：统一使用 `src/index.css` 定义的语义 CSS 变量（`--surface-*`、`--ink-*`、`--line-*`、`--action-*`、`--priority-0..4`、`--signal-*` 等），禁止在组件内硬编码孤立十六进制色值；六套主题下核心元素须通过 `src/test/themeTokens.test.ts` 的 WCAG AA 对比度校验。
- **页面骨架与浮层**：独立页面统一使用 `PageShell`（`PageChrome` / `PageScrollViewport` / `PageCanvasBody`）与四级滚动条（`.scroll-page` / `.scroll-panel` / `.scroll-popover` / `.scroll-hidden`）；所有下拉菜单与右键菜单必须使用 `<Portal>` + `fixed` 定位与 `.popover-surface border`。
- **Rust 命令约定**：Tauri v2 命令参数默认 camelCase，凡接收多词参数的 `#[tauri::command]` 必须显式标注 `rename_all = "snake_case"`；任何涉及 `.await` 的异步操作前必须先释放 SQLite `MutexGuard`。
- **多窗口铁律**：进程内禁止 `destroy()` 任何 WebView2 窗口（关闭改为 `hide()`）；动态创建桌面便签窗口的命令必须为 `async fn`。
- **命名与文案**：UI 文案统一使用简体中文；组件与文件名使用 PascalCase，hooks 与工具函数使用 camelCase；错误弹窗提示统一经 `errMessage()` 转换后再传给 `toast.error()`。

## 提交与 Pull Request 流程

1. Fork 本仓库并从 `master` 切出功能或修复分支（如 `feat/xxx` 或 `fix/xxx`）。
2. 提交信息使用中文，遵循语义前缀（如 `feat:`、`fix:`、`refactor:`、`docs:`、`test:`），一个提交聚焦一件事。
3. 功能或缺陷修复请同步补充单元测试 / 回归测试；如涉及快照变更请确认差异后再更新快照。
4. 提交 PR 前请确保通过全量自检（含 TypeScript 类型检查、ESLint、前端 Vitest、Rust 测试与严格 Clippy）：
   ```bash
   npm run check
   npm run build
   ```
5. 在 PR 描述中简要说明改动背景、影响范围以及验证方式，界面改动建议附带截图。
