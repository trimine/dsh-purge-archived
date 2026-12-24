# Changelog / 更新记录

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
