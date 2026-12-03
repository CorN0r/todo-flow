# 安全策略

## 报告漏洞

如果你发现 TodoFlow 存在安全漏洞（包括本地数据隔离、凭证存储、CSP 或 MCP 工具权限问题），请**不要**通过公开 Issue 披露细节。

请通过私密渠道联系项目维护者，并提供复现步骤与影响范围，我们将尽快确认并修复。

---

## 安全设计与数据边界

### 1. 本地优先存储

- 任务、标签、习惯、进展记录与偏好设置默认仅保存在本机 SQLite 数据库（`%APPDATA%/com.todoflow.desktop/`）中，应用无需注册账号、默认不向任何远端服务器上报数据。
- 多工作区之间在文件系统层面隔离各自的 `todo.db` 与 `attachments/` 目录。

### 2. 内置 AI 模型的凭证保护（BYOK）

- 内置 AI 功能完全可选，仅在用户主动配置模型并手动触发（如验证模型、AI 拆解、描述润色、今日行动建议、日/周回顾）时，向用户指定的 OpenAI 兼容地址发起 HTTPS 请求。
- **API Key 仅保存在 Windows 凭据管理器**（`keyring` 条目 `com.todoflow.desktop/ai/<connection_id>`），不会写入 SQLite 数据库，不包含在 `.db` 备份文件中，也不参与跨端同步，前端界面无法读回原始明文 Key。
- 本机仅记录脱敏后的调用摘要（用途、状态、耗时、错误码、Token 用量，滚动保留 30 天 / 1000 条），不长期存储请求正文与完整模型回复。

### 3. 本地 Agent 集成（MCP / CLI）

- `todoflow-mcp.exe` 通过标准输入输出（stdio）与本地 AI 客户端通信，直接读写本地 SQLite 数据库，不监听网络端口、无需外部鉴权。
- 这意味着接入的 AI Agent 拥有与当前 Windows 用户同等的任务读写权限。请在接入第三方提示词或外部上下文时注意提示词注入风险；如需隔离环境，可使用 `--profile <工作区名称>` 将 Agent 限定在专用工作区。

### 4. WebView 内容安全策略（CSP）与跨端同步

- 生产构建通过 `tauri.conf.json` 强制执行 CSP（`default-src 'self'; img-src 'self' asset: https://asset.localhost data:; style-src 'self' 'unsafe-inline'`），仅允许本地打包资源、本地附件协议与富文本嵌入的 `data:` 图片加载，阻断外部远程脚本与资源注入。
- 跨端同步（预览功能）仅同步白名单内的任务、标签与提醒数据；桌面便签、多工作区清单、AI 连接与凭据、本机进展与回顾均不随同步外发。
