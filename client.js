/**
 * Client half of the archived-Session purge bundle.
 *
 * Three surfaces, one operation:
 *   - a row on a Session's "..." menu, only on a row the archive set contains;
 *   - a sidebar panel entry ("清理已归档对话") opening the bulk cleanup page;
 *   - one frame-wide confirmation dialog shared by both.
 *
 * Deletion itself is one same-origin JSON POST to the Host half's routes,
 * because a plain-JS bundle cannot add a generated Remote namespace.
 */
window.__ModuleLoader__.load({
  id: 'dsh-purge-archived',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'dshPurgeArchived'
    const ROUTE_DELETE = '/dsh-purge-archived/delete'
    const ROUTE_SCAN = '/dsh-purge-archived/scan'
    const ROUTE_CANCEL = '/dsh-purge-archived/cancel'
    const ROUTE_PREVIEW = '/dsh-purge-archived/workspace-preview'
    const ROUTE_HISTORY = '/dsh-purge-archived/history'
    const ROUTE_EMPTY_WORKSPACES = '/dsh-purge-archived/empty-workspaces'
    const PANEL_ID = 'purge-archived'

    const DICT = {
      en: {
        menuItem: 'Delete permanently…',
        archiveOptions: 'Archive cleanup options…',
        nativeDeletion: 'DSH is deleting or has already deleted a selected chat. Close this dialog and review the list again.',
        panelLabel: 'Clean up archived chats',
        historyScan: 'Check deleted chat residue', historyTitle: 'Deleted chat residue',
        historyChecking: 'Checking cache, pins and workspace records…', historyRun: 'Clean reviewed records',
        historyIndex: 'Sync search index', historyBusy: 'Cleaning up…',
        historyBody: '{count} missing chats: {cache} cache entries, {pins} pins and {links} workspace links. Skipped during review: {skipped}.',
        historyOrphansBody: '{count} orphan subagent/derived session logs ({size}) whose parent chats were already deleted. Skipped during review: {skipped}.',
        historyHint: 'Only confirmed missing-chat records and orphan subagent/derived logs from deleted chats. Surviving primary chats, workspace files, shared attachments and temporary files are not removed. Review expires in five minutes.',
        historyMore: 'Showing up to 100 entries. Check again after cleanup.',
        historyIds: 'Review session IDs', historyNone: 'No eligible records.',
        historyOrphans: 'Also found {count} orphan subagent/derived session logs ({size}) whose parent chats were already deleted. Their log files will be removed.',
        historyDone: 'Chats cleaned: {cleaned}. Changed or skipped: {skipped}. Incomplete: {failed}.',
        historyExpired: 'Review expired or replaced. Check again.',
        historyError: 'Could not verify cleanup. Check again before retrying.',
        indexReady: 'DSH will also sync the entire local search index against its current chats. Large histories may take time.',
        indexHint: 'After deletion DSH will try to sync its existing search index. Use the residue check for previously deleted chats.',
        indexSynced: 'DSH synced its search index.', indexDisabled: 'Search is off. The index was not opened.',
        indexUnused: 'No initialized search index to sync.', indexUnavailable: 'Index sync unavailable.',
        indexFailed: 'Index sync did not finish. You can retry without deleting any chat.',
        pageTitle: 'Clean up archived conversations',
        pageIntro: 'Workspace files are kept by default.',
        guide: 'Cleanup details',
        workGuide: 'Select the last chat in a workspace on its own to review its files before emptying the folder or removing the workspace.',
        summary: '{archived} archived · {dangling} removable entries without logs · {size} on disk',
        totalArchived: 'Archived chats', totalLogs: 'Log size', totalDangling: 'Removable without logs',
        selectionSize: 'Selected logs: {size}', selectableCount: '{count} selectable',
        hiddenSelection: '{count} selected chats are hidden. Reset the filter to review them before deleting.',
        reviewSelection: 'Review selected chats ({count})', removeRecord: 'Records only',
        deleteNow: 'Delete now', detailsFor: 'Details: {title}',
        refresh: 'Refresh',
        selectAll: 'Select all',
        selectionLimit: ' (up to {count})',
        clearSelection: 'Clear',
        deleteSelected: 'Delete selected ({count})',
        deleteDangling: 'Clean up missing logs ({count})',
        empty: 'No archived conversations',
        emptyHint: 'Chats you archive will appear here. You can still check for residue or empty workspaces above.',
        loading: 'Reading archived conversations…',
        columnSession: 'Conversation',
        columnSize: 'On disk',
        columnUpdated: 'Last activity',
        badgeDangling: 'No log',
        badgeDanglingHint: 'No log was found. Only the archive, workspace and projection-cache records will be removed.',
        untitled: 'Untitled',
        title: 'Delete this conversation permanently?',
        titleMany: 'Delete {count} conversations permanently?',
        body: 'The complete stored log of "{title}" will be removed from disk.',
        bodyMany: 'The complete stored logs of {count} conversations will be removed from disk.',
        bodyDangling: 'No log was found for "{title}". Remove its archive, workspace and projection-cache records?',
        bodyManyDangling: 'No logs were found for these {count} conversations. Remove their archive, workspace and projection-cache records?',
        recordTitle: 'Remove missing-log records?', recordConfirm: 'Remove records',
        recordHint: 'Workspace files are kept. Removing these records cannot be undone.',
        cleanedCount: 'Archived entries cleaned: {count}.',
        hint: 'Once deleted, a conversation cannot be recovered or exported.',
        cancel: 'Cancel',
        close: 'Close',
        confirm: 'Delete permanently',
        confirmMany: 'Delete {count}',
        working: 'Deleting…',
        errUnsafeDelete: 'Deletion is unavailable with this DSH build or session storage backend, so nothing was deleted.',
        errNotArchived: 'This conversation is no longer archived, so nothing was deleted.',
        errInvalidId: 'A conversation id was rejected, so nothing was deleted.',
        errLive: 'DSH still holds this conversation open. Refresh the cleanup page to review deletion on restart.',
        errActive: 'Work is still active. Wait for it to finish, then refresh.',
        errSchedule: 'Pause or cancel the scheduled task, then refresh.',
        errActivity: 'Could not verify whether the conversation is active. Refresh before retrying.',
        errInUse: 'Another writer holds the log. Close the other DSH instance or wait for the writer to finish, then retry.',
        errLock: 'Could not open the log for writing. {detail}',
        errChanged: 'The conversation changed. Refresh and review it before retrying.',
        errStillPresent: 'Log removal could not be verified. The archive entry was kept. Refresh to check the result.',
        errDefer: 'Restart deletion is unavailable. Fully quit DSH, then open the cleanup page before opening the conversation.',
        errCancel: 'Cancellation could not be confirmed. Refresh and check the entry before quitting DSH.',
        errProblem: 'Cannot verify this entry. {detail}',
        problem: 'Check failed',
        resident: 'Idle · loaded',
        unmaterialized: 'Idle · not yet saved',
        unsavedBody: '“{title}” has no log on disk yet. Confirming saves the log and schedules deletion on the next full DSH restart. Workspace files are kept.',
        unsavedBatch: 'Delete now: {now}. Delete on restart: {later}, including {unsaved} unsaved chats whose logs will be saved on confirmation. Missing logs: remove {missing} records only. Workspace files are kept.',
        pending: 'Delete on restart',
        undo: 'Undo',
        undoing: 'Undoing…',
        undoLabel: 'Cancel deletion of {title}',
        restartHint: 'DSH keeps idle conversations open. You can mark them for deletion on the next full restart and undo the request here before quitting.',
        restartPlan: 'Delete now: {now}. Delete on next DSH startup: {later}. You can undo pending deletions on the cleanup page before quitting. Changed logs are skipped. Requests expire in 7 days.',
        restartPlanOnly: 'Delete on next DSH startup: {later}. You can undo pending deletions on the cleanup page before quitting. Changed logs are skipped. Requests expire in 7 days.',
        restartConfirm: 'Delete on restart',
        mixedConfirm: 'Confirm deletion',
        mixedBody: 'Delete {now} logs now and {later} on restart. Remove records only for {missing} chats without logs.',
        clearWork: 'Also empty the workspace folder',
        removeWork: 'Also delete the root folder and remove the workspace from DSH',
        removeTitle: 'Delete this workspace and all its files?',
        removeNow: 'Permanently delete the last chat, the folder below and everything in it, and remove the workspace from DSH. This bypasses the recycle bin.',
        removeLater: 'On the next full restart, permanently delete the last chat, this folder and all its contents, and remove the workspace from DSH. This bypasses the recycle bin. Undo before quitting.',
        removeConfirm: 'Delete workspace and chat', removeDefer: 'Delete workspace and chat on restart',
        removeDone: 'The chat, workspace folder and workspace registration were deleted.',
        removePending: 'Chat and entire workspace pending deletion',
        workMembers: 'Other chats remain in this workspace. Delete them first, then refresh and select the last chat alone.',
        workMulti: 'This workspace has multiple folders. Only the chat can be deleted.',
        workRegistry: 'The chat log and folder were deleted. Check the workspace list in DSH and remove any remaining registration before cleaning up the missing-log entry.',
        workHint: 'Includes hidden files and files that predate this chat. Review the folder before confirming.',
        workReview: 'Review files', workChecking: 'Checking folder…', workBack: 'Back',
        workTitle: 'Empty the entire workspace folder?',
        workScope: '{files} files and {dirs} subfolders · {size}',
        workNow: 'The chat and all contents of this folder will be permanently deleted. The folder itself will remain.',
        workLater: 'On the next full restart, delete the chat and everything in this folder. Changes cancel the request. You can undo it before quitting.',
        workGit: 'This includes .git and may erase local history and unpushed commits.',
        workType: 'Type “{name}” to confirm', workConfirm: 'Delete chat and files', workDefer: 'Delete both on restart',
        workDone: 'Chat deleted and workspace folder emptied.', workPending: 'Chat and files pending deletion',
        workShared: 'Another chat or workspace uses this folder. Only the chat can be removed.',
        workSharedWorkspaces: 'Overlaps with other registered workspaces ({names}). Only the chat can be removed.',
        workSharedOrphans: '{count} orphan subagent/derived session logs from deleted chats still point to this folder. Run “Check deleted chat residue” to clean them up first.',
        workSharedOwnSubagents: 'This chat itself has {count} subagent/derived session logs pointing to this folder. Delete this chat first, run “Check deleted chat residue” to clean up those orphaned logs, then use “Clean up empty workspaces”.',
        workSharedSubagents: '{orphans} orphan subagent logs from deleted chats and {own} subagent logs from this chat still point to this folder. Run “Check deleted chat residue” and delete the chat first, then use “Clean up empty workspaces”.',
        workSharedSessions: '{count} other session logs or open sessions still point to this folder. Only the chat can be removed.',
        workSharedMixed: '{other} other sessions and {orphans} orphan subagent logs still point to this folder. Clean up residue and remove remaining sessions first.',
        workProtected: 'This folder is protected. Only the chat can be removed.',
        workUnsafe: 'The folder contains a link, a mount or an unsupported entry. Its contents were kept.',
        workUnverified: 'Could not verify a dedicated workspace for this chat. Its files will be kept.',
        workChanged: 'The preview expired or the folder changed. Review the folder again.',
        workLarge: 'Folder exceeds the preview limit of 20,000 entries or 64 levels. Its contents were kept.',
        workPartial: 'The chat log was deleted. Folder cleanup stopped and some files may remain. Check the folder before cleaning up the missing-log entry.',
        workResidue: 'Hidden deleted-chat links remain in this workspace. Run “Check deleted chat residue” first.',
        emptyWsScan: 'Clean up empty workspaces',
        emptyWsTitle: 'Clean up empty workspaces',
        emptyWsChecking: 'Checking workspaces with no conversations…',
        emptyWsNone: 'No empty workspaces found.',
        emptyWsIntro: 'Select a workspace with no conversations to review and empty its folder, or remove the workspace completely. Files are permanently deleted and bypass the recycle bin.',
        emptyWsNoEligible: 'Empty workspaces were found, but none are currently eligible for cleanup.',
        emptyWsError: 'Could not inspect empty workspaces. Try again.',
        emptyWsClearTitle: 'Empty this workspace folder?',
        emptyWsRemoveTitle: 'Delete this empty workspace and all its files?',
        emptyWsClearBody: 'All files and subfolders in this folder will be permanently deleted. The empty root folder and DSH workspace registration will remain. This bypasses the recycle bin.',
        emptyWsRemoveBody: 'The folder below, all of its contents, and its DSH workspace registration will be permanently deleted. This bypasses the recycle bin.',
        emptyWsClearConfirm: 'Empty folder',
        emptyWsRemoveConfirm: 'Delete workspace',
        emptyWsClearDone: 'The workspace folder was emptied.',
        emptyWsRemoveDone: 'The workspace folder and its DSH registration were deleted.',
        emptyWsPartial: 'Folder cleanup stopped and some files may remain. Check the folder before retrying.',
        emptyWsRegistry: 'The workspace folder was deleted, but DSH registration removal could not be confirmed. Check the workspace list in DSH.',
        emptyWsWorking: 'Cleaning up workspace…',
        emptyWsMulti: 'This workspace has multiple folders and cannot be cleaned up automatically.',
        emptyWsShared: 'Another chat or workspace still uses this folder.',
        emptyWsSharedWorkspaces: 'Overlaps with other registered workspaces ({names}), so this folder cannot be cleaned up.',
        emptyWsSharedOrphans: '{count} orphan subagent/derived session logs from deleted chats still point to this folder. Run “Check deleted chat residue” first.',
        emptyWsSharedSessions: '{count} other session logs or open sessions still point to this folder.',
        emptyWsSharedMixed: '{other} other sessions and {orphans} orphan subagent logs still point to this folder.',
        emptyWsProtected: 'This folder is protected and cannot be cleaned up.',
        emptyWsUnverified: 'Could not verify this workspace folder for cleanup.',
        emptyWsRetryReview: 'Close this dialog and check empty workspaces again before retrying.',
        retryReview: 'Close this dialog and review the refreshed list before trying again.',
        resultCounts: 'Deleted: {now}. Pending restart: {later}. Unconfirmed or failed: {failed}.',
        resultUndo: 'Only pending requests can be undone. Open Clean up archived chats before quitting DSH to cancel them.',
        resultRefresh: 'Some displays may be out of date. Refresh the page.',
        restartFailed: 'Restart deletion did not finish. {detail}',
        pendingHint: 'Fully quit and reopen DSH within 7 days. Pending items can be cancelled here or by restoring the conversation.',
        pendingNotice: 'Pending deletion. You can undo it on the cleanup page before restarting DSH.',
        cacheYes: 'Present',
        unknown: 'Unknown',
        turn: 'Running', job: 'Background job', subagent: 'Active subagent', schedule: 'Active schedule',
        errIncomplete: 'The log was removed, but some cleanup steps failed: {detail}',
        errNetwork: 'The Host did not answer. The result is unknown; refresh before retrying.',
        batchLimit: 'Up to 500 inactive entries per batch. Repeat cleanup for remaining entries.',
        errGeneric: 'The deletion failed: {detail}',
        errMore: '{detail} (+{count} more)',
        errScan: 'Reading archived conversations failed: {detail}',
        copy: 'Copy',
        copied: 'Copied',
        copyFailed: 'Select and copy manually',
        dSessionId: 'Session ID',
        dArchive: 'Archive',
        dWorkspaces: 'Workspaces',
        dState: 'State',
        dLogDir: 'Log folder',
        dLogFiles: 'Log files',
        dCache: 'Projection cache',
        dCwd: 'Working directory',
        dCreated: 'Created',
        dFormat: 'Log format',
        dSize: 'On disk',
        none: 'None',
        live: 'Live',
        inactive: 'Not running',
        archivedYes: 'Archived',
        archivedNo: 'Workspace residue only',
        searchPlaceholder: 'Filter by title, workspace, or session ID…',
        searchLabel: 'Filter archived conversations',
        filterLabel: 'Filter by status',
        filterAll: 'All statuses',
        filterReady: 'Delete now',
        filterResident: 'Idle in memory',
        filterPending: 'Pending restart',
        filterDangling: 'No log',
        filterBlocked: 'Active or failed',
        sortLabel: 'Sort archived conversations',
        sortUpdated: 'Sort: Last activity',
        sortSize: 'Sort: Largest first',
        sortWorkspace: 'Sort: Workspace',
        filterCount: 'Showing {shown} of {total}',
        filterEmpty: 'No conversations match the current filter.',
        filterReset: 'Reset filter',
      },
      zh: {
        menuItem: '永久删除…',
        archiveOptions: '归档清理选项…',
        nativeDeletion: '所选对话中有 DSH 正在删除或已删除的条目。请关闭此窗口，重新核对列表。',
        panelLabel: '清理已归档对话',
        historyScan: '检查已删除对话残留', historyTitle: '已删除对话残留',
        historyChecking: '正在核对缓存、置顶和工作区记录…', historyRun: '清理已核对的残留',
        historyIndex: '同步搜索索引', historyBusy: '正在清理…',
        historyBody: '确认缺失的对话 {count} 条：投影缓存 {cache} 条、置顶记录 {pins} 条、工作区关联 {links} 条。检查时跳过 {skipped} 条。',
        historyOrphansBody: '发现 {count} 条父对话已删除的孤立子代理/派生会话日志（共 {size}），确认后将删除这些日志文件及关联缓存。检查时跳过 {skipped} 条。',
        historyHint: '仅处理已删除对话的残留记录及父对话已删除的孤立子代理日志，不删除现存主对话、工作区文件、共享附件或临时文件。预览 5 分钟内有效。',
        historyMore: '每次最多核对 100 条，清理后可再次检查。',
        historyIds: '核对会话 ID', historyNone: '未发现可清理的记录。',
        historyOrphans: '另发现 {count} 条父对话已删除的孤立子代理/派生会话日志（共 {size}），确认后将一并删除这些日志文件。',
        historyDone: '按对话统计：已清理 {cleaned} 条，状态变化或跳过 {skipped} 条，未完成 {failed} 条。',
        historyExpired: '预览已过期或被替换，请重新检查。',
        historyError: '无法核实清理结果，请重新检查后再操作。',
        indexReady: '确认后还会请 DSH 根据现存对话同步整个本地搜索索引。历史记录较多时可能需要一些时间。',
        indexHint: '删除后会尝试同步已有的搜索索引。以前删除的对话可单独检查残留。',
        indexSynced: 'DSH 已同步搜索索引。', indexDisabled: '搜索已关闭，未打开索引。',
        indexUnused: '没有已初始化的搜索索引可同步。', indexUnavailable: '当前无法同步搜索索引。',
        indexFailed: '搜索索引未能同步。可再次检查，无需重复删除对话。',
        pageTitle: '清理已归档对话',
        pageIntro: '默认只删除对话，保留工作区文件。',
        guide: '清理说明',
        workGuide: '单独选择工作区的最后一条对话后，可核对文件范围，再确认清空文件夹或删除整个工作区。',
        summary: '已归档 {archived} 个 · 无日志的无效条目 {dangling} 个 · 日志占用 {size}',
        totalArchived: '已归档对话', totalLogs: '日志占用', totalDangling: '可清理的无日志项',
        selectionSize: '已选日志共 {size}', selectableCount: '可选 {count} 条',
        hiddenSelection: '有 {count} 条已选对话被筛选隐藏。请重置筛选，核对后再删除。',
        reviewSelection: '核对所选对话（{count}）', removeRecord: '仅清理登记',
        deleteNow: '立即删除', detailsFor: '对话详情：{title}',
        refresh: '刷新',
        selectAll: '全选',
        selectionLimit: '（最多 {count} 条）',
        clearSelection: '取消选择',
        deleteSelected: '删除所选（{count}）',
        deleteDangling: '清理无日志条目（{count}）',
        empty: '暂无已归档对话',
        emptyHint: '归档后的对话会显示在这里。你仍可通过上方入口检查残留或清理空工作区。',
        loading: '正在读取已归档对话…',
        columnSession: '对话',
        columnSize: '占用',
        columnUpdated: '最近活动',
        badgeDangling: '日志已丢失',
        badgeDanglingHint: '未找到日志，只清理归档标记、工作区成员记录与投影缓存。',
        untitled: '未命名',
        title: '永久删除这个对话？',
        titleMany: '永久删除 {count} 个对话？',
        body: '“{title}”的完整日志将从磁盘删除。',
        bodyMany: '这 {count} 个对话的完整日志将从磁盘删除。',
        bodyDangling: '未找到“{title}”的日志，是否清理归档标记、工作区成员记录与投影缓存？',
        bodyManyDangling: '未找到这 {count} 个对话的日志，是否清理归档标记、工作区成员记录与投影缓存？',
        recordTitle: '清理无日志条目的登记记录？', recordConfirm: '清理登记记录',
        recordHint: '工作区文件会保留。清理登记记录后无法撤销。',
        cleanedCount: '已清理 {count} 条归档记录。',
        hint: '对话一旦删除，就无法恢复或导出。',
        cancel: '取消',
        close: '关闭',
        confirm: '永久删除',
        confirmMany: '删除 {count} 个',
        working: '正在删除…',
        errUnsafeDelete: '当前 DSH 版本或会话存储后端不支持删除，未删除任何数据。',
        errNotArchived: '该对话已不在归档中，未删除任何内容。',
        errInvalidId: '对话 id 未通过校验，未删除任何内容。',
        errLive: 'DSH 仍加载着该对话，请刷新清理面板后选择重启时删除。',
        errActive: '该对话仍有活动任务，请等待任务结束后刷新。',
        errSchedule: '请先暂停或取消关联的定时任务，再刷新列表。',
        errActivity: '无法确认对话是否仍有活动，请刷新后重试。',
        errInUse: '其他写入者占用了日志，请关闭其他 DSH 实例或等待写入结束后重试。',
        errLock: '无法取得日志写入锁。{detail}',
        errChanged: '对话状态已变化，请刷新后重新确认。',
        errStillPresent: '无法确认日志已删除，已保留归档记录。请刷新查看结果。',
        errDefer: '当前无法保存重启删除请求。请完全退出并重新启动 DSH，直接进入清理面板，先不要打开该对话。',
        errCancel: '未能确认撤销成功，请在退出 DSH 前刷新查看该条目的状态。',
        errProblem: '无法核实该条目。{detail}',
        problem: '检查失败',
        resident: '空闲 · 已加载',
        unmaterialized: '空闲 · 未写入磁盘',
        unsavedBody: '“{title}”的日志尚未写入磁盘。确认后将先保存日志，再安排下次完整重启 DSH 时删除。工作区文件会保留。',
        unsavedBatch: '立即删除 {now} 个，重启时删除 {later} 个，其中 {unsaved} 个尚未写入磁盘，确认后会先保存日志。另有 {missing} 个无日志条目仅清理登记。工作区文件会保留。',
        pending: '待重启删除',
        undo: '撤销',
        undoing: '正在撤销…',
        undoLabel: '撤销删除“{title}”',
        restartHint: 'DSH 仍加载着部分空闲对话。可选择在下次完整重启时删除，退出前可在这里撤销。',
        restartPlan: '立即删除 {now} 个，下次启动 DSH 时删除 {later} 个。退出前可在清理面板撤销待删除项。日志有变化会跳过，请求 7 天后过期。',
        restartPlanOnly: '将在下次启动 DSH 时删除 {later} 个。退出前可在清理面板撤销，日志有变化会跳过，请求 7 天后过期。',
        restartConfirm: '下次启动时删除',
        mixedConfirm: '确认删除',
        mixedBody: '立即删除 {now} 份日志，重启时删除 {later} 份日志。另有 {missing} 个无日志条目，仅清理登记记录。',
        clearWork: '同时清空工作区文件夹',
        removeWork: '连同根目录一起删除，并从 DSH 移除该工作区',
        removeTitle: '删除整个工作区和全部文件？',
        removeNow: '将永久删除最后一条对话、以下根目录及其全部内容，并从 DSH 移除该工作区。文件不经过回收站。',
        removeLater: '下次完整重启时，将永久删除最后一条对话、以下根目录及其全部内容，并从 DSH 移除该工作区。文件不经过回收站，退出前可撤销。',
        removeConfirm: '删除工作区和对话', removeDefer: '重启时删除工作区和对话',
        removeDone: '已删除对话、工作区目录及其全部文件，并移除工作区登记。',
        removePending: '对话和整个工作区待重启删除',
        workMembers: '该工作区还有其他对话。请先永久删除其余对话，刷新后单独选择最后一条。',
        workMulti: '该工作区关联多个目录。为避免误删，只能删除对话。',
        workRegistry: '对话日志和目录已删除，但未能确认工作区登记已移除。请先检查 DSH 工作区列表，移除残留登记后再清理无日志条目。',
        workHint: '包括隐藏文件和对话开始前已有的文件。下一步可核对范围。',
        workReview: '核对文件范围', workChecking: '正在核对目录…', workBack: '上一步',
        workTitle: '确认清空整个工作区文件夹？',
        workScope: '{files} 个文件，{dirs} 个子文件夹 · {size}',
        workNow: '将永久删除该对话和以下文件夹内的全部内容，仅保留文件夹本身。',
        workLater: '下次完整重启时，将删除对话和以下文件夹内的全部内容。文件有变化会跳过，退出前可以撤销。',
        workGit: '包含 .git，可能丢失本地版本历史和未推送的提交。',
        workType: '输入文件夹名“{name}”以确认', workConfirm: '删除对话并清空文件', workDefer: '重启时删除对话和文件',
        workDone: '已删除对话并清空工作区文件夹。', workPending: '对话和文件待重启删除',
        workShared: '其他对话或工作区也在使用该目录。只能删除对话。',
        workSharedWorkspaces: '与其他已登记工作区（{names}）目录重叠，只能删除对话。',
        workSharedOrphans: '仍有 {count} 条已删对话留下的孤立子代理/派生会话日志指向该目录。请先运行「检查已删除对话残留」清理它们，再回来清空或移除工作区。',
        workSharedOwnSubagents: '该对话自身留有 {count} 条子代理/派生会话日志指向该目录。请先仅删除该对话，再运行「检查已删除对话残留」清理孤立子代理日志，最后通过「清理空工作区」清空或移除工作区。',
        workSharedSubagents: '仍有 {orphans} 条已删对话的孤立子代理日志及 {own} 条本对话自身的子代理日志指向该目录。请先清理残留并删除该对话，再通过「清理空工作区」清理目录。',
        workSharedSessions: '仍有 {count} 条其他会话日志或打开中的会话指向该目录，只能删除对话。',
        workSharedMixed: '仍有 {other} 条其他会话及 {orphans} 条孤立子代理日志指向该目录，请先清理残留并移除其余会话。',
        workProtected: '该目录受保护。只能删除对话。',
        workUnsafe: '目录中含有链接、挂载点或不支持的条目。已保留文件。',
        workUnverified: '无法确认此对话独占一个工作区，将保留工作区文件。',
        workChanged: '预览已过期或文件夹有变化，请重新核对。',
        workLarge: '目录超过 2 万个条目或 64 层的预览上限，已保留文件。',
        workPartial: '对话日志已删除，清空文件夹时中断，部分文件可能仍在。请先检查目录，再清理无日志条目。',
        workResidue: '该工作区仍有已删除对话的隐藏关联，请先运行「检查已删除对话残留」。',
        emptyWsScan: '清理空工作区',
        emptyWsTitle: '清理空工作区',
        emptyWsChecking: '正在检查无对话的工作区…',
        emptyWsNone: '未发现无对话的空工作区。',
        emptyWsIntro: '选择一个已无对话的工作区，核对文件范围后可清空其文件夹，或连同根目录和 DSH 登记一起移除。文件将永久删除且不经过回收站。',
        emptyWsNoEligible: '发现了无对话的工作区，但当前均不符合安全清理条件。',
        emptyWsError: '无法检查空工作区，请稍后重试。',
        emptyWsClearTitle: '确认清空该工作区文件夹？',
        emptyWsRemoveTitle: '删除整个空工作区和全部文件？',
        emptyWsClearBody: '将永久删除以下文件夹内的全部内容，仅保留空的根目录和 DSH 工作区登记。文件不经过回收站。',
        emptyWsRemoveBody: '将永久删除以下根目录及其全部内容，并从 DSH 移除该工作区登记。文件不经过回收站。',
        emptyWsClearConfirm: '清空文件夹',
        emptyWsRemoveConfirm: '删除工作区',
        emptyWsClearDone: '已清空工作区文件夹。',
        emptyWsRemoveDone: '已删除工作区目录及其全部文件，并移除工作区登记。',
        emptyWsPartial: '清空文件夹时中断，部分文件可能仍在。请先检查目录再重试。',
        emptyWsRegistry: '工作区目录已删除，但未能确认工作区登记已移除。请检查 DSH 工作区列表。',
        emptyWsWorking: '正在清理工作区…',
        emptyWsMulti: '该工作区关联多个目录，为避免误删无法清理。',
        emptyWsShared: '其他对话或工作区仍在使用该目录，无法清理。',
        emptyWsSharedWorkspaces: '与其他已登记工作区（{names}）目录重叠，无法清理。',
        emptyWsSharedOrphans: '仍有 {count} 条已删对话留下的孤立子代理/派生会话日志指向该目录。请先运行「检查已删除对话残留」清理它们。',
        emptyWsSharedSessions: '仍有 {count} 条其他会话日志或打开中的会话指向该目录，无法清理。',
        emptyWsSharedMixed: '仍有 {other} 条其他会话及 {orphans} 条孤立子代理日志指向该目录，无法清理。',
        emptyWsProtected: '该目录受保护，无法清理。',
        emptyWsUnverified: '无法核实该工作区目录，暂不可清理。',
        emptyWsRetryReview: '请关闭弹窗并重新点击「清理空工作区」核对后再试。',
        retryReview: '请关闭弹窗，核对刷新后的列表再操作。',
        resultCounts: '已删除 {now} 个，待重启删除 {later} 个，失败或未确认 {failed} 个。',
        resultUndo: '只有待重启删除的请求可以撤销。请在退出 DSH 前到「清理已归档对话」中操作。',
        resultRefresh: '部分界面可能还未更新，请刷新页面。',
        restartFailed: '上次启动时未完成删除。{detail}',
        pendingHint: '请在 7 天内完全退出并重新打开 DSH。重启前可点击「撤销」或取消归档来保留对话。',
        pendingNotice: '已设为待重启删除。重启 DSH 前可在清理面板撤销。',
        cacheYes: '有缓存',
        unknown: '未知',
        turn: '运行中', job: '有后台任务', subagent: '子代理运行中', schedule: '有定时任务',
        errIncomplete: '日志已删除，但部分清理步骤失败：{detail}',
        errNetwork: 'Host 未响应，结果未知。请刷新确认后再重试。',
        batchLimit: '每批最多处理 500 个未运行条目，剩余条目需再次清理。',
        errGeneric: '操作失败：{detail}',
        errMore: '{detail}（另有 {count} 个失败）',
        errScan: '读取已归档对话失败：{detail}',
        copy: '复制',
        copied: '已复制',
        copyFailed: '请手动复制',
        dSessionId: '会话 ID',
        dArchive: '归档',
        dWorkspaces: '工作区',
        dState: '状态',
        dLogDir: '日志目录',
        dLogFiles: '日志文件',
        dCache: '投影缓存',
        dCwd: '工作目录',
        dCreated: '创建时间',
        dFormat: '日志格式',
        dSize: '占用',
        none: '无',
        live: '运行中',
        inactive: '未运行',
        archivedYes: '已归档',
        archivedNo: '仅工作区残留',
        searchPlaceholder: '搜索标题、工作区或会话 ID…',
        searchLabel: '筛选已归档对话',
        filterLabel: '按状态筛选',
        filterAll: '全部状态',
        filterReady: '可立即删除',
        filterResident: '内存中的空闲对话',
        filterPending: '待重启删除',
        filterDangling: '日志已丢失',
        filterBlocked: '活动或异常',
        sortLabel: '排序方式',
        sortUpdated: '排序：最近活动',
        sortSize: '排序：占用从大到小',
        sortWorkspace: '排序：按工作区',
        filterCount: '显示 {shown} / {total} 条',
        filterEmpty: '没有符合当前筛选条件的对话。',
        filterReset: '重置筛选',
      },
    }

    // Small line icons inherit the surrounding text and the current DSH theme.
    const paths = {
      archive: 'M3 4h18v5H3zM5 9v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9M10 13h4',
      disk: 'M3 13l3-9h12l3 9M3 13h18v6a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1zM7 16.5h.1M11 16.5h.1',
      file: 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8zM14 3v5h5M9 14h6',
      folder: 'M3 6a1.5 1.5 0 0 1 1.5-1.5H10l2.5 3H20A1 1 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z',
      history: 'M3 5v5h5M3.5 10a8.5 8.5 0 1 1 2 8M12 7.5V12l3.5 2',
      refresh: 'M20 4v5h-5M4 20v-5h5M4 10a8.2 8.2 0 0 1 15.8-1M20 14a8.2 8.2 0 0 1-15.8 1',
      search: 'M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0ZM15.2 15.2 21 21',
      next: 'M9 6l6 6-6 6',
      trash: 'M3.5 6.5h17M9 6.5v-3h6v3M6 6.5l1 14h10l1-14M10 10.5v6M14 10.5v6',
      alert: 'M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v4m0 4h.01',
      info: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9h.01',
      check: 'M4 12.5 9.5 18 20 6.5',
    }
    function icon(name, size = 16) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
        strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
      }, h('path', { d: paths[name] }))
    }

    const MENU_CSS = `
.dsh-pa-menu-sep {
  height: 0.5px; margin: 3px 8px; background: var(--dsw-alias-border-l2);
}
.dsh-pa-menu-item {
  display: flex; align-items: center; gap: 6px; box-sizing: border-box; width: 100%;
  min-height: 34px; margin: 0; padding: 6px 8px; border: 0;
  border-radius: 8px;
  background: transparent; color: var(--dsw-alias-state-error-primary);
  font: inherit; font-size: 13px; line-height: 20px; text-align: left; cursor: pointer;
}
.dsh-pa-menu-item svg { flex: none; width: 14px; height: 14px; }
@media (hover: hover) {
  .dsh-pa-menu-item:hover {
    background: color-mix(in srgb, currentColor 10%, transparent);
  }
}
.dsh-pa-menu-item:focus-visible {
  background: color-mix(in srgb, currentColor 10%, transparent);
  outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px;
}
`

    const SHARED_CSS = `
:is(.dsh-pa-page, .dsh-pa-dialog) {
  --pa-text: var(--dsw-alias-label-primary);
  --pa-muted: var(--dsw-alias-label-secondary);
  --pa-line: var(--dsw-alias-border-l1);
  --pa-border: var(--dsw-alias-border-l2);
  --pa-surface: var(--dsw-alias-bg-layer-1);
  --pa-accent: var(--dsw-alias-brand-primary);
  --pa-danger: var(--dsw-alias-state-error-primary);
  --pa-warning: var(--dsw-alias-state-warn-primary);
  --pa-success: var(--dsw-alias-state-success-primary);
  --pa-hover: color-mix(in srgb, var(--pa-text) 5%, transparent);
  --pa-tint: color-mix(in srgb, var(--pa-accent) 8%, transparent);
  color: var(--pa-text); font-size: 13px; line-height: 20px;
}
:is(.dsh-pa-page, .dsh-pa-dialog) :is(input, button, select, summary):focus-visible {
  outline: 2px solid var(--pa-accent); outline-offset: 2px;
}
:is(.dsh-pa-page, .dsh-pa-dialog) :is(button, input, select, summary) { box-sizing: border-box; }
:is(.dsh-pa-page, .dsh-pa-dialog) :is(button, summary) { cursor: pointer; }
:is(.dsh-pa-page, .dsh-pa-dialog) :is(button, input, select):disabled { opacity: .5; cursor: not-allowed; }
:is(.dsh-pa-page, .dsh-pa-dialog) svg { display: block; flex: none; }
:is(.dsh-pa-page, .dsh-pa-dialog) progress { display: block; width: 100%; height: 5px; accent-color: var(--pa-accent); }
.dsh-pa-check { width: 16px; height: 16px; margin: 0; accent-color: var(--pa-accent); cursor: pointer; }
.dsh-pa-code {
  display: block; min-width: 0; overflow-wrap: anywhere; user-select: text;
  font: 12px/19px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--pa-muted);
}
.dsh-pa-notice, .dsh-pa-error {
  margin: 10px 0; padding: 9px 12px; border-radius: 8px; font-size: 13px; line-height: 20px;
  overflow-wrap: anywhere; background: var(--pa-tint); color: var(--pa-text);
}
.dsh-pa-error {
  background: color-mix(in srgb, var(--pa-danger) 9%, transparent);
  color: color-mix(in srgb, var(--pa-danger) 74%, var(--pa-text));
}
.dsh-pa-btn, .dsh-pa-actions button, .dsh-pa-inline-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 34px; max-width: 100%; padding: 6px 12px; border-radius: 8px;
  font: inherit; font-weight: 500; line-height: 20px; overflow-wrap: anywhere;
  border: 1px solid var(--pa-border); background: transparent; color: var(--pa-text);
}
:is(.dsh-pa-btn, .dsh-pa-actions button, .dsh-pa-inline-btn):hover:not(:disabled) { background: var(--pa-hover); }
:is(.dsh-pa-btn, .dsh-pa-actions button).dsh-pa-danger:not(:disabled) {
  color: color-mix(in srgb, var(--pa-danger) 80%, var(--pa-text));
  border-color: color-mix(in srgb, var(--pa-danger) 24%, transparent);
  background: color-mix(in srgb, var(--pa-danger) 10%, transparent);
}
:is(.dsh-pa-btn, .dsh-pa-actions button).dsh-pa-danger:hover:not(:disabled) { background: color-mix(in srgb, var(--pa-danger) 16%, transparent); }
@media (prefers-reduced-motion: no-preference) {
  :is(.dsh-pa-page, .dsh-pa-dialog) :is(button, .dsh-pa-row, .dsh-pa-work) { transition: background-color .14s, color .14s, border-color .14s; }
  .dsh-pa-chevron svg, .dsh-pa-guide svg { transition: transform .14s; }
}
`

    const DIALOG_CSS = `${SHARED_CSS}
.dsh-pa-receipt {
  position: fixed; bottom: max(22px, env(safe-area-inset-bottom)); left: 50%; transform: translateX(-50%);
  z-index: 1000; pointer-events: none; display: flex; align-items: center; gap: 8px; padding: 10px 16px;
  width: max-content; max-width: 85vw; box-sizing: border-box; border-radius: 12px; font-size: 13px;
  color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-overlay);
  border: 1px solid var(--dsw-alias-border-l1); box-shadow: 0 4px 18px var(--dsw-alias-border-l2);
}
.dsh-pa-receipt svg { flex: none; color: var(--dsw-alias-state-success-primary); }
.dsh-pa-backdrop {
  position: fixed; inset: 0; z-index: 1000; box-sizing: border-box;
  display: flex; align-items: center; justify-content: center; pointer-events: auto;
  padding: max(24px, var(--dsh-frame-overlay-top, 24px)) 24px;
}
.dsh-pa-backdrop::before {
  content: ''; position: absolute; inset: var(--dsh-frame-chrome-top, 0px) 0 0;
  background: color-mix(in srgb, var(--dsw-alias-label-primary) 15%, transparent);
  backdrop-filter: blur(3px); pointer-events: none;
}
.dsh-pa-dialog {
  position: relative; display: flex; flex-direction: column; min-width: 0;
  box-sizing: border-box; width: min(500px, 100%); max-height: 100%; overflow: auto;
  overscroll-behavior: contain; overflow-wrap: anywhere; border-radius: 16px;
  background: var(--dsw-alias-bg-overlay); border: 1px solid var(--pa-line);
  box-shadow: 0 8px 28px var(--pa-border);
  font-size: 14px; line-height: 22px; outline: none;
}
.dsh-pa-content { padding: 22px 24px 18px; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.dsh-pa-title { display: flex; align-items: center; gap: 10px; margin: 0 0 14px; font-size: 17px; font-weight: 600; line-height: 24px; }
.dsh-pa-title svg { color: var(--pa-accent); }
.dsh-pa-title[data-tone='danger'] svg { color: var(--pa-danger); }
.dsh-pa-title[data-tone='success'] svg { color: var(--pa-success); }
.dsh-pa-body { margin: 0; user-select: text; }
.dsh-pa-identity { margin: 8px 0; color: var(--pa-muted); user-select: text; font-size: 13px; }
.dsh-pa-hint { display: block; margin: 6px 0 0; color: var(--pa-muted); font-size: 13px; line-height: 20px; }
.dsh-pa-actions {
  flex: none; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px;
  padding: 14px 24px 18px; border-top: 1px solid var(--pa-line);
}
.dsh-pa-actions button { min-height: 36px; min-width: 76px; padding-inline: 14px; }
.dsh-pa-actions .dsh-pa-review, .dsh-pa-inline-btn { color: var(--pa-accent); background: var(--pa-tint); border-color: transparent; }
.dsh-pa-dialog progress { margin-top: 14px; }
.dsh-pa-work {
  display: flex; align-items: flex-start; gap: 10px; margin-top: 14px; padding: 11px 12px;
  border: 1px solid var(--pa-border); border-radius: 10px; cursor: pointer;
}
.dsh-pa-work + .dsh-pa-work { margin-top: 8px; }
.dsh-pa-work:has(:checked) { background: color-mix(in srgb, var(--pa-warning) 7%, transparent); border-color: color-mix(in srgb, var(--pa-warning) 45%, var(--pa-line)); }
.dsh-pa-work input { flex: none; margin: 3px 0 0; }
.dsh-pa-work .dsh-pa-hint { display: block; margin-top: 2px; }
.dsh-pa-scope { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 8px; padding: 12px; margin: 14px 0; }
.dsh-pa-scope code { display: block; white-space: pre-wrap; font-size: 13px; user-select: text; margin-bottom: 4px; }
.dsh-pa-name { display: block; width: 100%; box-sizing: border-box; padding: 8px 10px; margin: 6px 0 4px; font: inherit; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; color: inherit; background: var(--dsw-alias-bg-layer-1); }
.dsh-pa-dialog details { margin-top: 12px; font-size: 13px; }
.dsh-pa-dialog summary { width: fit-content; color: var(--pa-accent); font-weight: 500; }
.dsh-pa-historyids, .dsh-pa-review-list {
  margin: 8px 0 0; padding: 8px 12px; max-height: 180px; overflow: auto; user-select: text;
  list-style: none; border: 1px solid var(--pa-line); border-radius: 8px; background: var(--pa-surface);
}
.dsh-pa-review-list li { padding: 6px 0; }
.dsh-pa-review-list li + li { border-top: 1px solid var(--pa-line); }
.dsh-pa-review-list strong { font-weight: 500; }
.dsh-pa-review-list span { display: block; color: var(--pa-muted); font-size: 12px; }
.dsh-pa-wslist { list-style: none; margin: 12px 0 0; padding: 0; max-height: 220px; overflow: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-1); }
.dsh-pa-wsitem { padding: 8px 10px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dsh-pa-wsitem:first-child { border-top: 0; }
.dsh-pa-wsitem:not(.dsh-pa-wsitem-disabled):hover { background: var(--pa-hover); }
.dsh-pa-wsitem.dsh-pa-wsitem-selected { background: var(--pa-tint); box-shadow: inset 3px 0 var(--pa-accent); }
.dsh-pa-wslabel { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; }
.dsh-pa-wslabel input { flex: none; margin: 2px 0 0; }
.dsh-pa-wsitem-disabled .dsh-pa-wslabel { cursor: not-allowed; }
.dsh-pa-wsitem-disabled .dsh-pa-wstitle, .dsh-pa-wsitem-disabled input { opacity: .65; }
.dsh-pa-wsinfo { min-width: 0; flex: 1 1 auto; }
.dsh-pa-wstitle { display: block; font-size: 13px; font-weight: 500; line-height: 18px; }
.dsh-pa-inline-actions { margin: 10px 0 2px; display: flex; flex-wrap: wrap; gap: 8px; }
.dsh-pa-inline-btn { font-size: 13px; }
@media (max-width: 440px) {
  .dsh-pa-backdrop { padding-inline: 12px; }
  .dsh-pa-actions { flex-direction: column-reverse; flex-wrap: nowrap; padding: 12px 16px 16px; }
  .dsh-pa-content { padding: 18px 16px; }
}
`

    const PAGE_CSS = `${SHARED_CSS}
.dsh-pa-page {
  width: 100%; height: 100%; min-width: 0; box-sizing: border-box; overflow: auto; scroll-padding-top: 96px;
  padding: 28px clamp(12px, 3%, 32px) 40px; overflow-wrap: anywhere; font-variant-numeric: tabular-nums;
}
html[data-platform='darwin'] .dsh-pa-page { padding-top: var(--dsh-frame-top-clearance, 48px); }
.dsh-pa-page-inner { max-width: 960px; margin: 0 auto; container: purge-page / inline-size; }
.dsh-pa-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; }
.dsh-pa-heading h1 { margin: 0; font-size: 22px; font-weight: 600; line-height: 30px; }
.dsh-pa-guide { margin-top: 5px; color: var(--pa-muted); }
.dsh-pa-guide summary { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 8px; width: fit-content; list-style: none; }
.dsh-pa-guide summary::-webkit-details-marker { display: none; }
.dsh-pa-guide summary span { display: inline-flex; align-items: center; gap: 2px; color: var(--pa-accent); }
.dsh-pa-guide ul { margin: 10px 0 0; padding: 10px 12px 10px 30px; border-radius: 8px; background: var(--pa-hover); }
.dsh-pa-guide li + li { margin-top: 4px; }
.dsh-pa-overview {
  display: grid; grid-template-columns: minmax(0, 1fr) minmax(24%, max-content); align-items: center;
  margin: 20px 0; padding: 12px 0; border-radius: 14px; border: 1px solid var(--pa-line);
  background: linear-gradient(105deg, var(--pa-tint), transparent 68%), var(--pa-surface);
}
.dsh-pa-summary { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.dsh-pa-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 0; }
.dsh-pa-metrics > div { padding: 0 clamp(12px, 2.5cqi, 24px); }
.dsh-pa-metrics > div + div { border-inline-start: 1px solid var(--pa-line); }
.dsh-pa-metrics dt { display: flex; align-items: center; gap: 6px; color: var(--pa-muted); font-size: 12px; line-height: 17px; }
.dsh-pa-metrics dt svg { color: var(--pa-accent); }
.dsh-pa-metrics dd { margin: 5px 0 0; font-size: 22px; font-weight: 600; line-height: 28px; }
.dsh-pa-utility-bar { padding: 0 12px; border-inline-start: 1px solid var(--pa-line); }
.dsh-pa-utility-bar button {
  display: flex; align-items: center; gap: 9px; width: 100%; text-align: start; padding: 7px 10px;
  font: inherit; font-weight: 500; border: 0; border-radius: 7px; background: transparent; color: var(--pa-text);
}
.dsh-pa-utility-bar svg { color: var(--pa-muted); }
.dsh-pa-utility-bar svg:last-child { margin-inline-start: auto; }
.dsh-pa-utility-bar button:hover:not(:disabled) { background: var(--pa-tint); color: var(--pa-accent); }
.dsh-pa-controls { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 10px; margin: 18px 0 12px; }
.dsh-pa-search-box { display: flex; align-items: center; position: relative; min-width: 0; }
.dsh-pa-search-box svg { position: absolute; inset-inline-start: 11px; color: var(--pa-muted); pointer-events: none; }
.dsh-pa-search, .dsh-pa-select {
  height: 36px; width: 100%; min-width: 0; padding: 0 10px; font: inherit;
  color: var(--pa-text); background: var(--pa-surface); border: 1px solid var(--pa-border); border-radius: 9px;
}
.dsh-pa-search { padding-inline-start: 35px; }
.dsh-pa-search::placeholder { color: var(--pa-muted); opacity: 1; }
.dsh-pa-select { cursor: pointer; text-overflow: ellipsis; }
.dsh-pa-select[data-active='true'] { color: var(--pa-accent); border-color: var(--pa-accent); }
.dsh-pa-select option { background: var(--pa-surface); color: var(--pa-text); }
.dsh-pa-results { border: 1px solid var(--pa-line); border-radius: 12px; background: var(--pa-surface); }
.dsh-pa-toolbar, .dsh-pa-pick, .dsh-pa-bulk { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; }
.dsh-pa-toolbar {
  position: sticky; top: 0; z-index: 1; justify-content: space-between; padding: 10px 14px;
  background: var(--pa-surface); border-bottom: 1px solid var(--pa-line); border-radius: 12px 12px 0 0;
}
.dsh-pa-pick > span { color: var(--pa-muted); font-size: 12px; }
.dsh-pa-bulk { margin-inline-start: auto; }
.dsh-pa-link, .dsh-pa-undo {
  padding: 3px 0; border: 0; background: transparent; font: inherit; font-weight: 500; color: var(--pa-accent);
}
.dsh-pa-link:hover:not(:disabled), .dsh-pa-undo:hover:not(:disabled) { text-decoration: underline; }
.dsh-pa-toolbar .dsh-pa-btn { min-height: 32px; padding: 5px 10px; }
.dsh-pa-toolbar .dsh-pa-notice { box-sizing: border-box; width: 100%; margin: 0; background: color-mix(in srgb, var(--pa-warning) 10%, transparent); }
.dsh-pa-list { margin: 0; padding: 0; list-style: none; border-radius: 0 0 12px 12px; overflow: clip; }
.dsh-pa-row, .dsh-pa-columns {
  display: grid; align-items: center; gap: 12px; padding: 12px 14px;
  grid-template-columns: 16px minmax(0, 1fr) minmax(132px, 19%) 80px 144px 28px;
}
.dsh-pa-columns { padding-block: 7px; background: var(--pa-hover); color: var(--pa-muted); font-size: 12px; }
.dsh-pa-columns > :first-child { grid-column: 2; }
.dsh-pa-columns > :nth-child(n+3), .dsh-pa-row-meta { text-align: end; }
.dsh-pa-item + .dsh-pa-item { border-top: 1px solid var(--pa-line); }
.dsh-pa-row:hover { background: var(--pa-hover); }
.dsh-pa-row[data-selected='true'] { background: var(--pa-tint); box-shadow: inset 3px 0 var(--pa-accent); }
.dsh-pa-row-main { min-width: 0; }
.dsh-pa-check:enabled + .dsh-pa-row-main { cursor: pointer; }
.dsh-pa-row-title, .dsh-pa-ws-tag, .dsh-pa-row-id { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dsh-pa-row-title { font-size: 14px; font-weight: 500; line-height: 21px; }
.dsh-pa-row-sub { display: flex; align-items: center; gap: 8px; margin-top: 4px; color: var(--pa-muted); }
.dsh-pa-ws-tag { flex: none; max-width: 52%; padding: 0 6px; border-radius: 5px; background: var(--pa-hover); font-size: 12px; line-height: 18px; }
.dsh-pa-row-id { font: 11px/18px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
.dsh-pa-row-data { display: contents; }
.dsh-pa-row-meta { font-size: 12px; color: var(--pa-muted); }
.dsh-pa-state { display: flex; align-items: center; flex-wrap: wrap; gap: 2px 7px; font-size: 12px; line-height: 18px; }
.dsh-pa-badge { display: inline-flex; align-items: baseline; gap: 6px; min-width: 0; color: var(--pa-muted); }
.dsh-pa-badge::before { content: ''; flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--pa-dot, var(--dsw-alias-state-idle-primary)); }
.dsh-pa-badge[data-tone='ready'] { --pa-dot: var(--pa-success); }
.dsh-pa-badge[data-tone='info'] { --pa-dot: var(--pa-accent); color: var(--pa-text); }
.dsh-pa-badge[data-tone='warn'] { --pa-dot: var(--pa-warning); color: var(--pa-text); }
.dsh-pa-badge[data-tone='error'] { --pa-dot: var(--pa-danger); color: var(--pa-text); }
.dsh-pa-chevron {
  display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 7px;
  background: transparent; color: var(--pa-muted);
}
.dsh-pa-chevron:hover, .dsh-pa-chevron[aria-expanded='true'] { background: var(--pa-tint); color: var(--pa-accent); }
.dsh-pa-chevron[aria-expanded='true'] svg, .dsh-pa-guide[open] svg { transform: rotate(90deg); }
.dsh-pa-details { padding: 0 14px 14px 42px; }
.dsh-pa-item .dsh-pa-error { margin: 0 14px 12px; }
.dsh-pa-detail {
  display: grid; grid-template-columns: 112px minmax(0, 1fr); align-items: baseline;
  gap: 8px 14px; margin: 0; padding: 14px 16px; border-radius: 10px; font-size: 12px; background: var(--pa-hover);
}
.dsh-pa-detail dt { color: var(--pa-muted); }
.dsh-pa-detail dd { margin: 0; min-width: 0; user-select: text; }
.dsh-pa-file { display: flex; align-items: baseline; gap: 8px; }
.dsh-pa-file + .dsh-pa-file { margin-top: 6px; }
.dsh-pa-file code { flex: 1 1 auto; color: var(--pa-text); }
.dsh-pa-copy {
  flex: none; padding: 2px 7px; border-radius: 6px; border: 1px solid var(--pa-border);
  background: var(--pa-surface); color: var(--pa-muted); font: inherit; line-height: 18px;
}
.dsh-pa-copy:hover { color: var(--pa-accent); }
.dsh-pa-empty { display: grid; justify-items: center; gap: 8px; padding: 44px 18px; color: var(--pa-muted); text-align: center; }
.dsh-pa-empty svg { padding: 12px; box-sizing: content-box; border-radius: 16px; background: var(--pa-tint); color: var(--pa-accent); }
.dsh-pa-empty strong { color: var(--pa-text); font-size: 15px; font-weight: 500; margin-top: 6px; }
.dsh-pa-empty span { max-width: 36em; }
@container purge-page (max-width: 740px) {
  .dsh-pa-overview { grid-template-columns: minmax(0, 1fr); gap: 12px; padding: 16px 0 6px; }
  .dsh-pa-utility-bar { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); border: 0; border-top: 1px solid var(--pa-line); padding: 6px 8px 0; }
  .dsh-pa-controls { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  .dsh-pa-search-box { grid-column: 1 / -1; }
  .dsh-pa-columns { display: none; }
  .dsh-pa-row { grid-template-columns: 16px minmax(0, 1fr) 28px; gap: 6px 10px; }
  .dsh-pa-row-data { display: flex; align-items: center; gap: 4px 14px; flex-wrap: wrap; grid-column: 2 / -1; }
  .dsh-pa-chevron { grid-column: 3; grid-row: 1; }
  .dsh-pa-row-meta { text-align: start; }
  .dsh-pa-details { padding: 0 12px 12px; }
}
@container purge-page (max-width: 520px) {
  .dsh-pa-heading h1 { font-size: 19px; }
  .dsh-pa-overview { margin: 16px 0; }
  .dsh-pa-metrics > div { display: flex; flex-direction: column; justify-content: space-between; padding: 0 8px; }
  .dsh-pa-metrics dt svg { display: none; }
  .dsh-pa-metrics dd { font-size: 17px; line-height: 22px; }
  .dsh-pa-utility-bar { grid-template-columns: minmax(0, 1fr); }
  .dsh-pa-toolbar { position: static; padding: 10px; gap: 8px; }
  .dsh-pa-bulk { width: 100%; gap: 6px; }
  .dsh-pa-bulk button { flex: 1 1 auto; }
  .dsh-pa-row { padding: 12px 10px; }
  .dsh-pa-detail { grid-template-columns: minmax(0, 1fr); gap: 2px; padding: 12px; }
  .dsh-pa-detail dd + dt { margin-top: 8px; }
  .dsh-pa-file { flex-wrap: wrap; gap: 4px; }
}
@container purge-page (max-width: 350px) {
  .dsh-pa-controls { grid-template-columns: minmax(0, 1fr); }
  .dsh-pa-bulk button { flex-basis: 100%; }
}
@media (max-height: 480px) { .dsh-pa-toolbar { position: static; } }
`

    const MAX_BATCH = 500
    const REQUEST_TIMEOUT_MS = 60000
    const LONG_TIMEOUT_MS = 180000
    let localeService
    let boundTranslator
    const fallbackLocale = { active: 'en' }
    const localeId = () => localeService?.getLocale().active ?? 'en'
    const localeSubscribe = (listener) => (localeService ? localeService.subscribe(listener) : () => {})
    const localeSnapshot = () => (localeService ? localeService.getLocale() : fallbackLocale)
    function useLocale() {
      React.useSyncExternalStore(localeSubscribe, localeSnapshot, localeSnapshot)
    }

    function interpolate(text, vars) {
      if (vars === undefined) return text
      return text.replace(/\{(\w+)\}/g, (match, name) =>
        Object.prototype.hasOwnProperty.call(vars, name) ? String(vars[name]) : match,
      )
    }

    /** Prefer the slot-projected translator; fall back to the local dictionary. */
    function translate(t, key, vars) {
      if (typeof t === 'function') {
        try {
          const value = t(key, vars)
          if (typeof value === 'string' && value.length > 0 && value !== key) return value
        } catch {
          // Fall through to the local dictionary.
        }
      }
      const dict = localeId().toLowerCase().startsWith('zh') ? DICT.zh : DICT.en
      return interpolate(dict[key] ?? key, vars)
    }

    /** Copy without a translator (panel label thunks and page chrome). */
    function copy(key, vars) {
      return translate(boundTranslator, key, vars)
    }

    function formatBytes(bytes) {
      if (typeof bytes !== 'number' || bytes <= 0) return '—'
      const units = ['B', 'KB', 'MB', 'GB']
      let value = bytes
      let unit = 0
      while (value >= 1024 && unit < units.length - 1) {
        value /= 1024
        unit += 1
      }
      return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
    }

    // Reuse the formatter across long lists and while typing in the search field.
    let dateFormat
    let dateLocale
    function formatTime(ms, compact = false) {
      if (!Number.isFinite(ms) || ms <= 0) return '—'
      try {
        const locale = localeId()
        if (!compact) return new Date(ms).toLocaleString(locale)
        if (dateLocale !== locale) {
          dateFormat = new Intl.DateTimeFormat(locale, {
            year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
          })
          dateLocale = locale
        }
        return dateFormat.format(ms)
      } catch {
        return '—'
      }
    }

    // One pending request plus a data revision shared by the menu row, the
    // dialog, and the cleanup page.
    const store = { pending: null, version: 0, busy: false, deletionAvailable: undefined }
    let prepareController = null
    const listeners = new Set()
    function emit() {
      for (const listener of [...listeners]) listener()
    }
    function subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }
    function setPending(next) {
      if (store.busy || (next && store.pending)) return
      if (!next && prepareController) {
        prepareController.abort()
        prepareController = null
      }
      if (next) next.returnFocus = document.activeElement
      store.pending = next
      emit()
    }
    function bumpVersion() {
      store.version += 1
      emit()
    }
    function usePending() {
      return React.useSyncExternalStore(
        subscribe,
        () => store.pending,
        () => store.pending,
      )
    }
    function useVersion() {
      return React.useSyncExternalStore(
        subscribe,
        () => store.version,
        () => store.version,
      )
    }

    /** Map one Host result code onto localized copy. */
    const workspaceErrors = new Map([
      ['WORKSPACE_MULTIPLE_DIRECTORIES', 'workMulti'], ['WORKSPACE_REGISTRY_INCOMPLETE', 'workRegistry'],
      ['WORKSPACE_SHARED', 'workShared'], ['WORKSPACE_PROTECTED', 'workProtected'],
      ['WORKSPACE_UNSAFE_ENTRY', 'workUnsafe'], ['WORKSPACE_UNVERIFIED', 'workUnverified'],
      ['WORKSPACE_TOO_LARGE', 'workLarge'], ['WORKSPACE_CHANGED', 'workChanged'],
      ['WORKSPACE_CONFIRMATION_REQUIRED', 'workChanged'], ['WORKSPACE_INCOMPLETE', 'workPartial'],
      ['WORKSPACE_RESIDUE', 'workResidue'],
      ['CANCEL_FAILED', 'errCancel'],
    ])
    const emptyWsErrors = new Map([
      ['WORKSPACE_MULTIPLE_DIRECTORIES', 'emptyWsMulti'], ['WORKSPACE_REGISTRY_INCOMPLETE', 'emptyWsRegistry'],
      ['WORKSPACE_SHARED', 'emptyWsShared'], ['WORKSPACE_PROTECTED', 'emptyWsProtected'],
      ['WORKSPACE_UNVERIFIED', 'emptyWsUnverified'], ['WORKSPACE_INCOMPLETE', 'emptyWsPartial'],
    ])
    function describeFailure(result, t, emptyWs = false) {
      const code = result?.code
      if (code === 'WORKSPACE_SHARED' && result?.detail && typeof result.detail === 'object') {
        const d = result.detail
        if (d.kind === 'workspaces' && Array.isArray(d.workspaces) && d.workspaces.length > 0) {
          const listed = d.workspaces.map(w => w.title || w.id).join('、')
          const names = d.count > d.workspaces.length ? `${listed} (+${d.count - d.workspaces.length})` : listed
          return translate(t, emptyWs ? 'emptyWsSharedWorkspaces' : 'workSharedWorkspaces', { names })
        }
        if (d.kind === 'orphan-subagents' && typeof d.orphanCount === 'number' && d.orphanCount > 0) {
          return translate(t, emptyWs ? 'emptyWsSharedOrphans' : 'workSharedOrphans', { count: d.orphanCount })
        }
        if (d.kind === 'own-subagents' && typeof d.ownSubagentCount === 'number' && d.ownSubagentCount > 0) {
          return translate(t, 'workSharedOwnSubagents', { count: d.ownSubagentCount })
        }
        if (d.kind === 'subagents' && typeof d.orphanCount === 'number' && typeof d.ownSubagentCount === 'number') {
          return translate(t, 'workSharedSubagents', { orphans: d.orphanCount, own: d.ownSubagentCount })
        }
        if (d.kind === 'sessions' && typeof d.otherCount === 'number') {
          const subCount = (d.orphanCount || 0) + (d.ownSubagentCount || 0)
          if (subCount > 0) {
            return translate(t, emptyWs ? 'emptyWsSharedMixed' : 'workSharedMixed', { other: d.otherCount, orphans: subCount })
          }
          if (d.otherCount > 0) {
            return translate(t, emptyWs ? 'emptyWsSharedSessions' : 'workSharedSessions', { count: d.otherCount })
          }
        }
      }
      if (emptyWs && emptyWsErrors.has(code)) return translate(t, emptyWsErrors.get(code))
      if (workspaceErrors.has(code)) return translate(t, workspaceErrors.get(code))
      if (code === 'UNSUPPORTED_SAFE_DELETE') return translate(t, 'errUnsafeDelete')
      if (code === 'NOT_ARCHIVED') return translate(t, 'errNotArchived')
      if (code === 'INVALID_SESSION_ID') return translate(t, 'errInvalidId')
      if (code === 'SESSION_LIVE' || code === 'SESSION_RESIDENT') return translate(t, 'errLive')
      if (code === 'SESSION_ACTIVE') return translate(t, 'errActive')
      if (code === 'ACTIVITY_UNAVAILABLE') return translate(t, 'errActivity')
      if (code === 'SESSION_IN_USE') return translate(t, 'errInUse')
      if (code === 'SESSION_CHANGED') return translate(t, 'errChanged')
      if (code === 'DEFER_UNAVAILABLE') return translate(t, 'errDefer')
      if (code === 'ALREADY_PENDING') return translate(t, 'pendingNotice')
      if (code === 'LOCK_UNAVAILABLE') return translate(t, 'errLock', { detail: result.message ?? '' })
      if (code === 'LOG_STILL_PRESENT' || code === 'VERIFY_FAILED') return translate(t, 'errStillPresent')
      if (code === 'CLEANUP_INCOMPLETE') {
        const detail = Array.isArray(result?.warnings) ? result.warnings.join('; ') : String(result?.message ?? '')
        const prefix = result?.workspaceRemoved ? `${translate(t, 'removeDone')} `
          : result?.workspaceCleared ? `${translate(t, 'workDone')} ` : ''
        return `${prefix}${translate(t, 'errIncomplete', { detail: detail || code })}`
      }
      return translate(t, 'errGeneric', { detail: result?.message || code || 'unknown' })
    }

    const activeRequests = new Set()
    async function postJson(url, body, signal, timeoutMs = REQUEST_TIMEOUT_MS) {
      const controller = new AbortController()
      activeRequests.add(controller)
      let timedOut = false
      const abort = () => controller.abort()
      signal?.addEventListener('abort', abort, { once: true })
      if (signal?.aborted) abort()
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, timeoutMs)
      try {
        const response = await fetch(url, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body ?? {}),
          signal: controller.signal,
        })
        const payload = await response.json()
        if (!response.ok) return {
          ok: false,
          code: typeof payload?.code === 'string' ? payload.code : `HTTP_${response.status}`,
          ...(payload?.detail && typeof payload.detail === 'object' ? { detail: payload.detail } : {}),
        }
        if (!payload || typeof payload !== 'object' || typeof payload.ok !== 'boolean') {
          return { ok: false, code: 'INVALID_RESPONSE' }
        }
        return payload
      } catch {
        return { ok: false, code: timedOut ? 'TIMEOUT' : controller.signal.aborted ? 'ABORTED' : 'NETWORK' }
      } finally {
        clearTimeout(timer)
        signal?.removeEventListener('abort', abort)
        activeRequests.delete(controller)
      }
    }

    function requestPurge(sessionIds, signal, rows = [], workspace) {
      if (!sessionIds.length || sessionIds.length > MAX_BATCH) {
        return Promise.resolve({ ok: false, code: 'INVALID_BATCH' })
      }
      const ids = new Set(sessionIds)
      const selected = rows.filter(row => ids.has(row.sessionId))
      const restartIds = selected.filter(row => row.resident).map(row => row.sessionId)
      const missingIds = selected.filter(row => row.logFound === false).map(row => row.sessionId)
      return postJson(ROUTE_DELETE, {
        sessionIds, ...(restartIds.length && { restartIds }), ...(missingIds.length && { missingIds }),
        ...(workspace && { workspace }),
      }, signal, workspace ? LONG_TIMEOUT_MS : REQUEST_TIMEOUT_MS)
    }

    async function requestScan(signal) {
      const outcome = await postJson(ROUTE_SCAN, {}, signal)
      if (outcome.ok === true && typeof outcome.deletionAvailable === 'boolean') {
        store.deletionAvailable = outcome.deletionAvailable
        emit()
      }
      return outcome
    }

    function retryIds(ids, outcome) {
      if (!Array.isArray(outcome.results)) return ids
      const completed = new Set(outcome.results.filter(result => result?.ok === true).map(result => result.sessionId))
      return ids.filter(id => !completed.has(id))
    }

    function selectableRow(row, data) {
      if (row.archived !== true || row.live !== false || row.problem || row.pending) return false
      if (row.unmaterialized) return row.resident === true && row.logFound === undefined && data?.deferAvailable === true
      return typeof row.logFound === 'boolean' && (!row.resident || data?.deferAvailable === true)
    }

    function selectableIds(entries, data) {
      return new Set(data?.deletionAvailable === true
        ? entries.filter(row => selectableRow(row, data)).map(row => row.sessionId) : [])
    }

    function stateLabel(row) {
      if (row.problem) return copy('problem')
      if (row.pending) return copy(row.pendingRemoval ? 'removePending' : row.pendingWorkspace ? 'workPending' : 'pending')
      if (row.live) return row.activity?.map(kind => copy(kind)).join(' · ') || copy('live')
      if (row.unmaterialized) return copy('unmaterialized')
      if (row.logFound === false) return copy('badgeDangling')
      return row.resident ? copy('resident') : copy('inactive')
    }

    function statusBadge(row, ready) {
      const tone = row.problem ? 'error' : row.pending || row.live ? 'info'
        : row.logFound === false || row.resident ? 'warn' : ready ? 'ready' : 'idle'
      return h('span', {
        className: 'dsh-pa-badge', 'data-tone': tone,
        title: row.problem || (row.logFound === false ? copy('badgeDanglingHint') : undefined),
      }, tone === 'ready' ? copy('filterReady') : stateLabel(row))
    }

    async function prepareMenu(id, title) {
      const request = { ids: [id], title, preparing: true }
      setPending(request)
      if (store.pending !== request) return
      const controller = new AbortController()
      prepareController = controller
      const data = await requestScan(controller.signal)
      if (prepareController === controller) prepareController = null
      if (controller.signal.aborted || store.pending !== request) return
      const row = Array.isArray(data.entries) && data.entries.find(entry => entry?.sessionId === id)
      let blocked
      if (!data.ok) blocked = copy('errScan', { detail: data.code ?? 'unknown' })
      else if (!data.deletionAvailable) blocked = copy('errUnsafeDelete')
      else if (!row || !row.archived) blocked = copy('errNotArchived')
      else if (row.pending) blocked = copy('pendingNotice')
      else if (row.problem) blocked = copy('errProblem', { detail: row.problem })
      else if (row.live) blocked = `${stateLabel(row)} · ${copy(row.activity?.includes('schedule') ? 'errSchedule' : 'errActive')}`
      else if (!selectableRow(row, data)) blocked = copy('errDefer')
      store.pending = { ...request, preparing: false, blocked, rows: row ? [row] : [] }
      emit()
    }

    function searchStatus(state) {
      return copy(({ ready: 'indexReady', synced: 'indexSynced', disabled: 'indexDisabled',
        unused: 'indexUnused', failed: 'indexFailed' })[state] ?? 'indexUnavailable')
    }

    function needsResidueCleanup(res) {
      return res?.code === 'WORKSPACE_RESIDUE' ||
        (res?.code === 'WORKSPACE_SHARED' && ['orphan-subagents', 'subagents'].includes(res?.detail?.kind))
    }

    async function prepareHistory(returnFocus) {
      const request = { ids: [], history: true, preparing: true }
      setPending(request)
      if (store.pending !== request) return
      if (returnFocus && typeof returnFocus.focus === 'function') request.returnFocus = returnFocus
      const controller = new AbortController()
      prepareController = controller
      const plan = await postJson(ROUTE_HISTORY, { action: 'preview' }, controller.signal)
      if (prepareController === controller) prepareController = null
      if (controller.signal.aborted || store.pending !== request) return
      let blocked
      if (!plan.ok || !Array.isArray(plan.rows)) blocked = copy('historyError')
      else if (!plan.token) blocked = `${copy('historyNone')} ${copy('historyBody', {
        count: 0, cache: 0, pins: 0, links: 0, skipped: plan.skipped })} ${searchStatus(plan.search)}`
      store.pending = { ...request, plan, preparing: false, blocked, tone: plan.ok && Array.isArray(plan.rows) ? 'info' : 'danger' }
      emit()
    }

    async function prepareEmptyWorkspaces() {
      const request = { ids: [], emptyWorkspaces: true, preparing: true }
      setPending(request)
      if (store.pending !== request) return
      const controller = new AbortController()
      prepareController = controller
      const res = await postJson(ROUTE_EMPTY_WORKSPACES, { action: 'list' }, controller.signal)
      if (prepareController === controller) prepareController = null
      if (controller.signal.aborted || store.pending !== request) return
      let blocked
      if (!res.ok || !Array.isArray(res.workspaces)) {
        blocked = res.code === 'UNSUPPORTED_SAFE_DELETE' ? copy('errUnsafeDelete') : copy('emptyWsError')
      } else if (res.workspaces.length === 0) {
        blocked = copy('emptyWsNone')
      }
      store.pending = { ...request, workspaces: res.workspaces ?? [], preparing: false, blocked,
        tone: res.ok && Array.isArray(res.workspaces) ? 'info' : 'danger' }
      emit()
    }

    /** Paths remain selectable if the browser denies clipboard access. */
    async function copyText(value) {
      try {
        await navigator.clipboard.writeText(value)
        return true
      } catch {
        return false
      }
    }

    function CopyButton(props) {
      const [label, setLabel] = React.useState('copy')
      const timerRef = React.useRef(null)
      const mountedRef = React.useRef(true)
      React.useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          clearTimeout(timerRef.current)
        }
      }, [])
      return h(
        'button',
        {
          type: 'button',
          className: 'dsh-pa-copy',
          'aria-live': 'polite',
          onClick: async () => {
            const copied = await copyText(String(props.value))
            if (!mountedRef.current) return
            setLabel(copied ? 'copied' : 'copyFailed')
            clearTimeout(timerRef.current)
            timerRef.current = setTimeout(() => setLabel('copy'), copied ? 1500 : 3000)
          },
        },
        copy(label),
      )
    }

    // On 0.4.1-alpha.2 the native action hides its targets before the Host
    // updates the archive list. Older Workspace snapshots omit both fields.
    function useDeletingIds(props) {
      const ids = props?.useWorkspaces?.(snapshot => snapshot?.deletingSessionIds)
      return Array.isArray(ids) ? ids : []
    }

    function PurgeMenuItem(props) {
      const { sessionId, displayTitle, useWorkspaces, useMenuOpenState, t } = props
      const label = useWorkspaces?.(snapshot => {
        if (!Array.isArray(snapshot?.archivedSessionIds) || !snapshot.archivedSessionIds.includes(sessionId) ||
            snapshot.deletingSessionIds?.includes(sessionId) || snapshot.capabilities?.sessionDelete === false) return null
        return snapshot.capabilities?.sessionDelete ? 'archiveOptions' : 'menuItem'
      })
      const menuState = typeof useMenuOpenState === 'function' ? useMenuOpenState() : undefined
      const closeMenu = menuState?.[1]

      if (!label) return null

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style' }, MENU_CSS),
        h('div', { key: 'sep', role: 'separator', className: 'dsh-pa-menu-sep' }),
        h(
          'button',
          {
            key: 'row',
            type: 'button',
            role: 'menuitem',
            className: 'dsh-pa-menu-item',
            onClick: () => {
              if (typeof closeMenu === 'function') closeMenu(false)
              void prepareMenu(sessionId, displayTitle ?? '')
            },
          },
          icon('trash', 14),
          translate(t, label),
        ),
      )
    }

    /** Frame-wide confirmation dialog shared by the menu row and the page. */
    function PurgeDialog(props) {
      const { t } = props
      const request = usePending()
      const deletingIds = useDeletingIds(props)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const [errorAction, setErrorAction] = React.useState(null)
      const cancelRef = React.useRef(null)
      const dialogRef = React.useRef(null)
      const controllerRef = React.useRef(null)
      const [progress, setProgress] = React.useState(null)
      const [work, setWork] = React.useState(null)
      const [emptyWs, setEmptyWs] = React.useState(null)
      const [typedName, setTypedName] = React.useState('')
      const nameRef = React.useRef(null)
      const hadPreviewRef = React.useRef(false)
      const [receipt, setReceipt] = React.useState(null)
      useLocale()

      React.useEffect(() => {
        if (request === null) return undefined
        setReceipt(null)
        setError(null)
        setErrorAction(null)
        setProgress(null)
        setWork(null)
        const firstEligible = request.emptyWorkspaces && Array.isArray(request.workspaces)
          ? request.workspaces.find(ws => ws?.eligible === true)
          : null
        setEmptyWs(firstEligible ? { request, workspaceId: firstEligible.id, removeWorkspace: false } : null)
        setTypedName('')
        setBusy(false)
        const focusTimer = setTimeout(() => cancelRef.current?.focus(), 0)
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            if (!store.busy) setPending(null)
          } else if (event.key === 'Tab') {
            const dialog = dialogRef.current
            if (!dialog) return
            const raw = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]')]
            const radioGroups = new Set()
            const buttons = raw.filter((el) => {
              if (el.tagName !== 'INPUT' || el.type !== 'radio' || !el.name) return true
              if (radioGroups.has(el.name)) return false
              const checked = raw.find(item => item.tagName === 'INPUT' && item.type === 'radio' && item.name === el.name && item.checked)
              if (checked && checked !== el) return false
              radioGroups.add(el.name)
              return true
            })
            const first = buttons[0] ?? dialog
            const last = buttons[buttons.length - 1] ?? dialog
            if (!dialog.contains(document.activeElement) || !buttons.length ||
                (event.shiftKey ? document.activeElement === first : document.activeElement === last)) {
              event.preventDefault()
              ;(event.shiftKey ? last : first).focus()
            }
          }
        }
        const onFocus = (event) => {
          if (dialogRef.current && !dialogRef.current.contains(event.target)) {
            ;(store.busy ? dialogRef.current : cancelRef.current)?.focus()
          }
        }
        window.addEventListener('keydown', onKeyDown, true)
        window.addEventListener('focusin', onFocus, true)
        return () => {
          clearTimeout(focusTimer)
          controllerRef.current?.abort()
          store.busy = false
          window.removeEventListener('keydown', onKeyDown, true)
          window.removeEventListener('focusin', onFocus, true)
          if ((!store.pending || store.pending === request) && request.returnFocus?.isConnected) request.returnFocus.focus()
        }
      }, [request])

      React.useEffect(() => {
        if (!receipt) return
        const timer = setTimeout(() => setReceipt(null), 4000)
        return () => clearTimeout(timer)
      }, [receipt])

      const previous = progress?.request === request ? progress : null
      const ids = previous?.retry ?? request?.ids ?? []
      const conflict = !busy && !request?.preparing && !request?.blocked && ids.some(id => deletingIds.includes(id))
      // Never revive an old confirmation or file preview if native deletion fails.
      React.useEffect(() => {
        if (!conflict || store.busy || store.pending !== request) return
        store.pending = { ...request, blocked: copy('nativeDeletion') }
        emit()
      }, [conflict, request])

      React.useEffect(() => {
        if (work?.preview || emptyWs?.preview) {
          hadPreviewRef.current = true
          nameRef.current?.focus()
        } else if (hadPreviewRef.current) {
          hadPreviewRef.current = false
          cancelRef.current?.focus()
        }
      }, [work?.preview, emptyWs?.preview])

      if (request === null) return receipt ? h(React.Fragment, null,
        h('style', null, DIALOG_CSS),
        h('div', { role: 'status', className: 'dsh-pa-receipt' }, icon('check', 18), copy('cleanedCount', receipt)),
      ) : null

      const count = ids.length
      const many = count > 1
      const rows = (request.rows ?? []).filter(row => ids.includes(row.sessionId))
      const later = rows.filter(row => row.resident).length
      const unsaved = rows.filter(row => row.unmaterialized).length
      const missing = rows.filter(row => row.logFound === false).length
      const recordsOnly = count > 0 && missing === count
      const singleTitle = rows[0]?.title || request.title || ids[0] || translate(t, 'untitled')
      const blockedReason = request.blocked || (conflict && translate(t, 'nativeDeletion'))
      const blocked = request.preparing || blockedReason
      const singleWorkspace = !blocked && !previous && request.ids.length === 1 && rows[0]?.logFound === true &&
        rows[0].inWorkspaces === 1 && Boolean(rows[0].header?.cwd)
      const canClear = singleWorkspace && rows[0].workspaceMemberCount === 1
      const clearWork = canClear && work?.request === request
      const removeWorkspace = clearWork && work.removeWorkspace === true
      const scope = removeWorkspace ? { removeWorkspace: true } : {}
      const preview = clearWork ? work.preview : null
      const reviewing = clearWork && !preview
      const emptyWsList = request.emptyWorkspaces && !blocked ? (request.workspaces ?? []) : null
      const ewState = emptyWsList && emptyWs?.request === request ? emptyWs : null
      const ewSelected = emptyWsList && ewState ? emptyWsList.find(ws => ws.id === ewState.workspaceId && ws.eligible) : null
      const ewPreview = ewState?.preview ?? null
      const ewRemove = ewState?.removeWorkspace === true
      const activePreview = preview || ewPreview
      const switchEmptyWs = (workspaceId, remove = false) => {
        if (store.busy) return
        const target = emptyWsList?.find(ws => ws.id === workspaceId && ws.eligible)
        setEmptyWs(target ? { request, workspaceId: target.id, removeWorkspace: Boolean(remove && target.canRemove) } : null)
        setTypedName('')
        setError(null)
        setErrorAction(null)
      }
      const switchWork = (enabled, removeWorkspace = false) => {
        if (store.busy) return
        setWork(enabled ? { request, removeWorkspace } : null)
        setTypedName('')
        setError(null)
        setErrorAction(null)
      }
      const switchToHistory = () => {
        if (store.busy) return
        const opener = request.returnFocus
        setPending(null)
        void prepareHistory(opener)
      }
      const close = () => {
        if (store.busy) return
        setPending(null)
      }

      const confirm = async () => {
        if (store.busy || blocked || store.pending !== request || (activePreview && typedName !== activePreview.name)) return
        store.busy = true
        setBusy(true)
        setError(null)
        setErrorAction(null)
        const controller = new AbortController()
        controllerRef.current = controller
        if (request.emptyWorkspaces) {
          if (!ewSelected) {
            store.busy = false
            setBusy(false)
            return
          }
          if (!ewPreview) {
            const ewScope = ewRemove ? { removeWorkspace: true } : {}
            const plan = await postJson(ROUTE_EMPTY_WORKSPACES, {
              action: 'preview', workspaceId: ewSelected.id, ...ewScope,
            }, controller.signal, LONG_TIMEOUT_MS)
            if (controller.signal.aborted || store.pending !== request) return
            store.busy = false
            setBusy(false)
            if (!plan.ok || !plan.token || !plan.preview?.name || !plan.preview.path ||
                (plan.preview.removeWorkspace === true) !== ewRemove) {
              setError(describeFailure(plan.ok ? { code: 'WORKSPACE_UNVERIFIED' } : plan, t, true))
              setErrorAction(!plan.ok && needsResidueCleanup(plan) ? 'history' : null)
            } else {
              setEmptyWs({ request, workspaceId: ewSelected.id, removeWorkspace: ewRemove, preview: plan.preview, token: plan.token })
              setTypedName('')
            }
            return
          }
          const ewScope = ewRemove ? { removeWorkspace: true } : {}
          const outcome = await postJson(ROUTE_EMPTY_WORKSPACES, {
            action: 'clean', workspaceId: ewSelected.id, token: ewState.token, name: typedName, ...ewScope,
          }, controller.signal, LONG_TIMEOUT_MS)
          if (controller.signal.aborted || store.pending !== request) return
          store.busy = false
          setBusy(false)
          const message = outcome.ok
            ? copy(outcome.workspaceRemoved ? 'emptyWsRemoveDone' : 'emptyWsClearDone')
            : `${['NETWORK', 'TIMEOUT', 'ABORTED', 'INVALID_RESPONSE'].includes(outcome.code) ? translate(t, 'errNetwork') : describeFailure(outcome, t, true)} ${translate(t, 'emptyWsRetryReview')}`
          store.pending = { ids: [], emptyWorkspaces: true, returnFocus: request.returnFocus, blocked: message,
            tone: outcome.ok ? 'success' : 'danger' }
          bumpVersion()
          return
        }
        if (request.history) {
          const outcome = await postJson(ROUTE_HISTORY, { action: 'clean', token: request.plan.token }, controller.signal, LONG_TIMEOUT_MS)
          if (controller.signal.aborted || store.pending !== request) return
          store.busy = false
          setBusy(false)
          const orphanCount = Array.isArray(request.plan?.orphans) ? request.plan.orphans.length : 0
          const indexOnly = Array.isArray(request.plan?.rows) && request.plan.rows.length === 0 && orphanCount === 0
          const message = outcome.ok
            ? (indexOnly ? searchStatus(outcome.search) : `${copy('historyDone', outcome)} ${searchStatus(outcome.search)}`)
            : copy(outcome.code === 'HISTORY_EXPIRED' ? 'historyExpired' : 'historyError')
          store.pending = { ids: [], history: true, returnFocus: request.returnFocus, blocked: message,
            tone: !outcome.ok || outcome.failed || outcome.search === 'failed' ? 'danger' : outcome.skipped ? 'info' : 'success' }
          bumpVersion()
          return
        }
        if (reviewing) {
          const plan = await postJson(ROUTE_PREVIEW, { sessionId: ids[0], restart: later === 1, ...scope }, controller.signal, LONG_TIMEOUT_MS)
          if (controller.signal.aborted || store.pending !== request) return
          store.busy = false
          setBusy(false)
            if (!plan.ok || !plan.token || !plan.preview?.name || !plan.preview.path ||
                (plan.preview.removeWorkspace === true) !== removeWorkspace) {
              setError(describeFailure(plan.ok ? { code: 'WORKSPACE_UNVERIFIED' } : plan, t))
              setErrorAction(!plan.ok && needsResidueCleanup(plan) ? 'history' : null)
            } else {
              setWork({ request, preview: plan.preview, token: plan.token, removeWorkspace })
            setTypedName('')
          }
          return
        }
        // A menu can open before the management page has scanned capabilities.
        const capability = store.deletionAvailable === undefined
          ? await requestScan(controller.signal)
          : null
        const outcome = store.deletionAvailable === false
          ? { ok: false, code: 'UNSUPPORTED_SAFE_DELETE' }
          : capability && capability.ok !== true
            ? capability
            : await requestPurge(ids, controller.signal, rows, preview ? { token: work.token, name: typedName, ...scope } : undefined)
        if (controller.signal.aborted || store.pending !== request) return
        store.busy = false
        const retry = retryIds(ids, outcome)
        const successes = Array.isArray(outcome.results)
          ? outcome.results.filter(row => row?.ok === true && ids.includes(row.sessionId)) : []
        const deferred = (previous?.deferred ?? 0) + successes.filter(row => row.reason === 'deferred').length
        const refresh = previous?.refresh || successes.some(row => row.warnings?.length)
        const syncIssue = outcome.search === 'failed'
          ? outcome.search : outcome.search === 'synced' ? undefined : previous?.syncIssue
        const summary = [
          successes.some(row => row.workspaceRemoved) ? translate(t, 'removeDone') :
            successes.some(row => row.workspaceCleared) ? translate(t, 'workDone') : '',
          successes.some(row => row.pendingRemoval) ? translate(t, 'removePending') :
            successes.some(row => row.pendingWorkspace) ? translate(t, 'workPending') : '',
          translate(t, 'resultCounts', { now: request.ids.length - retry.length - deferred, later: deferred, failed: retry.length }),
          syncIssue ? searchStatus(syncIssue) : outcome.search ? searchStatus(outcome.search) : '',
          deferred ? translate(t, 'resultUndo') : '', refresh ? translate(t, 'resultRefresh') : '',
        ].filter(Boolean).join(' ')
        setProgress({ request, retry, deferred, refresh, summary, syncIssue })
        if (retry.length === 0) {
          setBusy(false)
          if (deferred || refresh || preview || syncIssue) {
            store.pending = { ...request, blocked: summary, tone: syncIssue || refresh ? 'info' : 'success' }
          } else {
            setReceipt({ count: request.ids.length })
            setPending(null)
          }
          bumpVersion()
          return
        }
        setBusy(false)
        const failed = Array.isArray(outcome.results)
          ? outcome.results.filter((result) => result && ids.includes(result.sessionId) && result.ok !== true)
          : []
        const uncertain = ['NETWORK', 'TIMEOUT', 'ABORTED', 'INVALID_RESPONSE'].includes(outcome.code) ||
          (Array.isArray(outcome.results) && failed.length < retry.length)
        if (preview || uncertain || failed.some(row => ['SESSION_CHANGED', 'CLEANUP_INCOMPLETE', 'VERIFY_FAILED', 'NOT_ARCHIVED'].includes(row.code))) {
          const detail = uncertain ? translate(t, 'errNetwork') : describeFailure(failed[0] ?? outcome, t)
          store.pending = { ...request, blocked: `${summary} ${detail} ${translate(t, 'retryReview')}` }
          bumpVersion()
          return
        }
        bumpVersion()
        if (failed.length > 0) {
          const first = describeFailure(failed[0], t)
          setError(
            failed.length > 1 ? translate(t, 'errMore', { detail: first, count: failed.length - 1 }) : first,
          )
        } else {
          setError(describeFailure(outcome, t))
        }
      }

      const history = request.history && !blocked ? request.plan : null
      const historyOrphans = history && Array.isArray(history.orphans) ? history.orphans : []
      const historyOrphanBytes = historyOrphans.reduce((sum, item) => sum + (item.sizeBytes || 0), 0)
      const historyHasItems = Boolean(history && (history.rows.length > 0 || historyOrphans.length > 0))
      const emptyWsNeedsHistory = Boolean(emptyWsList && !ewPreview && emptyWsList.some(ws => !ws.eligible && needsResidueCleanup(ws)))
      const showHistoryShortcut = !busy && !blocked && (errorAction === 'history' || emptyWsNeedsHistory)
      const title = request.emptyWorkspaces
        ? (ewPreview ? copy(ewRemove ? 'emptyWsRemoveTitle' : 'emptyWsClearTitle') : copy('emptyWsTitle'))
        : request.history ? copy('historyTitle') : blocked ? translate(t, 'panelLabel')
        : recordsOnly ? copy('recordTitle') : preview ? translate(t, removeWorkspace ? 'removeTitle' : 'workTitle') : many
        ? translate(t, 'titleMany', { count })
        : translate(t, 'title')
      let body
      if (request.preparing) body = translate(t, request.emptyWorkspaces ? 'emptyWsChecking' : request.history ? 'historyChecking' : 'loading')
      else if (blockedReason) body = blockedReason
      else if (emptyWsList) {
        body = ewPreview
          ? copy(ewRemove ? 'emptyWsRemoveBody' : 'emptyWsClearBody')
          : copy(ewSelected ? 'emptyWsIntro' : 'emptyWsNoEligible')
      }
      else if (history) {
        body = history.rows.length === 0 && historyOrphans.length > 0
          ? copy('historyOrphansBody', {
              count: historyOrphans.length,
              size: historyOrphanBytes ? formatBytes(historyOrphanBytes) : '0 B',
              skipped: history.skipped,
            })
          : copy('historyBody', { count: history.rows.length, skipped: history.skipped,
              cache: history.rows.filter(row => row.cache).length, pins: history.rows.filter(row => row.pin).length,
              links: history.rows.reduce((sum, row) => sum + row.workspaces, 0) })
      }
      else if (preview && removeWorkspace) body = translate(t, later ? 'removeLater' : 'removeNow')
      else if (preview) body = translate(t, later ? 'workLater' : 'workNow')
      else if (unsaved) body = many
        ? translate(t, 'unsavedBatch', { now: count - later - missing, later, unsaved, missing })
        : translate(t, 'unsavedBody', { title: singleTitle })
      else if (many && missing > 0 && missing < count) {
        body = translate(t, 'mixedBody', { now: count - later - missing, later, missing })
      }
      else if (recordsOnly) {
        body = many
          ? translate(t, 'bodyManyDangling', { count })
          : translate(t, 'bodyDangling', { title: singleTitle })
      } else {
        body = many
          ? translate(t, 'bodyMany', { count })
          : translate(t, 'body', { title: singleTitle })
      }

      const action = emptyWsList
        ? (busy ? (ewPreview ? 'emptyWsWorking' : 'workChecking') : ewPreview ? (ewRemove ? 'emptyWsRemoveConfirm' : 'emptyWsClearConfirm') : 'workReview')
        : history ? (busy ? 'historyBusy' : historyHasItems ? 'historyRun' : 'historyIndex')
        : recordsOnly ? (busy ? 'historyBusy' : 'recordConfirm')
        : busy ? (reviewing ? 'workChecking' : 'working')
        : preview && removeWorkspace ? (later ? 'removeDefer' : 'removeConfirm')
        : preview ? (later ? 'workDefer' : 'workConfirm')
        : reviewing ? 'workReview'
        : later > 0 ? (later === count ? 'restartConfirm' : 'mixedConfirm')
        : many ? 'confirmMany' : 'confirm'

      const reviewOnly = reviewing || (emptyWsList && !ewPreview) || (history && !historyHasItems)
      const tone = request.preparing ? 'info' : blockedReason ? request.tone ?? 'danger' : reviewOnly ? 'info' : 'danger'
      const reviewList = many && !blocked && rows.length === count ? h('details', { key: 'selection' },
        h('summary', { tabIndex: 0 }, copy('reviewSelection', { count })),
        h('ul', { className: 'dsh-pa-review-list', tabIndex: 0 }, rows.map(row => h('li', { key: row.sessionId },
          h('strong', null, row.title || copy('untitled')),
          h('span', null, [copy(row.logFound === false ? 'removeRecord' : row.resident ? 'restartConfirm' : 'deleteNow'),
            ...(Array.isArray(row.workspaceTitles) ? row.workspaceTitles : [])].join(' · ')),
          h('code', { className: 'dsh-pa-code' }, row.sessionId),
        ))),
      ) : null

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style' }, DIALOG_CSS),
        h(
          'div',
          {
            key: 'backdrop',
            className: 'dsh-pa-backdrop',
            'data-window-drag-exclude': '',
            onMouseDown: (event) => {
              if (event.target === event.currentTarget) close()
            },
          },
          h(
            'div',
            {
              className: 'dsh-pa-dialog',
              role: 'dialog',
              ref: dialogRef,
              tabIndex: -1,
              'aria-busy': busy || Boolean(request.preparing),
              'aria-modal': 'true',
              'aria-labelledby': 'dsh-pa-dialog-title',
              'aria-describedby': !blocked && count === 1 ? 'dsh-pa-dialog-description dsh-pa-identity' : 'dsh-pa-dialog-description',
            },
            h('div', { className: 'dsh-pa-content' },
              h('h2', { className: 'dsh-pa-title', id: 'dsh-pa-dialog-title', 'data-tone': tone },
                icon(tone === 'success' ? 'check' : tone === 'danger' ? 'alert' : 'info', 21), title),
              h('p', { className: 'dsh-pa-body', id: 'dsh-pa-dialog-description', 'aria-live': 'polite' }, body),
              !blocked && count === 1 ? h('div', { className: 'dsh-pa-identity', id: 'dsh-pa-identity' },
                Array.isArray(rows[0]?.workspaceTitles) ? rows[0].workspaceTitles.join(' / ') : null,
                h('code', { className: 'dsh-pa-code' }, ids[0]),
              ) : null,
              !blocked && !preview && later > 0 ? h('p', { className: 'dsh-pa-notice' },
                translate(t, missing ? 'pendingHint' : (count - later === 0 ? 'restartPlanOnly' : 'restartPlan'), { now: count - later, later })) : null,
              blocked || activePreview || emptyWsList ? null : h('p', { className: 'dsh-pa-hint' },
                translate(t, history ? 'historyHint' : recordsOnly ? 'recordHint' : 'hint')),
              reviewList,
              history ? h(React.Fragment, null,
                history.rows.length > 0 && historyOrphans.length > 0 ? h('p', { className: 'dsh-pa-notice' }, copy('historyOrphans', {
                  count: historyOrphans.length, size: historyOrphanBytes ? formatBytes(historyOrphanBytes) : '0 B',
                })) : null,
                h('p', { className: 'dsh-pa-notice' }, searchStatus(history.search)),
                history.more ? h('p', { className: 'dsh-pa-hint' }, copy('historyMore')) : null,
                historyHasItems ? h('details', null, h('summary', { tabIndex: 0 }, copy('historyIds')),
                  h('div', { className: 'dsh-pa-historyids', tabIndex: 0 },
                    history.rows.map(row => h('code', { className: 'dsh-pa-code', key: `row:${row.id}` }, row.id)),
                    historyOrphans.map(item => h('code', { className: 'dsh-pa-code', key: `orphan:${item.id}` },
                      `${item.id} (${item.origin || 'subagent'}${item.sizeBytes ? ` · ${formatBytes(item.sizeBytes)}` : ''})`)),
                  )) : null,
              ) : null,
              emptyWsList && !ewPreview ? h(React.Fragment, null,
                h('ul', { className: 'dsh-pa-wslist', role: 'radiogroup', 'aria-label': copy('emptyWsTitle') }, emptyWsList.map(ws =>
                  h('li', { key: ws.id, className: `dsh-pa-wsitem${ws.eligible ? (ewSelected?.id === ws.id ? ' dsh-pa-wsitem-selected' : '') : ' dsh-pa-wsitem-disabled'}` },
                    h('label', { className: 'dsh-pa-wslabel' },
                      h('input', {
                        type: 'radio',
                        name: 'dsh-pa-empty-ws',
                        className: 'dsh-pa-check',
                        disabled: busy || !ws.eligible,
                        checked: ewSelected?.id === ws.id,
                        onChange: () => switchEmptyWs(ws.id),
                      }),
                      h('span', { className: 'dsh-pa-wsinfo' },
                        h('span', { className: 'dsh-pa-wstitle' }, ws.title || ws.name || ws.id),
                        ws.path ? h('code', { className: 'dsh-pa-code', dir: 'ltr', title: ws.path }, ws.path) : null,
                        !ws.eligible ? h('span', { className: 'dsh-pa-hint' }, describeFailure({ code: ws.code, detail: ws.detail }, t, true)) : null,
                      ),
                    ),
                  ),
                )),
                ewSelected?.canRemove ? h('label', { className: 'dsh-pa-work' },
                  h('input', {
                    type: 'checkbox',
                    checked: ewRemove,
                    className: 'dsh-pa-check',
                    disabled: busy,
                    onChange: event => switchEmptyWs(ewSelected.id, event.target.checked),
                  }),
                  h('span', null, translate(t, 'removeWork')),
                ) : null,
              ) : null,
              singleWorkspace && rows[0].workspaceMemberCount > 1 ? h('p', { className: 'dsh-pa-notice' }, translate(t, 'workMembers')) : null,
              canClear && !preview ? h('label', { className: 'dsh-pa-work' },
                h('input', { type: 'checkbox', checked: clearWork, className: 'dsh-pa-check', disabled: busy,
                  onChange: event => switchWork(event.target.checked) }),
                h('span', null, translate(t, 'clearWork'), h('span', { className: 'dsh-pa-hint' }, translate(t, 'workHint'))),
              ) : null,
              reviewing ? h('label', { className: 'dsh-pa-work' },
                h('input', { type: 'checkbox', checked: removeWorkspace, className: 'dsh-pa-check', disabled: busy,
                  onChange: event => switchWork(true, event.target.checked) }),
                h('span', null, translate(t, 'removeWork')),
              ) : null,
              activePreview ? h(React.Fragment, null,
                h('div', { className: 'dsh-pa-scope' },
                  activePreview.title && activePreview.title !== activePreview.name ? h('span', { className: 'dsh-pa-wstitle' }, activePreview.title) : null,
                  h('code', { dir: 'ltr' }, activePreview.path),
                  h('span', { className: 'dsh-pa-hint' }, translate(t, 'workScope', {
                    files: activePreview.files, dirs: activePreview.directories, size: activePreview.bytes ? formatBytes(activePreview.bytes) : '0 B',
                  })),
                ),
                activePreview.git ? h('p', { role: 'alert', className: 'dsh-pa-error' }, translate(t, 'workGit')) : null,
                h('label', null, translate(t, 'workType', { name: activePreview.name }),
                  h('input', { type: 'text', className: 'dsh-pa-name', ref: nameRef, autoComplete: 'off',
                    spellCheck: false, disabled: busy, value: typedName, onChange: event => setTypedName(event.target.value) })),
              ) : null,
              !blocked && previous ? h('p', { className: 'dsh-pa-notice', role: 'status' }, previous.summary) : null,
              busy || request.preparing ? h('progress', { 'aria-label': translate(t, busy ? action : request.emptyWorkspaces ? 'emptyWsChecking' : request.history ? 'historyChecking' : 'loading') }) : null,
              error === null ? null : h('p', { className: 'dsh-pa-error', role: 'alert' }, error),
              showHistoryShortcut ? h('div', { className: 'dsh-pa-inline-actions' },
                h('button', { type: 'button', className: 'dsh-pa-inline-btn', onClick: switchToHistory }, copy('historyScan')),
              ) : null,
            ),
            h(
              'div',
              { className: 'dsh-pa-actions' },
              h(
                'button',
                {
                  type: 'button',
                  ref: cancelRef,
                  disabled: busy,
                  onClick: preview ? () => switchWork(true, removeWorkspace)
                    : ewPreview ? () => switchEmptyWs(ewSelected.id, ewRemove)
                    : close,
                },
                translate(t, blockedReason || (emptyWsList && !ewSelected) ? 'close' : activePreview ? 'workBack' : 'cancel'),
              ),
              blocked || (emptyWsList && !ewSelected) ? null : h(
                'button',
                {
                  type: 'button',
                  className: reviewOnly ? 'dsh-pa-review' : 'dsh-pa-danger',
                  disabled: busy || Boolean(activePreview && typedName !== activePreview.name),
                  onClick: confirm,
                },
                translate(t, action, { count }),
              ),
            ),
          ),
        ),
      )
    }

    /** Sidebar panel icon; the shell owns the button and its selection state. */
    function PurgePanelIcon(props) {
      const size = typeof props.size === 'number' && props.size > 0 ? props.size : 20
      return h(
        'svg',
        {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          'aria-hidden': true,
          style: { opacity: props.active === true ? 1 : 0.9, display: 'block' },
        },
        h('path', { d: 'M4 7.2h16' }),
        h('path', { d: 'M9.8 4.2h4.4' }),
        h('path', { d: 'M6.6 7.2 7.5 19a2.1 2.1 0 0 0 2.1 1.9h4.8a2.1 2.1 0 0 0 2.1-1.9l.9-11.8' }),
        h('path', { d: 'M10.4 11v6.2M13.6 11v6.2' }),
      )
    }

    /** Bulk cleanup page: one row per archived or dangling conversation. */
    function PurgePage(props) {
      useLocale()
      const pending = usePending()
      const version = useVersion()
      const archivedKey = typeof props?.useWorkspaces === 'function'
        ? props.useWorkspaces(snapshot => Array.isArray(snapshot?.archivedSessionIds) ? snapshot.archivedSessionIds.join(',') : '')
        : undefined
      const deletingIds = useDeletingIds(props)
      const [data, setData] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [error, setError] = React.useState(null)
      const [selection, setSelected] = React.useState(() => new Set())
      const [expanded, setExpanded] = React.useState(() => new Set())
      const [reloadToken, setReloadToken] = React.useState(0)
      const [undoingId, setUndoingId] = React.useState(null)
      const undoing = undoingId !== null
      const [undoError, setUndoError] = React.useState(false)
      const [query, setQuery] = React.useState('')
      const [statusFilter, setStatusFilter] = React.useState('all')
      const [sortBy, setSortBy] = React.useState('updated')
      const mountedRef = React.useRef(true)
      const undoControllerRef = React.useRef(null)
      const prevArchivedKeyRef = React.useRef(archivedKey)

      React.useEffect(() => {
        let cancelled = false
        const controller = new AbortController()
        setLoading(true)
        setError(null)
        requestScan(controller.signal).then((payload) => {
          if (cancelled) return
          setLoading(false)
          if (payload.ok !== true) {
            setError(translate(undefined, 'errScan', { detail: payload.code ?? 'unknown' }))
            return
          }
          if (!Array.isArray(payload.entries)) {
            setError(copy('errScan', { detail: 'INVALID_RESPONSE' }))
            return
          }
          const entries = payload.entries.filter((entry) => entry && typeof entry.sessionId === 'string')
          setData({ ...payload, entries })
          const available = selectableIds(entries, payload)
          setSelected(previous => new Set([...previous].filter(id => available.has(id))))
        })
        return () => {
          cancelled = true
          controller.abort()
        }
      }, [version, reloadToken])

      React.useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          undoControllerRef.current?.abort()
        }
      }, [])

      React.useEffect(() => {
        if (prevArchivedKeyRef.current === archivedKey) return
        prevArchivedKeyRef.current = archivedKey
        if (!undoing) setReloadToken(value => value + 1)
      }, [archivedKey, undoing])

      const deleting = new Set(deletingIds)
      const scanned = data?.entries ?? []
      const entries = deleting.size ? scanned.filter(entry => !deleting.has(entry.sessionId)) : scanned
      const selected = deleting.size ? new Set([...selection].filter(id => !deleting.has(id))) : selection
      // Filter immediately, then forget the old selection even on native failure.
      React.useEffect(() => {
        if (selected.size !== selection.size) setSelected(selected)
      }, [selected, selection])

      const logSize = rows => {
        const bytes = rows.reduce((total, entry) => total + (entry.sizeBytes || 0), 0)
        return bytes ? formatBytes(bytes) : '0 B'
      }
      const eligibleIds = selectableIds(entries, data)
      const missing = entries.filter(entry => entry.logFound === false && eligibleIds.has(entry.sessionId))
      const totalSize = data ? logSize(entries) : '—'
      const trimmedQuery = query.trim().toLowerCase()
      const matchesFilter = (entry) => {
        if (statusFilter === 'ready' && !(eligibleIds.has(entry.sessionId) && !entry.resident && entry.logFound === true)) return false
        if (statusFilter === 'resident' && !(entry.resident && !entry.live && !entry.pending && !entry.problem)) return false
        if (statusFilter === 'pending' && !entry.pending) return false
        if (statusFilter === 'dangling' && entry.logFound !== false) return false
        if (statusFilter === 'blocked' && !(entry.live || entry.problem)) return false
        if (!trimmedQuery) return true
        const haystack = [
          entry.title ?? '',
          entry.sessionId ?? '',
          ...(Array.isArray(entry.workspaceTitles) ? entry.workspaceTitles : []),
        ].join('\n').toLowerCase()
        return haystack.includes(trimmedQuery)
      }
      const filteredEntries = entries.filter(matchesFilter)
      const visibleEntries = sortBy === 'updated'
        ? filteredEntries
        : [...filteredEntries].sort((left, right) => {
            if (sortBy === 'size') {
              return (right.sizeBytes - left.sizeBytes) || (right.updatedAt - left.updatedAt) || left.sessionId.localeCompare(right.sessionId)
            }
            const leftWs = (left.workspaceTitles?.[0] ?? '\uffff').toLowerCase()
            const rightWs = (right.workspaceTitles?.[0] ?? '\uffff').toLowerCase()
            return leftWs.localeCompare(rightWs) || (right.updatedAt - left.updatedAt) || left.sessionId.localeCompare(right.sessionId)
          })
      const visibleEligible = visibleEntries.filter(entry => eligibleIds.has(entry.sessionId))
      const selectable = visibleEligible.slice(0, MAX_BATCH)
      // Keep selection across searches, but never submit unseen rows for cleanup.
      const visibleSelected = visibleEligible.filter(entry => selected.has(entry.sessionId))
      const hiddenCount = selected.size - visibleSelected.length
      const dangling = visibleEligible.filter(entry => entry.logFound === false).slice(0, MAX_BATCH)
      const isFiltered = trimmedQuery.length > 0 || statusFilter !== 'all'
      const canSelectMore = !hiddenCount && visibleSelected.length < selectable.length
      const locked = loading || undoing || error !== null || pending !== null || data?.deletionAvailable !== true

      const undo = async (id) => {
        if (undoing) return
        setUndoingId(id)
        const controller = new AbortController()
        undoControllerRef.current = controller
        const outcome = await postJson(ROUTE_CANCEL, { sessionId: id }, controller.signal)
        if (undoControllerRef.current === controller) undoControllerRef.current = null
        if (!mountedRef.current || controller.signal.aborted) return
        setUndoError(outcome.ok !== true)
        setUndoingId(null)
        setReloadToken(value => value + 1)
      }

      const toggle = (sessionId) => {
        if (locked || !eligibleIds.has(sessionId)) return
        setSelected((previous) => {
          const next = new Set([...previous].filter(id => !deleting.has(id)))
          if (next.has(sessionId)) next.delete(sessionId)
          else if (next.size < MAX_BATCH) next.add(sessionId)
          return next
        })
      }

      const openDialog = (rows) => {
        if (locked || !rows.length || rows.length > MAX_BATCH) return
        setPending({ ids: rows.map(row => row.sessionId), rows })
      }

      const resetFilter = () => { setQuery(''); setStatusFilter('all') }
      const heading = h('header', null,
        h('div', { className: 'dsh-pa-heading' },
          h('h1', null, copy('pageTitle')),
          h('button', {
            type: 'button', className: 'dsh-pa-btn', disabled: loading || undoing,
            onClick: () => { setUndoError(false); setReloadToken(value => value + 1) },
          }, icon('refresh'), copy('refresh')),
        ),
        h('details', { className: 'dsh-pa-guide' },
          h('summary', null, copy('pageIntro'), h('span', null, copy('guide'), icon('next', 14))),
          h('ul', null, ['workGuide', 'batchLimit', 'indexHint'].map(key => h('li', { key }, copy(key)))),
        ),
      )
      const metric = (glyph, label, value) => h('div', null,
        h('dt', null, icon(glyph, 15), copy(label)), h('dd', null, data ? value : '—'))
      const overview = h('div', { className: 'dsh-pa-overview' },
        h('span', { className: 'dsh-pa-summary', role: 'status' }, data
          ? copy('summary', { archived: entries.length, dangling: missing.length, size: totalSize }) : ''),
        h('dl', { className: 'dsh-pa-metrics', 'aria-hidden': true },
          metric('archive', 'totalArchived', entries.length),
          metric('disk', 'totalLogs', totalSize),
          metric('file', 'totalDangling', missing.length),
        ),
        h('div', { className: 'dsh-pa-utility-bar' },
          h('button', { type: 'button', disabled: locked, onClick: () => prepareHistory() },
            icon('history'), copy('historyScan'), icon('next', 14)),
          h('button', { type: 'button', disabled: locked, onClick: prepareEmptyWorkspaces },
            icon('folder'), copy('emptyWsScan'), icon('next', 14)),
        ),
      )

      const toolbar = entries.length > 0 ? h('div', { className: 'dsh-pa-toolbar' },
        h('div', { className: 'dsh-pa-pick' },
          canSelectMore || selected.size === 0 ? h('button', {
            type: 'button', className: 'dsh-pa-link', disabled: locked || !selectable.length,
            onClick: () => setSelected(new Set([...selected, ...selectable.map(entry => entry.sessionId)].slice(0, MAX_BATCH))),
          }, copy('selectAll'), visibleEligible.length > MAX_BATCH ? copy('selectionLimit', { count: MAX_BATCH }) : null) : null,
          selected.size ? h('button', {
            type: 'button', className: 'dsh-pa-link', onClick: () => setSelected(new Set()),
          }, copy('clearSelection')) : null,
          h('span', { 'aria-live': 'polite' }, [
            isFiltered ? copy('filterCount', { shown: visibleEntries.length, total: entries.length }) : '',
            selected.size ? (hiddenCount ? '' : copy('selectionSize', { size: logSize(visibleSelected) }))
              : copy('selectableCount', { count: selectable.length }),
          ].filter(Boolean).join(' · ')),
          isFiltered ? h('button', { type: 'button', className: 'dsh-pa-link', onClick: resetFilter }, copy('filterReset')) : null,
        ),
        h('div', { className: 'dsh-pa-bulk' },
          h('button', {
            type: 'button', className: 'dsh-pa-btn', disabled: locked || dangling.length === 0,
            onClick: () => openDialog(dangling),
          }, copy('deleteDangling', { count: dangling.length })),
          h('button', {
            type: 'button', className: 'dsh-pa-btn dsh-pa-danger',
            disabled: locked || !visibleSelected.length || hiddenCount > 0,
            onClick: () => { if (!hiddenCount) openDialog(visibleSelected) },
          }, icon('trash'), copy('deleteSelected', { count: selected.size })),
        ),
        hiddenCount ? h('p', { role: 'status', className: 'dsh-pa-notice' }, copy('hiddenSelection', { count: hiddenCount })) : null,
      ) : null

      const controls = entries.length > 0 ? h(
        'div',
        { className: 'dsh-pa-controls' },
        h('div', { className: 'dsh-pa-search-box' }, icon('search', 17),
          h('input', {
            type: 'search', className: 'dsh-pa-search', value: query,
            placeholder: copy('searchPlaceholder'), 'aria-label': copy('searchLabel'),
            onChange: event => setQuery(event.target.value),
          })),
        h(
          'select',
          {
            className: 'dsh-pa-select',
            value: statusFilter,
            'data-active': statusFilter !== 'all',
            'aria-label': copy('filterLabel'),
            onChange: event => setStatusFilter(event.target.value),
          },
          h('option', { value: 'all' }, copy('filterAll')),
          h('option', { value: 'ready' }, copy('filterReady')),
          h('option', { value: 'resident' }, copy('filterResident')),
          h('option', { value: 'pending' }, copy('filterPending')),
          h('option', { value: 'dangling' }, copy('filterDangling')),
          h('option', { value: 'blocked' }, copy('filterBlocked')),
        ),
        h(
          'select',
          {
            className: 'dsh-pa-select',
            value: sortBy,
            'data-active': sortBy !== 'updated',
            'aria-label': copy('sortLabel'),
            onChange: event => setSortBy(event.target.value),
          },
          h('option', { value: 'updated' }, copy('sortUpdated')),
          h('option', { value: 'size' }, copy('sortSize')),
          h('option', { value: 'workspace' }, copy('sortWorkspace')),
        ),
      ) : null

      const toggleExpanded = (sessionId) => {
        setExpanded((previous) => {
          const next = new Set(previous)
          if (next.has(sessionId)) next.delete(sessionId)
          else next.add(sessionId)
          return next
        })
      }

      const pathValue = (value, key, label = value) =>
        h(
          'span',
          { className: 'dsh-pa-file', key },
          h('code', { className: 'dsh-pa-code' }, label),
          h(CopyButton, { value }),
        )

      const detailsOf = (entry) => {
        const items = []
        items.push({ label: copy('dSessionId'), value: pathValue(entry.sessionId, 'id') })
        items.push({
          label: copy('dArchive'),
          value: entry.archived === true ? copy('archivedYes') : copy('archivedNo'),
        })
        items.push({
          label: copy('dWorkspaces'),
          value:
            Array.isArray(entry.workspaceTitles) && entry.workspaceTitles.length > 0
              ? entry.workspaceTitles.join(' / ')
              : copy('none'),
        })
        items.push({ label: copy('dState'), value: entry.problem || stateLabel(entry) })
        items.push({
          label: copy('dLogDir'),
          value:
            Array.isArray(entry.directories) && entry.directories.length > 0
              ? entry.directories.map((directory, index) => pathValue(directory, `dir${index}`))
              : copy('none'),
        })
        items.push({
          label: copy('dLogFiles'),
          value:
            Array.isArray(entry.files) && entry.files.length > 0
              ? entry.files.map((file, index) =>
                  pathValue(file.path, `file${index}`, `${file.path} · ${formatBytes(file.bytes)}`),
                )
              : copy('none'),
        })
        items.push({
          label: copy('dCache'),
          value: entry.cacheFound === undefined ? copy('unknown') : copy(entry.cacheFound ? 'cacheYes' : 'none'),
        })
        const header = entry.header
        if (header !== undefined && header !== null) {
          if (typeof header.cwd === 'string' && header.cwd.length > 0) {
            items.push({ label: copy('dCwd'), value: h('code', { className: 'dsh-pa-code' }, header.cwd) })
          }
          items.push({ label: copy('dCreated'), value: formatTime(header.createdAt) })
          items.push({
            label: copy('dFormat'),
            value: `v${header.formatVersion}${header.formatStatus ? ` · ${header.formatStatus}` : ''}`,
          })
        }
        items.push({ label: copy('dSize'), value: formatBytes(entry.sizeBytes) })
        return h(
          'div',
          { className: 'dsh-pa-details', id: `dsh-pa-details-${entry.sessionId}` },
          h(
            'dl',
            { className: 'dsh-pa-detail' },
            items.map((item, index) => [
              h('dt', { key: `dt${index}` }, item.label),
              h('dd', { key: `dd${index}` }, item.value),
            ]),
          ),
        )
      }

      let body
      if (loading && data === null) {
        body = h('div', { className: 'dsh-pa-empty' }, icon('archive', 26), copy('loading'))
      } else if (error && !data) {
        body = null
      } else if (entries.length === 0) {
        body = h('div', { className: 'dsh-pa-empty' }, icon('archive', 26),
          h('strong', null, copy('empty')), h('span', null, copy('emptyHint')))
      } else if (visibleEntries.length === 0) {
        body = h('div', { className: 'dsh-pa-empty' }, icon('search', 26), h('strong', null, copy('filterEmpty')))
      } else {
        body = h(
          'ul',
          { className: 'dsh-pa-list', 'aria-label': copy('totalArchived') },
          visibleEntries.map((entry) => {
            const open = expanded.has(entry.sessionId)
            const allowed = eligibleIds.has(entry.sessionId)
            const checked = allowed && selected.has(entry.sessionId)
            const checkId = `dsh-pa-pick-${entry.sessionId}`
            const detailLabel = copy('detailsFor', { title: entry.title || entry.sessionId })
            const wsLabel = Array.isArray(entry.workspaceTitles) && entry.workspaceTitles.length > 0
              ? entry.workspaceTitles.join(' / ')
              : null
            return h(
              'li',
              { className: 'dsh-pa-item', key: entry.sessionId },
              h(
                'div',
                { className: 'dsh-pa-row', 'data-selected': checked },
                h('input', {
                  id: checkId,
                  type: 'checkbox',
                  className: 'dsh-pa-check',
                  checked,
                  disabled: locked || !allowed || (!checked && selected.size >= MAX_BATCH),
                  onChange: () => toggle(entry.sessionId),
                  'aria-label': entry.title || entry.sessionId,
                }),
                h(
                  'label',
                  { className: 'dsh-pa-row-main', htmlFor: checkId },
                  h(
                    'span',
                    { className: 'dsh-pa-row-title', title: entry.title || entry.sessionId },
                    entry.title || copy('untitled'),
                  ),
                  h(
                    'span',
                    { className: 'dsh-pa-row-sub' },
                    wsLabel ? h('span', { className: 'dsh-pa-ws-tag', title: wsLabel }, wsLabel) : null,
                    h('span', { className: 'dsh-pa-row-id', title: entry.sessionId }, entry.sessionId),
                  ),
                ),
                h('div', { className: 'dsh-pa-row-data' },
                  h('span', { className: 'dsh-pa-state' },
                    statusBadge(entry, allowed),
                    entry.pending ? h('button', {
                      type: 'button', className: 'dsh-pa-undo', disabled: loading || undoing,
                      'aria-label': copy('undoLabel', { title: entry.title || entry.sessionId }),
                      onClick: () => undo(entry.sessionId),
                    }, copy(undoingId === entry.sessionId ? 'undoing' : 'undo')) : null,
                  ),
                  h('span', { className: 'dsh-pa-row-meta', title: copy('columnSize') }, formatBytes(entry.sizeBytes)),
                  h('span', { className: 'dsh-pa-row-meta', title: copy('columnUpdated') }, formatTime(entry.updatedAt, true)),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-pa-chevron',
                    'aria-expanded': open,
                    'aria-controls': open ? `dsh-pa-details-${entry.sessionId}` : undefined,
                    'aria-label': detailLabel,
                    title: detailLabel,
                    onClick: () => toggleExpanded(entry.sessionId),
                  },
                  icon('next'),
                ),
              ),
              entry.deferredFailure ? h('div', { className: 'dsh-pa-error' },
                copy('restartFailed', { detail: describeFailure({ code: entry.deferredFailure }) })) : null,
              open ? detailsOf(entry) : null,
            )
          }),
        )
      }

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style' }, PAGE_CSS),
        h(
          'div',
          { className: 'dsh-pa-page', key: 'page' },
          h(
            'div',
            { className: 'dsh-pa-page-inner' },
            heading,
            overview,
            entries.some(row => row.pending) ? h('p', { role: 'status', className: 'dsh-pa-notice' }, copy('pendingHint')) : null,
            entries.some(row => row.resident && !row.live && !row.pending) ? h('p', { role: 'status', className: 'dsh-pa-notice' },
              copy(data.deferAvailable ? 'restartHint' : 'errDefer')) : null,
            undoError ? h('p', { role: 'alert', className: 'dsh-pa-error' }, copy('errCancel')) : null,
            visibleEligible.length > MAX_BATCH ? h('p', { className: 'dsh-pa-notice' }, copy('batchLimit')) : null,
            loading || undoing ? h('progress', { 'aria-label': copy(undoing ? 'undoing' : 'loading') }) : null,
            data?.deletionAvailable === false
              ? h('p', { className: 'dsh-pa-error', role: 'status' }, copy('errUnsafeDelete'))
              : null,
            error === null ? null : h('p', { className: 'dsh-pa-error', role: 'alert' }, error),
            controls,
            body ? h('div', { className: 'dsh-pa-results', 'aria-busy': loading || undoing },
              toolbar,
              visibleEntries.length ? h('div', { className: 'dsh-pa-columns', 'aria-hidden': true },
                ['columnSession', 'dState', 'columnSize', 'columnUpdated'].map(key => h('span', { key }, copy(key)))) : null,
              body,
            ) : null,
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        localeService = ctx.locale
        boundTranslator = ctx.locale.bind(NS)
        ctx.effect(() => () => {
          if (prepareController) {
            prepareController.abort()
            prepareController = null
          }
          for (const controller of activeRequests) controller.abort()
          store.pending = null
          store.busy = false
          boundTranslator = undefined
        }, 'purge-archived: request cleanup')

        ctx.effect(
          () => ctx.locale.register(NS, { en: DICT.en, zh: DICT.zh }),
          'purge-archived: dictionaries',
        )

        // DSH renders external rows together before its built-in Archive action.
        ctx.slots.inject('sidebar.workspaces.session.menu.item', () =>
          ctx.slots.register(
            {
              name: 'sidebar.workspaces.session.menu.item',
              id: 'purge-archived.delete',
              order: 500,
              locale: NS,
            },
            PurgeMenuItem,
          ),
        )

        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            { name: 'shell.overlay', id: 'purge-archived.confirm', order: 1000, locale: NS },
            PurgeDialog,
          ),
        )

        // The sidebar button and the page it opens share one id.
        ctx.slots.inject('sidebar.panellist', () =>
          ctx.slots.register(
            {
              name: 'sidebar.panellist',
              id: PANEL_ID,
              order: 30,
              label: () => copy('panelLabel'),
            },
            PurgePanelIcon,
          ),
        )

        ctx.slots.inject('main', () =>
          ctx.slots.register({ name: 'main', key: PANEL_ID }, PurgePage),
        )
      },
    }
  },
})
