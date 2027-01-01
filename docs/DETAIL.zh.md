# Better Sessions · 增强会话管理 (v2.1.0 — DSH 0.4+)

面向 DeepSeek Harness 的会话管理器（按日分组、固定、标签、备注、原生全文搜索、批量归档/删除与 Markdown 导出），并通过 DSH 0.4 原生 `ctx.workspaceRegistry.deleteSession()` API 提供轻量的菜单内两步永久删除。

## 会删除的内容

- 会话日志及所有关联的 `subagent` 和 `side`（侧边对话）子会话（通过 DSH 0.4 原生级联与跨进程写锁）。
- 工作区归属、置顶与归档状态。
- 投影缓存文件（`<DSH_HOME>/storages/session_projcache/sessions/<id>.json*`）。
- 绑定到已删除会话的定时提醒。
- 会话专属溢出目录（`<tmpdir>/dsh-spill-*/`）。
- 插件元数据条目（`.dsh-session-meta.json` 中的标签与备注）。

## 会保留的内容

- 工作区中生成的项目文件（请使用 Git 回退）。
- 跨会话共享的内容寻址附件。
- 独立的 `fork` 与 `rewind` 会话。

## 安全流程

1. **校验**：通过受保护的 `POST /api/better-sessions` 路由校验请求和会话 ID。
2. **预览**：第一次点击删除时预先检查 `subagent` + `side` 子会话、内存驻留与运行中任务，并在菜单内原地进入二次确认；批量删除通过 `preview-batch` 在确认前显示关联子会话数量与运行状态。
3. **写前拒绝（Fail-closed）**：
   - `ACTIVITY_CHECK_FAILED` — 活动检查抛出异常时中止删除。
   - `SUBAGENT_DELETE_FORBIDDEN` — 父会话存在时拒绝单独删除子代理会话。
   - `SESSION_PENDING` — 存在未落盘写入句柄。
   - `SESSION_ACTIVE` — 未确认停止运行中任务时拒绝。
   - `SESSION_LOADED` — 会话仍驻留内存且未传入 `force: true` 时拒绝。
4. **停止与释放**：使用 DSH 0.4 `{ sessionIds }` 格式派发 `workspace/session-stop`，并在调用 `deleteSession()` 前释放进程内持有的会话。
5. **原生删除与后续清理**：调用 `workspaceRegistry.deleteSession()`（失败时绝不回退到手动 `rm`），随后针对已确认删除的 ID 清理投影缓存、定时提醒、溢出文件、插件元数据并广播 `api-session/removed`（补齐 DSH `0.4.0-rc.1` `#16727` 缺口）。

## 原生 DSH 0.4 集成

- **全文搜索**：直接委托给 `ctx.sessionSearch`（`仅对话正文` 检索 `['prompt', 'response']`；标题、标签与备注始终支持本地快速匹配）。
- **Markdown 导出**：调用 DSH 原生 `GET /api/session.markdown?sessionId=...`，在 iOS 独立 PWA 中自动调用系统分享面板。
- **会话状态**：订阅 DSH 0.4 的 `uiSession:sessionStatus` 服务。
