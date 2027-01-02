# Changelog / 更新记录

## 1.5.4

### 中文

- 新增归档数量、日志占用和可清理无日志项概览。清理面板适配窄屏和 macOS 顶栏，并显示撤销进度、清理结果和复制失败提示。
- 确认前可核对工作区、会话 ID 和每条对话的处理方式。筛选隐藏已选对话时禁用「删除所选」；「清理无日志条目」只处理当前筛选结果中的可清理项。
- 切换空工作区时重置「连同根目录一起删除」选项。保护 DSH 标记的 Windows 桌面安装目录及其子目录，不影响单独删除对话。
- 在支持内置删除的 DSH 上，插件菜单改为「归档清理选项…」。排除正在删除或已删除的对话，作废涉及这些对话的确认，避免重复发送移除通知。
- 新增 DSH `0.4.1-alpha.1` 和 `0.4.1-alpha.2` 兼容标记，保持 `engines.dsh` 不变。扩展隔离集成测试，覆盖同进程重载、内置删除和会话移除通知。

### English

- Show archive totals, log size and removable entries without logs. Adapt the panel to narrow windows and the macOS title bar, and show undo progress, cleanup results and clipboard failures.
- Review the workspace, session ID and action for each chat before confirming. Disable **Delete selected** when filters hide selected chats, and limit missing-log cleanup to eligible filtered results.
- Reset the root-removal option when switching empty workspaces. Protect the Windows Desktop installation directory identified by DSH and its subdirectories without blocking chat-only deletion.
- Show **Archive cleanup options…** alongside native **Delete**. Exclude deleting or deleted chats, invalidate overlapping confirmations and avoid duplicate removal notices.
- Add compatibility markers for DSH `0.4.1-alpha.1` and `0.4.1-alpha.2` without changing `engines.dsh`. Extend isolated integration tests for same-process reloads, native deletion and session removal notifications.

## 1.5.3

### 中文

- 在 DSH `0.4.0-rc.2` 的桌面运行时上通过隔离集成测试，新增对应兼容标记，保留原有 `engines.dsh` 范围。
- 修复空闲会话尚未写出 JSONL 日志，或扫描期间刚好写出时的路径误报。扫描不主动写盘；确认重启删除后，仅刷新所选会话，核实实际日志、会话身份及活动状态后再入队。
- 删除前核对工作区持久成员，只解绑实际归属，避免连带清除其他隐藏成员。工作区清理在支持的 0.4 服务上还核对其他会话变更后的本机目录和解绑后仍跟随的环境。

### English

- Verify compatibility with the DSH `0.4.0-rc.2` desktop runtime in isolation and add its compatibility marker without changing `engines.dsh`.
- Recognize idle JSONL sessions before and during first publication. Scans do not force a write. Restart deletion flushes only the selected session and verifies the physical log, identity and activity before queuing it.
- Check durable workspace membership and detach only from the owning workspace without pruning hidden siblings. On supported 0.4 services, check changed local directories and environments still followed by detached sessions before cleaning a workspace.

## 1.5.2

### 中文

- 将 `engines.dsh` 放宽至 `^0.3.0-rc.3 || ^0.4.0-alpha.1`，覆盖 `0.4.0-alpha.2`、`0.4.0-alpha.3`、`0.4.0-rc.1` 及 `0.4.x` 后续版本，修复插件市场升级前检查的 0.4 兼容性提示。
- 适配 DSH `0.4.0-alpha.2`–`0.4.0-rc.1` 的独立全文搜索服务 `ctx.sessionSearch`（`@deepseek-ai/dsh-session-search-sqlite`）：在永久删除、重启删除和已删除对话残留清理后通过 `sessionPersistence.drainFlushed()` 与 `sessionSearch.searchSession()` / `stream()` 同步新的本地搜索索引，解决默认 `0.4.0-rc.1` 因 `session-query-sqlite` 固定 `openAt: never` 而始终显示「搜索已关闭」且无法同步搜索索引的问题；同时保留对 `0.3.x` 与 `0.4.0-alpha.1` 旧版 `ctx.sessionQuery` 索引的兼容支持。
- 适配 DSH `0.4.0-rc.1` 的 `workspace/session-deleted` 生命周期事件：在永久删除归档对话或孤立子代理日志后派发该事件通知宿主监听方，并监听外部 `workspaceRegistry.deleteSession()` 触发的 `workspace/session-deleted` 事件以自动清理对应的待重启队列和预览缓存。
- 在 `dsh.compatibility.dshReleases` 中新增 `0.4.0-rc.1` 兼容标记，细化不可删除存储后端（如 SQLite 会话持久化）的提示文案，并扩展针对 DSH `0.4.0-rc.1` 的隔离集成测试。

### English

- Broaden `engines.dsh` to `^0.3.0-rc.3 || ^0.4.0-alpha.1` to cover `0.4.0-alpha.2`, `0.4.0-alpha.3`, `0.4.0-rc.1`, and later `0.4.x` releases, resolving pre-upgrade compatibility warnings in the plugin market.
- Support the standalone `ctx.sessionSearch` service (`@deepseek-ai/dsh-session-search-sqlite`) introduced in DSH `0.4.0-alpha.2`–`0.4.0-rc.1`: reconcile deleted sessions and cleaned residue via `sessionPersistence.drainFlushed()` and `sessionSearch.searchSession()` / `stream()` instead of falsely reporting search disabled when `session-query-sqlite` uses `openAt: never`, while preserving legacy `ctx.sessionQuery` support for `0.3.x` and `0.4.0-alpha.1`.
- Emit `workspace/session-deleted` after permanently deleting archived chats or orphan subagent logs, and listen to `workspace/session-deleted` so external deletions through `workspaceRegistry.deleteSession()` cancel any pending restart requests and stale previews.
- Declare `0.4.0-rc.1` in `dsh.compatibility.dshReleases`, clarify refusal copy for non-deletable storage backends (such as SQLite session persistence), and expand isolated integration tests against DSH `0.4.0-rc.1`.

## 1.5.1

### 中文

- 将 `engines.dsh` 放宽至 `^0.3.0-rc.3 || 0.4.0-alpha.1`，并在 `dsh.compatibility.dshReleases` 中补回 `0.3.0-rc.3` 与 `0.3.0-rc.4`；在残留清理中对缺失 `pinnedSessionIds` 或 `sessionPersistence.identity` 的环境做兼容降级。
- 新增「清理空工作区」入口（归档列表为空时亦可使用），支持扫描已无对话的独占工作区，复用路径保护、目录指纹预览与输入文件夹名二次确认流程，清空残留文件或连同根目录与 DSH 登记一并移除。
- 细化 `WORKSPACE_SHARED` 占用诊断，明确区分重叠工作区名称、已删对话留下的孤立子代理日志、当前对话自身的子代理日志与其他会话，并在弹窗中提供直达「检查已删除对话残留」的快捷按钮。
- 「检查已删除对话残留」支持检测与持锁清理父对话已删除的孤立子代理/派生会话日志（含裸 UUID 会话、嵌套子代理及关联投影缓存），同时支持同一工作区内多条已核实缺失的隐藏成员成组清理，清理后即可正常清空或移除工作区。
- 清理面板新增工作区标签显示、标题/工作区/会话 ID 搜索、状态筛选、按时间/大小/工作区排序及归档状态变更自动刷新；会话右键菜单补充图标与分隔线。
- 稳定性与安全加固：扫描与停机队列串行化并复用 `sessionPersistence.list()`；优化深层目录符号链接校验，允许大小写不敏感系统上仅大小写不同的 `cwd` 与嵌套同名目录；检查活跃会话 `workingDirectory`；宽容 5 分钟内轻微时钟回拨；严格校验 `Sec-Fetch-Site` 与请求字段；修复焦点恢复、单选组焦点陷阱、关闭弹窗中止请求及 `CLEANUP_INCOMPLETE` 保留已删除工作区提示等问题。

### English

- Broaden `engines.dsh` to `^0.3.0-rc.3 || 0.4.0-alpha.1` and restore `0.3.0-rc.3` and `0.3.0-rc.4` in `dsh.compatibility.dshReleases`, with graceful fallbacks in residue cleanup when `pinnedSessionIds` or `sessionPersistence.identity` is omitted.
- Add **Clean up empty workspaces** (available even when the archive is empty) to review and empty or remove dedicated workspaces with no remaining chats, reusing all safety guards, tree fingerprinting and typed folder-name confirmation.
- Report structured `WORKSPACE_SHARED` blocker details distinguishing overlapping workspace names, orphan subagent logs from deleted chats, child subagent logs of the chat being deleted, and other sessions, with an inline **Check deleted chat residue** shortcut in the dialog.
- Extend **Check deleted chat residue** to detect and lock-delete verified orphan derived session logs (including bare-UUID subagents, nested subagent chains and their projection caches) whose parent chat is confirmed absent, and support atomic grouped cleanup for multiple verified-absent hidden workspace members.
- Add workspace tags, search, status filtering, sorting (last activity, size, workspace) and automatic refresh on archive updates to the cleanup page, plus a separator and trash icon on the session menu item.
- Harden reliability and safety: serialize scans behind mutations and reuse `sessionPersistence.list()`; optimize in-tree symlink verification, allow case-differing `cwd` on case-insensitive systems and nested folders sharing protected top-level names; check live session `workingDirectory`; tolerate minor backward clock skew (up to 5 minutes) for restart requests; enforce `Sec-Fetch-Site` and strict request keys; fix focus restoration, radio-group focus trapping, aborting in-flight scan on dialog close, and preserving `workspaceRemoved` in `CLEANUP_INCOMPLETE` messages.

## 1.5.0

### 中文

- 新增「检查已删除对话残留」，独立预览和确认清理已核实的孤立投影缓存、置顶记录和工作区关联。仅归档不会触发删除。
- 永久删除后按批次请求 DSH 同步已有搜索索引，也可单独同步。禁用搜索时不打开索引，索引故障不重试已提交的删除。
- 0.4 在已核实的纯后端目录上使用原生删除预留。保留兼容模式与文件管理器元数据保护，减少重启失败日志中记录的标识信息。

### English

- Review and confirm stale projection caches, pins and workspace links independently. Archiving alone never purges a chat.
- Reconcile existing search indexes once per committed batch or on request. Do not enable search or retry completed deletions on sync failure.
- Use native 0.4 reservations for backend-only directories, preserve desktop metadata via the fallback and limit identifiers in restart warnings.

## 1.4.0

### 中文

- 支持 DSH 0.3.0-rc.5 和 0.4.0-alpha.1。修复 0.4 工作区改用环境资源后目录预览失败的问题，核对其他工作区的全部目录；拒绝不支持删除的后端。
- 删除工作区最后一条已归档对话时，可在清空文件之外，另选删除根目录和工作区登记。默认只删除对话。共享目录、多目录工作区、批量操作和无日志条目不能删除工作区。
- 预览、二次确认和重启请求绑定到所选范围。整区删除可在重启前撤销，旧版清空请求不会删除根目录。若文件删除和登记清理只有部分完成，单独提示检查。

### English

- Support DSH 0.3.0-rc.5 and 0.4.0-alpha.1. Fix workspace previews on environment-based workspaces, check every directory of other workspaces and respect backend deletion capabilities.
- For the last remaining chat, optionally remove the reviewed root and registration as well as the files. Default to chat-only deletion. Exclude shared or multi-folder workspaces, batch operations and missing logs.
- Bind the preview, confirmation and restart request to the chosen scope. Pending removals can be undone. Legacy empty-only approvals never remove the root. Report partial cleanup separately.

## 1.3.0

### 中文

- 适配 DSH 0.3.0-rc.3，最低版本由 rc.1 调整为 rc.3。无法核对 JSONL 日志是否存在时，停止删除并保留登记记录。
- 新增可选的工作区清空。默认保留文件，仅单条对话可申请清空独占目录。预览路径、数量和大小后，输入目录名二次确认。清空包括隐藏文件、既有文件和 `.git`，保留根目录。
- 重启删除会再次核对日志和目录指纹。撤销或取消归档会同时取消文件清空。单条请求移除失败不会阻止其他请求继续处理。
- 多代日志清理中断后，在同一次运行中重试时仍识别已核实且未变化的 AppleDouble 配对文件。
- 调整确认弹窗的主题遮罩、可滚动内容、键盘焦点和窄屏按钮。混合批次分别显示立即删除、重启删除及仅清理登记的数量。状态变化或请求超时后需重新核对。

### English

- Target DSH 0.3.0-rc.3 and raise the minimum from rc.1 to rc.3. Keep registry entries when JSONL absence cannot be verified.
- Add opt-in cleanup for a single chat's dedicated workspace. Files are kept by default. Review the path, counts and size, then type the folder name to confirm. Cleanup includes hidden and pre-existing files and `.git`, preserving the root folder.
- Recheck log and folder fingerprints on restart. Undo or unarchive to cancel both operations. Isolate failures while consuming individual pending requests.
- Recognize previously verified, unchanged AppleDouble sidecars on same-process retries of interrupted multi-generation cleanup.
- Align the confirmation dialog with the DSH theme, scroll long content, improve keyboard focus and adapt buttons to narrow screens. Show separate counts for immediate, deferred and record-only cleanup. Require fresh review after changes or timeouts.

## 1.2.1

### 中文

- 修复 Finder 和 Windows 资源管理器生成的元数据导致归档会话检查失败、无法立即删除或安排重启删除的问题。感谢 [@Lord-Klavier](https://github.com/Lord-Klavier) 在 [#1](https://github.com/trimine/dsh-purge-archived/pull/1) 中反馈。
- 保留已识别的元数据和配对的 AppleDouble 文件。它们不计入日志大小和重启校验指纹。未知文件、链接和子目录仍会阻止删除。

### English

- Fix Finder and Windows Explorer metadata blocking scans, immediate deletion and deletion on restart. Thanks to [@Lord-Klavier](https://github.com/Lord-Klavier) for reporting this in [#1](https://github.com/trimine/dsh-purge-archived/pull/1).
- Preserve recognized metadata and paired AppleDouble files. Exclude them from log sizes and restart fingerprints. Unknown files, links and subdirectories still block deletion.

## 1.2.0

### 中文

- 修复 DSH 0.3.0-rc.1 中空闲会话仍由 Web 控制器持有 Agent 和 JSONL 写入锁，导致归档对话被错误标为“运行中”且删除失败的问题。
- 用 `workspace/session-activity` 汇总正在运行的 Agent、后台作业、子代理与定时任务。单独报告写锁争用与文件或权限错误。
- 冷会话仍在写入锁保护下立即删除。空闲但仍加载的会话可选择“下次完整重启时删除”；完整重启后重新核对归档、会话生命周期和全部日志代，活动会话、被修改的日志或不可读取的日志不会删除。
- 清理面板支持查看与撤销待删除项。取消归档也会撤销请求。请求 7 天后过期，在下次启动时尝试一次，失败需重新确认。
- 将归档读取改为 0.3.0-rc.1 的 `workspaceRegistry.archivedSessionIds`，扫描时隔离单条记录错误；修正投影缓存状态详情和新 DSH 远程路由 owner 准入。
- 加强文件代识别、同编码检查、硬链接拒绝以及真实 JSONL 文件指纹复核。

### English

- Fix archived idle conversations being reported as running and undeletable on DSH 0.3.0-rc.1, where the Web controller can retain an idle Agent and its JSONL writer lock.
- Use `workspace/session-activity` to detect active turns, jobs, subagents, and schedules. Report writer contention and filesystem failures separately from active work.
- Keep immediate deletion under the persistence writer lock for cold sessions. Offer deletion on the next full Host restart for idle loaded sessions; recheck the archive mark, lifecycle identity, and every log generation before removal. Active, changed, or unreadable sessions are skipped.
- Show pending requests and let users cancel them in the cleanup panel or by unarchiving. Requests expire after seven days and are attempted once on the next Host start. A failed attempt requires fresh confirmation.
- Use the 0.3.0-rc.1 archive registry API, isolate per-entry scan failures, correct cache details, and authenticate routes with the current owner Peer.
- Tighten generation validation, compression consistency, hard-link refusal, and physical JSONL identity checks.

## 1.1.1

### 中文

**恢复插件内删除，并改为持锁删除。** 不再需要在 DSH 之外手动清理磁盘文件。

- 删除前通过 `sessionPersistence.open(id, 'write')` 取得跨进程写入锁；持锁期间删除日志文件，释放后再清理归档标记、工作区成员与投影缓存。
- 删除后重新校验 `stat(id)`：日志仍在则不动登记记录，返回 `LOG_STILL_PRESENT`，避免假删除。
- 会话正在打开或存在运行中的写入者时拒绝删除（`SESSION_IN_USE` / `LOCK_UNAVAILABLE`），不再要求重启 DSH。
- 路径取自后端返回的 `location`，不再假设 `DSH_HOME` 布局，支持自定义存储根目录。
- 投影缓存改为通过存储域记录删除，而非按固定路径删文件。
- 工作区成员对所有工作区无条件执行幂等 detach，修复成员被过滤后漏清理的问题。
- 批量删除串行化；重复 id 只处理一次；非法 id 整批拒绝。
- 扫描与删除仍要求 DSH owner 身份与同源请求。

### English

**Restored in-plugin deletion, now lock-based.** No more manual disk cleanup outside DSH.

- Before deleting, take the cross-process writer lock via `sessionPersistence.open(id, 'write')`; remove log files while holding it, then clear the archive mark, workspace membership and projection cache.
- Re-check `stat(id)` afterwards: if a log survives, registry state is left untouched and `LOG_STILL_PRESENT` is returned, so a deletion is never faked.
- Refuse when the conversation is open or has a running writer (`SESSION_IN_USE` / `LOCK_UNAVAILABLE`); no DSH restart is required.
- Paths come from the backend's `location`, so custom storage roots work instead of assuming the `DSH_HOME` layout.
- The projection cache is cleared through the storage domain record rather than a fixed file path.
- Workspace membership is detached idempotently on every workspace, fixing members hidden by the filtered getter.
- Batch deletions are serialized; duplicate ids run once; malformed ids reject the whole batch.
- Scan and delete still require an authenticated DSH owner and same-origin requests.

## 1.0.2 — 2026-11-10

### 中文

**重要变更：暂停 DSH 运行期间的本地会话删除。** 此版本保留扫描和详情查看，不执行文件、缓存或登记记录清理，也不包含离线清理工具。

- 澄清操作对象是本地会话存储，而非云端数据；DSH 登记记录不是 Windows 注册表。
- 扫描和删除入口增加 DSH owner 身份验证。删除入口明确返回 `UNSUPPORTED_SAFE_DELETE`，避免与会话恢复或其他写入者竞争。
- 归档状态和文件系统读取失败不再静默视为文件不存在；拒绝链接存储路径。
- 修复语言跟随 DSH 设置、复制文件路径混入大小、弹窗焦点管理、重复提交、部分失败重试和请求取消/超时。
- 增加批量上限和活会话保护；删除暂停状态在界面中明确显示。
- 重写中英双语用户说明，列出实际可用功能、默认存储布局限制和数据范围。
- 新增 19 项隔离回归测试，覆盖 Host 安全边界与 Client 交互。

### English

**Important change: deletion of local conversation data while DSH is running is paused.** Scanning and details remain available. This version does not remove files, caches or registry records and does not include an offline cleanup utility.

- Clarify that the scope is local conversation storage, not cloud data; DSH registry records are not the Windows Registry.
- Require authenticated DSH owner access for scan and deletion entry points. Deletion explicitly returns `UNSUPPORTED_SAFE_DELETE` to avoid races with session restoration and other writers.
- Do not silently treat archive-state or filesystem read errors as missing files; reject linked storage paths.
- Fix DSH locale synchronization, raw path copying, modal focus management, duplicate submissions, partial retries and request cancellation/timeouts.
- Add batch limits and live-session protection; clearly display the paused deletion state.
- Rewrite the bilingual user documentation with available features, default-layout limitations and data scope.
- Add 19 isolated regression tests for Host security boundaries and Client interactions.

## 1.0.1 — 2026-11-05

### 中文

- 新增侧边栏归档管理面板、批量选择及无效条目清理入口。
- 新增会话 ID、日志文件及大小、缓存路径、工作目录和日志格式等详情。
- 统一插件显示名称为「清理已归档对话」，补充中文文档。
- 修复确认按钮文字不可见及批量确认文案问题。

> 此版本的运行期删除实现已在 1.0.2 中暂停，不应将旧版行为理解为当前可用能力。

### English

- Add a sidebar archive-management panel, batch selection and missing-log cleanup entry points.
- Add session IDs, log files and sizes, cache paths, working directories and log-format details.
- Align the display name to “Clean up archived chats” and add Chinese documentation.
- Fix confirmation-button text visibility and batch-confirmation wording.

> The runtime deletion implementation from this version is paused in 1.0.2; historical behavior does not describe the current feature set.
