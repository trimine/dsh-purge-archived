# dsh-purge-archived

[中文](#中文) | [English](#english)

## 中文

**清理已归档对话**用于删除 DeepSeek Harness 本地归档。打开侧边栏同名面板，查看归档数量、日志占用和可清理的无日志项。默认保留工作区文件。

勾选对话并点击「删除所选」。确认前可核对工作区和会话 ID；批量操作可展开「核对所选对话」，逐条查看是立即删除、下次启动时删除，还是仅清理登记。对于「空闲 · 已加载」的对话，重启前可在面板点击「撤销」。

「空闲 · 未写入磁盘」表示 DSH 尚未保存这条对话的日志，并非日志丢失。扫描不会主动写盘。确认「下次启动时删除」后，插件会先让 DSH 保存并核验日志，再登记请求。此状态不能同时清理工作区文件。

| 你想做什么 | 选择哪个入口 | 工作区文件 |
| --- | --- | --- |
| 永久删除已归档对话 | 「删除所选」或「归档清理选项…」（旧版为「永久删除…」） | 默认保留 |
| 移除归档列表中已无日志的条目 | 「清理无日志条目」 | 保留 |
| 核对已删除对话留下的缓存、置顶、工作区关联与孤立子代理日志 | 「检查已删除对话残留」 | 保留 |
| 清空工作区，或连同根目录和登记一起删除 | 在最后一条有日志的归档对话上单独确认范围 | **永久删除** |
| 清空或移除已无对话的空工作区 | 「清理空工作区」 | **永久删除** |

如需在删除最后一条对话时一并清空工作区，请在删除**之前**选择范围；若工作区对话已全部删除，也可通过「清理空工作区」单独核对后清空或移除。「检查已删除对话残留」本身不会删除目录。

### 检查已删除对话残留

**归档不是删除。** 未确认删除的对话不会自动清理。请在侧边栏「清理已归档对话」中永久删除要移除的归档对话。每批删除成功后，插件会尝试让 DSH 同步已启用、已初始化的本地搜索索引。重启删除只在实际执行后同步。索引同步失败不代表日志删除失败。

即使归档列表为空，也可使用「检查已删除对话残留」。先核对会话 ID 和数量，再点「清理已核对的残留」。每批最多 100 个会话，预览 5 分钟内有效且只能使用一次。未发现可清理记录但已有可用索引时，可单独选择「同步搜索索引」。这个按钮不代表索引中一定有残留。

- 候选包括已缺失对话的投影缓存、置顶记录与工作区关联，以及父对话已核实删除的孤立子代理/派生会话日志（`subagent`/`side`/`rewind`）。仍有现存父对话的派生会话、普通分支对话，以及已归档、已置顶、已挂在工作区、已加载、有活动、待重启删除或无法验证的会话均不会清理。已归档但无日志的条目请用「清理无日志条目」。
- 执行前重新检查。若移除某条工作区关联可能连带移除其他隐藏成员，就跳过该条。状态变化或记录已更新时也会跳过。部分失败后请重新检查；不会在后台不断重试。
- 索引同步使用 DSH 的公开本地搜索接口，依据当前对话集合更新**整个索引**。不会直接改数据库、删除索引文件或开启已禁用的搜索。没有可用索引时只清理可验证的记录。
- 本操作不会删除现存主对话日志、分支对话、工作区文件、共享附件或工具输出临时文件。附件按内容共享，临时文件可能被其他会话引用。搜索索引与缓存清理是逻辑删除，不保证磁盘级不可恢复；系统备份、其他会话中的副本、全局运行日志和外部服务记录不在范围内。

### 删除最后一条对话时，清空文件夹或删除整个工作区

**默认只删除对话，保留工作区和文件。** 请先备份。工作区中其他对话必须已永久删除；未归档、已归档、待重启删除都仍算在内。若刚安排了重启删除，请等它实际完成后再刷新。单独勾选最后一条有日志的归档对话，点击「删除所选」，或从该对话的「… → 归档清理选项…」（旧版为「永久删除…」）进入。

1. 勾选「同时清空工作区文件夹」会保留空的根目录和 DSH 登记。要彻底移除工作区，再勾选「连同根目录一起删除，并从 DSH 移除该工作区」。两项默认都不勾选。
2. 点击「核对文件范围」。此时尚未删除。请核对完整路径、文件数、子文件夹数和大小。**包括其他已删对话留下的文件、隐藏文件、原有文档、代码和 `.git`，即使与本次对话无关。操作不经过回收站。**
3. 输入弹窗指定的文件夹名，确认对应的操作。删除整个工作区时按钮为「删除工作区和对话」或「重启时删除工作区和对话」。点击「上一步」可更改范围，按 Esc 可取消。预览 5 分钟内有效，只能用一次。

批量删除和「清理无日志条目」不能操作工作区文件。要求日志中的工作目录与 DSH 登记的唯一目录一致。0.4 的多目录工作区不能整区删除或清空；如果其他工作区的任一目录重叠、还有其他会话日志或已删对话留下的孤立子代理日志指向目录内、存在链接或跨设备条目，或目录受保护、超过 20,000 个条目或 64 层，操作会被拒绝并说明具体占用来源。若仅被孤立子代理日志拦住，可直接点击弹窗中的「检查已删除对话残留」清理后再重试；取消勾选仍可只删除对话。

重启前撤销或取消归档会取消整项请求。执行前重新核对成员、日志及目录清单指纹，发生变化时跳过。旧版的清空授权不会变成整区删除。请关闭占用该目录的程序，清理时不要创建新对话或文件。清理按预览清单逐项执行，无法原子回滚。整区删除只移除已空的根目录，再按原 ID 移除登记。如果中断，请先检查目录和 DSH 工作区列表，再处理无日志登记。

### 清理空工作区

即使归档列表为空，也可在清理面板点击「清理空工作区」，处理对话已全部删除但仍留有残留文件或登记的独占工作区。

- 仅列出已核实 0 条可见会话的工作区，并标明不可清理的具体原因（如隐藏的已删除对话关联、孤立子代理日志、重叠工作区等）；被残留关联或孤立子代理拦住时，弹窗内提供直达「检查已删除对话残留」的快捷按钮。
- 复用与最后一条对话联动清理相同的安全护栏：拒绝多目录工作区、与其他工作区目录重叠、仍有游离或活跃会话指向该目录、受保护目录、链接或跨设备条目以及超过 20,000 个条目或 64 层的目录。
- 选定工作区后需先点击「核对文件范围」，再输入文件夹名二次确认。默认仅清空文件夹，也可勾选「连同根目录一起删除，并从 DSH 移除该工作区」。切换工作区后需重新勾选。文件不经过回收站。

### 为什么需要它

DSH 归档后会保留本地对话日志。只有仍在归档列表中的对话才能永久删除。「检查已删除对话残留」只处理已不存在的对话留下的记录，不能用来删除现存对话。

### 删除是怎么做的

1. 通过 DSH 的 `workspace/session-activity` 检查 Agent 回合、后台作业、子代理和定时任务。存在活动或无法核实状态时拒绝删除。
2. 在支持 `reserveDeletion` 的 JSONL 后端，对只有已核实后端文件的会话目录优先使用原生删除预留。0.3（rc.3–rc.5）或有文件管理器元数据的目录使用 `sessionPersistence.open(id, 'write')` 持锁逐个删除日志。空闲但仍加载的会话可在**完全退出并重新打开 DSH**后再尝试。
3. 重启后的请求再次核对归档状态、会话创建时间、所选日志和全部格式代的文件指纹。日志变化、仍有活动或仍被本机加载时会跳过；请求不会自动反复尝试。
4. 日志确认消失后，清理投影缓存、工作区成员与归档标记，并通知已连接的客户端。

重启删除请求 7 天内有效。取消归档也会撤销请求。插件会在执行前移除请求，失败后需重新确认。普通页面刷新和同一进程内的插件重载不会触发删除。若日志已删除但登记清理中断，可再用「清理无日志条目」完成清理。

### 面板与入口

- 侧边栏 **清理已归档对话**：列出已归档对话、所属工作区标签、活动状态和日志信息，支持按标题/工作区/会话 ID 搜索、按状态筛选、排序（最近活动 / 占用大小 / 工作区）、批量删除、撤销待重启删除，并提供「检查已删除对话残留」与「清理空工作区」入口。
- 顶部统计显示全部归档；「全选」和「清理无日志条目」只针对当前筛选结果中符合条件的条目，每批最多 500 条。如果筛选隐藏了已选对话，「删除所选」会暂时禁用，请先重置筛选核对，或取消选择。
- 会话「…」菜单：DSH `0.4.1-alpha.2` 支持内置「删除」时，插件入口为 **归档清理选项…**，旧版为 **永久删除…**。需要重启删除或核对工作区文件时，请选插件入口。内置「删除」使用 DSH 自己的确认流程，还会一并删除关联的子代理和侧对话。
- 展开条目可查看会话 ID、日志目录、日志文件及大小、缓存状态、日志格式，并复制 ID 或路径。

### 会删除什么，不会删除什么

插件会删除该会话的本地日志、投影缓存记录、归档标记和工作区成员记录。原生删除由后端管理自己的目录和锁；兼容模式只移除空目录，不删除锁文件。插件不自行清扫其他日志目录。

**仅在 DSH 的会话日志目录内**，插件保留 Finder 和资源管理器生成的 `.DS_Store`、`.localized`、`Icon\r`、`Thumbs.db`、`desktop.ini`，以及与同目录日志、锁文件或上述元数据配对的 `._` 文件。这些文件不计入日志大小，不影响重启删除。日志目录中有其他未知文件、子目录或链接时，插件会拒绝删除。此保护不适用于你另行确认清空的工作区文件夹。

普通删除保留工作目录里的文档和代码。单独确认清空时，目录内的附件、备份和导出也会删除。插件不会追踪或清理其他目录中的副本。

### 无法删除的情况

插件会明确报告，不会假装成功：

- 会话仍有 Agent 回合、后台任务、子代理或定时任务 → 等待任务结束后刷新。
- 对话空闲但 DSH 仍持有它 → 可选择下次完整重启时删除；退出 DSH 前可以撤销。
- 另一个 DSH 进程持有写入锁 → 关闭该实例或等待写入结束；插件不会把锁争用误报成运行中的 Agent。
- 日志文件删不掉（被其他程序占用等）→ 登记记录保持不变，可重试；详情里有具体路径。
- 已不在归档集合中 → 拒绝删除，避免误删普通对话。

### 安装与更新

在 DSH 的 **插件 → 添加插件** 中输入 `dsh-purge-archived`。也可以通过 CLI：

```sh
dsh plugin --profile desktop add dsh-purge-archived
```

从源码目录安装时指向该目录即可（链接安装请保留目录）。升级后重启 DSH 并刷新页面。

### 兼容性与隐私

1.5.4 保持 `engines.dsh` 范围 `^0.3.0-rc.3 || ^0.4.0-alpha.1`，新增 `0.4.1-alpha.1` 和 `0.4.1-alpha.2` 兼容标记。隔离 Host 测试覆盖桌面版 `0.4.0-rc.2` 和上述两个 npm 预发布版。此前版本已验证 `0.3.0-rc.5`、`0.4.0-alpha.1` 和 `0.4.0-rc.1`。在 `0.4.0-alpha.2` 及以上版本优先通过 `ctx.sessionSearch` 同步全文索引，早期版本回退至 `ctx.sessionQuery`。

插件会从菜单和列表中排除 DSH 客户端标记为正在删除或已删除的对话。若已打开的确认窗口包含这些对话，整批都需重新核对。DSH 已从 `workspace/session-deleted` 转发移除通知时，插件不再重复发送。

插件会保护 DSH 标记的 Windows 桌面安装目录及其子目录。即使该目录已登记为工作区，也不能通过插件清空或移除；仍可选择只删除归档对话。

0.3 读取工作区路径，0.4 读取默认环境的主目录及资源。清理工作区时，还会通过可用的 DSH 会话状态核对其他会话当前的本机目录及跟随的环境，即使会话已解绑。若解绑会连带移除其他隐藏成员，将停止删除，请先检查已删除对话残留。

仅支持可核验并允许删除的 JSONL 后端（Zstandard 或未压缩）；不支持删除的存储后端（如 SQLite 会话持久化）会安全拒绝删除。重启请求保存于 DSH `json` 键值存储，工作区操作额外保存清单指纹和整区删除标志，不保存文件内容或路径。升级到 0.4 前请备份 DSH 数据，避免其工作区格式迁移影响回退。

扫描与删除入口仅向通过 DSH 认证的 owner 开放，同源校验；插件不上传对话内容，也不访问外部网络。

问题反馈：[GitHub Issues](https://github.com/trimine/dsh-purge-archived/issues)。

## English

**Clean up archived chats** deletes archived DeepSeek Harness conversations. Open the sidebar panel to see archive totals, log size and removable entries without logs. Workspace files are kept by default.

Select chats and choose **Delete selected**. Check the workspace and session ID before confirming. For a batch, expand **Review selected chats** to see which chats will be deleted now or on restart and which entries only need their records removed. For an **Idle · loaded** chat, you can undo the request in the panel before quitting.

**Idle · not yet saved** means DSH has not yet written the log, not that a log went missing. Scanning does not force a write. Confirming **Delete on restart** saves and verifies the log before queuing the request. Workspace cleanup is unavailable in this state.

| Goal | Action | Workspace files |
| --- | --- | --- |
| Permanently delete an archived chat | **Delete selected** or **Archive cleanup options…** (**Delete permanently…** on older hosts) | Kept by default |
| Remove an archived entry whose log is missing | **Clean up missing logs** | Kept |
| Review stale caches, pins, workspace links and orphan subagent logs | **Check deleted chat residue** | Kept |
| Empty a workspace or also remove its root and registration | Confirm the scope separately on the last archived chat with a log | **Permanently deleted** |
| Empty or remove a workspace with no remaining chats | **Clean up empty workspaces** | **Permanently deleted** |

Choose the folder cleanup option **before** deleting the last chat, or use **Clean up empty workspaces** afterwards once no chats remain. **Check deleted chat residue** itself never deletes workspace folders.

### Check deleted chat residue

Archiving alone does not delete anything. After each committed batch the plugin asks DSH to reconcile an existing, enabled local search index. Deferred deletions sync after execution, not when queued. Index failures do not undo deletion.

Choose **Check deleted chat residue** even when the archive is empty. Review the IDs and counts, then choose **Clean reviewed records**. Each single-use review covers up to 100 missing chats and expires in five minutes. If no records qualify but an index is available, you can still choose **Sync search index**. The button does not mean stale index entries were found.

- Eligible items include verified missing projection-cache, pin and workspace membership records, plus orphan derived session logs (`subagent`/`side`/`rewind`) whose parent conversation has been confirmed absent. Derived logs with a surviving parent, ordinary forked chats, and stored, archived, pinned, workspace-attached, resident, active, pending, ambiguous or changed sessions are excluded. Use **Clean up missing logs** for archived entries with missing logs. Review again after a partial failure.
- DSH's public search method reconciles the **whole index** against current chats. No direct database writes, database removal or enabling disabled search. The review never deletes surviving primary chat logs, forks, workspace files, shared attachments or spilled tool output. Other chats may still need those files.
- This is logical deletion, not secure erasure. Copies in other conversations, global logs, system backups and external services are out of scope.

### Empty a folder or remove a workspace with its last chat

**Workspace files and registration are kept by default.** Back up the folder first. All other chats must have been permanently removed. Archived, unarchived and pending chats still count. Wait for any queued deletions to complete and refresh. Select the last archived chat with a stored log by itself and choose **Delete selected**, or open **Archive cleanup options…** (**Delete permanently…** on older hosts) in that chat's menu.

1. Check **Also empty the workspace folder** to keep the root folder and registration. For full removal, also check **Also delete the root folder and remove the workspace from DSH**. Neither is selected by default.
2. Choose **Review files**. The preview does not delete anything. Check the full path, file count, subfolder count and size. **This includes files left by deleted chats, hidden files, existing documents, source code and `.git`, even if unrelated to the chat. Deletion bypasses the recycle bin.**
3. Type the folder name shown, then confirm the selected scope. For full removal choose **Delete workspace and chat** or **Delete workspace and chat on restart**. Choose **Back** to change scope or press Escape to cancel. Each preview is valid once for five minutes.

Batch deletion and missing-log cleanup cannot remove workspace files. The recorded working directory must match a dedicated, registered workspace with exactly one folder. Multi-folder environments, overlapping resources of other workspaces, other session logs or orphan subagent logs pointing into this folder, protected paths, links, cross-device entries and trees exceeding 20,000 entries or 64 levels are refused with the specific blocker explained. When blocked only by orphan subagent logs, use the inline **Check deleted chat residue** shortcut to clean them up first, or uncheck the option to delete only the chat.

Undoing the request or unarchiving before restart cancels the whole request. The Host rechecks membership, log and folder fingerprints. Previous empty-only requests cannot authorize full removal. Close other programs using the directory first and avoid creating chats or files during cleanup. Cleanup processes the reviewed list one item at a time and cannot roll back. Full removal deletes the empty root, then deregisters the workspace by its original ID. If interrupted, check the folder and workspace list before cleaning up missing-log records.

### Clean up empty workspaces

Even when the archive is empty, choose **Clean up empty workspaces** to handle dedicated workspaces whose chats have already been deleted while leftover files or the workspace registration remain.

- Lists workspaces with zero visible conversations and explains why ineligible entries are blocked (hidden deleted-chat links, orphan subagent logs, overlapping workspaces, etc.), with an inline **Check deleted chat residue** shortcut when residue blocks cleanup.
- Reuses the same safety guards as last-chat cleanup: multi-folder environments, overlapping resources of other workspaces, detached or live sessions pointing into the folder, protected paths, links, cross-device entries and trees exceeding 20,000 entries or 64 levels are refused.
- Review the folder scope first and type the folder name to confirm. By default only the folder contents are emptied; check **Also delete the root folder and remove the workspace from DSH** for full removal. Switching workspaces resets this option. Deletion bypasses the recycle bin.

### Why

DSH keeps archived logs on disk. Only chats still in the archive can be permanently deleted. A residue check only cleans records for missing chats and cannot delete an existing chat.

### How deletion works

1. Check DSH's `workspace/session-activity` providers for Agent turns, background jobs, subagents, and schedules. Active work or an inconclusive check blocks deletion.
2. Prefer `reserveDeletion` on supported JSONL backends for verified backend-only directories. On 0.3 (rc.3–rc.5) or with desktop metadata, acquire `sessionPersistence.open(id, 'write')` and remove verified generations while holding the writer lock. For an idle loaded session, schedule deletion for the next **full DSH restart**.
3. At restart, recheck the archive mark, Session creation time, selected log, and physical fingerprints for all format generations. Changed logs, active work, and Sessions still loaded in the process are skipped and never retried repeatedly.
4. After log absence is verified, clear the projection cache, workspace membership, and archive mark, then notify connected clients.

Requests expire after seven days. Unarchiving also cancels the request. The plugin removes the pending record before the attempt, so a failure requires fresh confirmation. Page refresh and same-process plugin reload do not trigger deletion. If cleanup stops after log removal, use **Clean up missing logs** to finish removing the records.

### Surfaces

- Sidebar **Clean up archived chats**: archived conversations with workspace tags, activity and log details; search by title/workspace/session ID, filter by status, sort by activity/size/workspace, delete in bulk, undo pending restart requests, and open **Check deleted chat residue** or **Clean up empty workspaces**.
- The overview covers all archived chats. **Select all** and **Clean up missing logs** only target eligible results in the current filter, up to 500 per batch. If a filter hides selected chats, reset it to review those chats or clear your selection before deleting.
- Session `...` menu: on DSH `0.4.1-alpha.2` with native deletion, choose **Archive cleanup options…** (**Delete permanently…** on older hosts) for restart deletion or workspace review. DSH's own **Delete** has a separate confirmation flow and also deletes subagent and side conversations.
- Expand a row for the session ID, log directory, log files and sizes, cache state and log format, with copy buttons.

### What is and is not deleted

The plugin deletes local log files, projection-cache records, archive marks and workspace memberships. Native deletion manages its own directory and lock. The fallback removes only empty directories and leaves lock files in place.

**In the DSH session log directory only**, the plugin preserves Finder and Explorer metadata (`.DS_Store`, `.localized`, `Icon\r`, `Thumbs.db`, `desktop.ini`) and `._` sidecars paired with a log, lock file or listed metadata file. These files do not count toward log size or affect restart deletion. Unknown files, subdirectories and links there still block deletion. This protection does not apply to a workspace folder you separately confirm emptying.

Ordinary deletion preserves working files. Separately confirming folder cleanup also removes attachments, backups and exports inside that folder. The plugin does not seek out copies elsewhere.

### When deletion is refused

The plugin reports the reason instead of pretending success:

- Agent turns, background jobs, subagents, or schedules are active → wait for the work to finish and refresh.
- The conversation is idle but still loaded by DSH → choose deletion on the next full restart and undo it before quitting if needed.
- Another DSH process owns the writer lock → close that instance or wait; lock contention is not reported as Agent activity.
- The log file cannot be removed (held by another program, for example) → registry state stays unchanged and the operation can be retried; the exact path is in Details.
- The conversation is no longer in the archive set → refused, so ordinary conversations are never touched.

### Install and update

In DSH, open **Plugins → Add plugin** and enter `dsh-purge-archived`. Or:

```sh
dsh plugin --profile desktop add dsh-purge-archived
```

For a source checkout, point the plugin manager at that directory and keep it in place when linked. Restart DSH and refresh the page after updating.

### Compatibility and privacy

1.5.4 keeps the `engines.dsh` range `^0.3.0-rc.3 || ^0.4.0-alpha.1` and adds compatibility markers for `0.4.1-alpha.1` and `0.4.1-alpha.2`. Isolated Host tests cover Desktop `0.4.0-rc.2` and both npm prereleases. Earlier plugin versions were tested on `0.3.0-rc.5`, `0.4.0-alpha.1` and `0.4.0-rc.1`. Search index sync prefers `ctx.sessionSearch` on `0.4.0-alpha.2+` and falls back to `ctx.sessionQuery` on older releases.

The plugin excludes chats marked as deleting or deleted by the DSH client from the menu and cleanup list. If an open confirmation overlaps a native deletion, review the batch again. When DSH forwards `workspace/session-deleted` to clients, the plugin no longer sends a duplicate removal notice.

The plugin protects the Windows Desktop installation directory identified by DSH and its subdirectories. Even if already registered as a workspace, they cannot be emptied or removed. Chat-only deletion remains available.

The plugin reads the registered path on 0.3 and default environment resources on 0.4. Workspace cleanup also checks other sessions' current local directories and followed environments where DSH provides these states, even after detachment. Deletion stops if detaching a chat would prune other hidden members. Check deleted chat residue first.

Only verifiable JSONL backends that support deletion are eligible (Zstandard or uncompressed); non-deletable backends (such as SQLite session persistence) are refused fail-closed. Restart requests use the `json` key-value backend. Workspace operations add a tree fingerprint and a removal flag, not paths or file contents. Back up DSH data before upgrading to 0.4 because its workspace migration affects rollback.

Scan and delete entry points are restricted to an authenticated DSH owner and checked for same-origin requests. The plugin uploads no conversation content and makes no outbound network calls.

Report issues at [GitHub Issues](https://github.com/trimine/dsh-purge-archived/issues).

## 贡献者 / Contributors

开发者与维护者 / Developer and maintainer: [trimine](https://github.com/trimine).

共创模型 / AI collaborators:

- DeepSeek V4.1 Flash
- Gemini 4 Neon
- Gemini 4 Carbon
- GPT-6 Astra
- GPT-6.2 Astra
- GPT-6.3 Astra

## License

MIT © 2026 trimine
