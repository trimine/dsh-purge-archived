# dsh-purge-archived

[中文](#中文) | [English](#english)

## 中文

**清理已归档对话**用于删除 DeepSeek Harness 本地归档。未加载的对话可立即删除。显示「空闲 · 已加载」时，勾选对话，点击「删除所选」，再确认「下次启动时删除」。重启前可在面板点击「撤销」。

### 可选操作：清空工作区

**默认保留工作区文件。** 如需一并清空，请先备份，再在清理面板只选一个有日志的归档对话，点击「删除所选」。也可从该对话的「…」菜单进入。

1. 勾选「同时清空工作区文件夹」，点击「核对文件范围」。这一步只预览，不删除。
2. 逐项核对完整路径、文件数、子文件夹数和大小。清空范围包括隐藏文件、原有文档、代码和 `.git`，即使它们与对话无关。操作不经过回收站。
3. 输入弹窗指定的文件夹名，再点击「删除对话并清空文件」或「重启时删除对话和文件」。点击「上一步」或按 Esc 可退出确认。预览 5 分钟内有效，只能用一次。

清空后保留工作区根目录及其登记。批量删除和「清理无日志条目」不能清空工作区。插件要求会话日志中的工作目录与 DSH 登记的独占目录一致。共享或嵌套的工作区、盘符根目录、用户主目录、受保护目录、链接、跨设备条目或超过 20,000 个条目或 64 层的目录会被拒绝。可以取消勾选后只删除对话。

重启前撤销或取消归档会同时取消两项操作。执行前重新核对日志及目录清单的指纹，发生变化时跳过。请先关闭正在使用目录的其他程序。清空按已核对的清单逐项执行，无法原子回滚。若日志删除后清空中断，可能有部分文件已删除，请先检查目录，再处理无日志登记。

### 为什么需要它

DSH 归档后会保留本地对话日志。插件只清理**归档集合内**的对话。

### 删除是怎么做的

1. 通过 DSH 的 `workspace/session-activity` 检查 Agent 回合、后台作业、子代理和定时任务。存在活动或无法核实状态时拒绝删除。
2. 对冷会话取得 `sessionPersistence.open(id, 'write')` 写入锁，复核所有代日志后持锁删除。空闲但仍加载的会话无法在同一 Host 进程内安全释放其所有者持有的锁，因此可将请求保存到清理插件的本地存储，待**完全退出并重新打开 DSH**后再尝试。
3. 重启后的请求再次核对归档状态、会话创建时间、所选日志和全部格式代的文件指纹。日志变化、仍有活动或仍被本机加载时会跳过；请求不会自动反复尝试。
4. 日志确认消失后，清理投影缓存、工作区成员与归档标记，并通知已连接的客户端。

重启删除请求 7 天内有效。取消归档也会撤销请求。插件会在执行前移除请求，失败后需重新确认。普通页面刷新和同一进程内的插件重载不会触发删除。若日志已删除但登记清理中断，可再用「清理无日志条目」完成清理。

### 面板与入口

- 侧边栏 **清理已归档对话**：列出已归档对话、活动状态和日志信息，支持勾选、全选、批量删除与撤销待重启删除。
- 会话「…」菜单 **永久删除…**：单条删除。
- 展开条目可查看会话 ID、日志目录、日志文件及大小、缓存状态、日志格式，并复制 ID 或路径。

### 会删除什么，不会删除什么

插件会删除该会话的本地日志、投影缓存记录、归档标记和工作区成员记录。仅在会话目录为空时移除该目录，保留后端锁文件。DSH 自行在下次搜索时更新派生索引。

Finder 和资源管理器生成的 `.DS_Store`、`.localized`、`Icon\r`、`Thumbs.db`、`desktop.ini` 会保留在原处。插件也会保留与同目录日志、锁文件或上述元数据配对的 `._` 文件。这些文件不计入日志大小，不影响重启删除。目录中有其他未知文件、子目录或链接时，插件仍会拒绝删除。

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

本版本针对 DSH `0.3.0-rc.3` 的 Web/Desktop 服务与槽位 API，声明支持 `^0.3.0-rc.3`。使用 DSH JSONL 后端（Zstandard 或未压缩）验证日志是否存在并取得写锁。重启请求保存于 DSH `json` 键值存储，清空工作区只额外保存清单指纹。

扫描与删除入口仅向通过 DSH 认证的 owner 开放，同源校验；插件不上传对话内容，也不访问外部网络。

问题反馈：[GitHub Issues](https://github.com/trimine/dsh-purge-archived/issues)。

## English

**Clean up archived chats** deletes archived DeepSeek Harness conversations. Unloaded chats can be deleted immediately. For an **Idle · loaded** chat, choose **Delete selected** and confirm **Delete on restart**. Undo the request in the panel before quitting if needed.

### Optional workspace cleanup

**Workspace files are kept by default.** Back up the folder first. Select one archived chat with a stored log and choose **Delete selected**, or open **Delete permanently…** in that chat's menu.

1. Check **Also empty the workspace folder** and choose **Review files**. The preview does not delete anything.
2. Check the full path, file count, subfolder count and size. This includes hidden files, existing documents, source code and `.git`, even if unrelated to the chat. Deletion bypasses the recycle bin.
3. Type the folder name shown in the dialog, then choose **Delete chat and files** or **Delete both on restart**. Choose **Back** or press Escape to leave the confirmation. Each preview is valid once for five minutes.

The workspace folder and its registration remain. Batch deletion and missing-log cleanup cannot empty folders. The recorded working directory must match a dedicated, registered workspace. Shared or nested workspaces, volume roots, home and protected folders, links, cross-device entries, and trees exceeding 20,000 entries or 64 levels are refused. Uncheck the option to delete only the chat.

Undoing the request or unarchiving before restart cancels both operations. The Host rechecks the log and folder fingerprints before proceeding and skips changed entries. Close other programs using the directory first. Cleanup processes the reviewed list one item at a time and cannot roll back. If it stops after log removal, some files may already be gone. Check the folder before cleaning up missing-log records.

### Why

DSH keeps archived logs on disk. The plugin only removes conversations in the **archive set**.

### How deletion works

1. Check DSH's `workspace/session-activity` providers for Agent turns, background jobs, subagents, and schedules. Active work or an inconclusive check blocks deletion.
2. For a cold Session, acquire `sessionPersistence.open(id, 'write')`, verify every log generation, and delete while holding the writer lock. When an idle Session remains loaded and its owner still holds the lock, schedule deletion in local storage for the next **full DSH restart**.
3. At restart, recheck the archive mark, Session creation time, selected log, and physical fingerprints for all format generations. Changed logs, active work, and Sessions still loaded in the process are skipped and never retried repeatedly.
4. After log absence is verified, clear the projection cache, workspace membership, and archive mark, then notify connected clients.

Requests expire after seven days. Unarchiving also cancels the request. The plugin removes the pending record before the attempt, so a failure requires fresh confirmation. Page refresh and same-process plugin reload do not trigger deletion. If cleanup stops after log removal, use **Clean up missing logs** to finish removing the records.

### Surfaces

- Sidebar **Clean up archived chats**: archived conversations with activity and log details; select, select all, delete in bulk, and undo pending restart requests.
- Session `...` menu **Delete permanently…**: single deletion.
- Expand a row for the session ID, log directory, log files and sizes, cache state and log format, with copy buttons.

### What is and is not deleted

The plugin deletes local log files, projection-cache records, archive marks and workspace memberships. It removes empty session directories and leaves backend lock files in place. DSH reconciles its derived index on the next search.

The plugin preserves Finder and Explorer metadata (`.DS_Store`, `.localized`, `Icon\r`, `Thumbs.db`, `desktop.ini`) and `._` sidecars paired with a log, lock file or listed metadata file in the same directory. These files do not count toward log size or affect restart deletion. Unknown files, subdirectories and links still block deletion.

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

This release targets the DSH `0.3.0-rc.3` Web/Desktop service and slot APIs and declares `^0.3.0-rc.3`. Log checks and locking use DSH's JSONL backend (Zstandard or uncompressed). Restart requests use the `json` key-value backend. Folder cleanup adds only a tree fingerprint to the request.

Scan and delete entry points are restricted to an authenticated DSH owner and checked for same-origin requests. The plugin uploads no conversation content and makes no outbound network calls.

Report issues at [GitHub Issues](https://github.com/trimine/dsh-purge-archived/issues).

## 贡献者 / Contributors

开发者与维护者 / Developer and maintainer: [trimine](https://github.com/trimine).

共创模型 / AI collaborators:

- DeepSeek V4.1 Flash
- Gemini 4 Carbon
- GPT-6 Astra
- GPT-6.2 Astra
- GPT-6.3 Astra

## License

MIT © 2026 trimine
