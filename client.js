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
    const PANEL_ID = 'purge-archived'

    const DICT = {
      en: {
        menuItem: 'Delete permanently…',
        panelLabel: 'Clean up archived chats',
        historyScan: 'Check deleted chat residue', historyTitle: 'Deleted chat residue',
        historyChecking: 'Checking cache, pins and workspace records…', historyRun: 'Clean reviewed records',
        historyIndex: 'Sync search index', historyBusy: 'Cleaning up…',
        historyBody: '{count} missing chats: {cache} cache entries, {pins} pins and {links} workspace links. Skipped during review: {skipped}.',
        historyHint: 'Only confirmed missing chats. Existing chats, workspace files, shared attachments and temporary files are not removed. Review expires in five minutes.',
        historyMore: 'Showing up to 100 entries. Check again after cleanup.',
        historyIds: 'Review session IDs', historyNone: 'No eligible records.',
        historyDone: 'Chats cleaned: {cleaned}. Changed or skipped: {skipped}. Incomplete: {failed}.',
        historyExpired: 'Review expired or replaced. Check again.',
        historyError: 'Could not verify cleanup. Check again before retrying.',
        indexReady: 'DSH will also sync the entire local search index against its current chats. Large histories may take time.',
        indexHint: 'After deletion DSH will try to sync its existing search index. Use the residue check for previously deleted chats.',
        indexSynced: 'DSH synced its search index.', indexDisabled: 'Search is off. The index was not opened.',
        indexUnused: 'No initialized search index to sync.', indexUnavailable: 'Index sync unavailable.',
        indexFailed: 'Index sync did not finish. You can retry without deleting any chat.',
        pageTitle: 'Clean up archived conversations',
        pageIntro: 'Files are kept by default. Select the last chat in a workspace on its own to review and confirm emptying its folder or deleting the entire workspace.',
        summary: '{archived} archived · {dangling} without a stored log · {size} on disk',
        refresh: 'Refresh',
        selectAll: 'Select all',
        clearSelection: 'Clear',
        deleteSelected: 'Delete selected ({count})',
        deleteDangling: 'Clean up missing logs ({count})',
        empty: 'No archived conversations.',
        emptyDangling: 'Nothing to clean up: every archived conversation still has its log.',
        loading: 'Reading archived conversations…',
        columnSession: 'Conversation',
        columnSize: 'On disk',
        columnUpdated: 'Last activity',
        badgeDangling: 'No log',
        badgeDanglingHint: 'No log was found. Only the archive, workspace and projection-cache records will be removed.',
        badgeUnarchived: 'Workspace residue',
        untitled: 'Untitled',
        title: 'Delete this conversation permanently?',
        titleMany: 'Delete {count} conversations permanently?',
        body: 'The complete stored log of "{title}" will be removed from disk.',
        bodyMany: 'The complete stored logs of {count} conversations will be removed from disk.',
        bodyDangling: 'No log was found for "{title}". Remove its archive, workspace and projection-cache records?',
        bodyManyDangling: 'No logs were found for these {count} conversations. Remove their archive, workspace and projection-cache records?',
        hint: 'Once deleted, a conversation cannot be recovered or exported.',
        cancel: 'Cancel',
        close: 'Close',
        confirm: 'Delete permanently',
        confirmMany: 'Delete {count}',
        working: 'Deleting…',
        errUnsafeDelete: 'Deletion is unavailable in this DSH build, so nothing was deleted.',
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
        pending: 'Delete on restart',
        undo: 'Undo',
        undoLabel: 'Cancel deletion of {title}',
        restartHint: 'DSH keeps idle conversations open. You can mark them for deletion on the next full restart and undo the request here before quitting.',
        restartPlan: 'Delete now: {now}. Delete on next DSH startup: {later}. You can undo pending deletions on the cleanup page before quitting. Changed logs are skipped. Requests expire in 7 days.',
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
        workProtected: 'This folder is protected. Only the chat can be removed.',
        workUnsafe: 'The folder contains a link, a mount or an unsupported entry. Its contents were kept.',
        workUnverified: 'Could not verify a dedicated workspace for this chat. Its files will be kept.',
        workChanged: 'The preview expired or the folder changed. Review the folder again.',
        workLarge: 'Folder exceeds the preview limit of 20,000 entries or 64 levels. Its contents were kept.',
        workPartial: 'The chat log was deleted. Folder cleanup stopped and some files may remain. Check the folder before cleaning up the missing-log entry.',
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
        details: 'Details',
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
      },
      zh: {
        menuItem: '永久删除…',
        panelLabel: '清理已归档对话',
        historyScan: '检查已删除对话残留', historyTitle: '已删除对话残留',
        historyChecking: '正在核对缓存、置顶和工作区记录…', historyRun: '清理已核对的残留',
        historyIndex: '同步搜索索引', historyBusy: '正在清理…',
        historyBody: '确认缺失的对话 {count} 条：投影缓存 {cache} 条、置顶记录 {pins} 条、工作区关联 {links} 条。检查时跳过 {skipped} 条。',
        historyHint: '仅处理确认已不存在的对话，不删除现存对话、工作区文件、共享附件或临时文件。预览 5 分钟内有效。',
        historyMore: '每次最多核对 100 条，清理后可再次检查。',
        historyIds: '核对会话 ID', historyNone: '未发现可清理的记录。',
        historyDone: '按对话统计：已清理 {cleaned} 条，状态变化或跳过 {skipped} 条，未完成 {failed} 条。',
        historyExpired: '预览已过期或被替换，请重新检查。',
        historyError: '无法核实清理结果，请重新检查后再操作。',
        indexReady: '确认后还会请 DSH 根据现存对话同步整个本地搜索索引。历史记录较多时可能需要一些时间。',
        indexHint: '删除后会尝试同步已有的搜索索引。以前删除的对话可单独检查残留。',
        indexSynced: 'DSH 已同步搜索索引。', indexDisabled: '搜索已关闭，未打开索引。',
        indexUnused: '没有已初始化的搜索索引可同步。', indexUnavailable: '当前无法同步搜索索引。',
        indexFailed: '搜索索引未能同步。可再次检查，无需重复删除对话。',
        pageTitle: '清理已归档对话',
        pageIntro: '默认只删除对话，保留工作区文件。单独选择工作区的最后一条对话后，可核对文件范围，再确认清空文件夹或删除整个工作区。',
        summary: '已归档 {archived} 个 · 无日志的无效条目 {dangling} 个 · 占用 {size}',
        refresh: '刷新',
        selectAll: '全选',
        clearSelection: '取消选择',
        deleteSelected: '删除所选（{count}）',
        deleteDangling: '清理无日志条目（{count}）',
        empty: '没有已归档的对话。',
        emptyDangling: '没有需要清理的条目：每个归档对话的日志都还在。',
        loading: '正在读取已归档对话…',
        columnSession: '对话',
        columnSize: '占用',
        columnUpdated: '最近活动',
        badgeDangling: '日志已丢失',
        badgeDanglingHint: '未找到日志，只清理归档标记、工作区成员记录与投影缓存。',
        badgeUnarchived: '工作区残留',
        untitled: '未命名',
        title: '永久删除这个对话？',
        titleMany: '永久删除 {count} 个对话？',
        body: '“{title}”的完整日志将从磁盘删除。',
        bodyMany: '这 {count} 个对话的完整日志将从磁盘删除。',
        bodyDangling: '未找到“{title}”的日志，是否清理归档标记、工作区成员记录与投影缓存？',
        bodyManyDangling: '未找到这 {count} 个对话的日志，是否清理归档标记、工作区成员记录与投影缓存？',
        hint: '对话一旦删除，就无法恢复或导出。',
        cancel: '取消',
        close: '关闭',
        confirm: '永久删除',
        confirmMany: '删除 {count} 个',
        working: '正在删除…',
        errUnsafeDelete: '当前 DSH 版本不支持删除，未删除任何数据。',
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
        pending: '待重启删除',
        undo: '撤销',
        undoLabel: '撤销删除“{title}”',
        restartHint: 'DSH 仍加载着部分空闲对话。可选择在下次完整重启时删除，退出前可在这里撤销。',
        restartPlan: '立即删除 {now} 个，下次启动 DSH 时删除 {later} 个。退出前可在清理面板撤销待删除项。日志有变化会跳过，请求 7 天后过期。',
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
        workProtected: '该目录受保护。只能删除对话。',
        workUnsafe: '目录中含有链接、挂载点或不支持的条目。已保留文件。',
        workUnverified: '无法确认此对话独占一个工作区，将保留工作区文件。',
        workChanged: '预览已过期或文件夹有变化，请重新核对。',
        workLarge: '目录超过 2 万个条目或 64 层的预览上限，已保留文件。',
        workPartial: '对话日志已删除，清空文件夹时中断，部分文件可能仍在。请先检查目录，再清理无日志条目。',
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
        details: '详情',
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
      },
    }

    const CSS = `
.dsh-pa-menu-item {
  display: flex; align-items: center; box-sizing: border-box; width: 100%;
  margin: 4px 0 0; padding: 7px 10px; border: 0;
  border-top: 1px solid var(--dsw-alias-border-l1);
  background: transparent; color: var(--dsw-alias-state-error-primary);
  font: inherit; font-size: 13px; line-height: 18px; text-align: left; cursor: pointer;
}
.dsh-pa-menu-item:hover { background: var(--dsw-alias-bg-layer-2); }
.dsh-pa-menu-item:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsh-pa-backdrop {
  position: fixed; inset: 0; z-index: 1000; box-sizing: border-box;
  display: flex; align-items: center; justify-content: center; pointer-events: auto;
  padding: max(24px, var(--dsh-frame-overlay-top, 24px)) 24px;
}
.dsh-pa-backdrop::before {
  content: ''; position: absolute; inset: var(--dsh-frame-chrome-top, 0px) 0 0;
  background: var(--dsw-alias-bg-mask-1, color-mix(in srgb, var(--dsw-alias-bg-base) 55%, transparent));
  backdrop-filter: var(--dsw-mask-blur, none); pointer-events: none;
}
.dsh-pa-dialog {
  position: relative; display: flex; flex-direction: column; min-width: 0;
  box-sizing: border-box; width: min(440px, 100%); max-height: 100%; overflow: auto;
  overscroll-behavior: contain; overflow-wrap: anywhere; border-radius: var(--dsw-radius-panel, 16px);
  background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary);
  box-shadow: var(--dsw-elevation-prominent, 0 0 0 1px var(--dsw-alias-border-l2));
  font-size: 14px; line-height: 22px; outline: none;
}
.dsh-pa-content { padding: 22px 24px 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.dsh-pa-title { margin: 0 0 12px; font-size: 16px; font-weight: 500; line-height: 24px; }
.dsh-pa-body { margin: 0 0 8px; }
.dsh-pa-hint { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.dsh-pa-error { margin: 8px 0; overflow-wrap: anywhere; color: var(--dsw-alias-state-error-primary); }
.dsh-pa-notice { margin: 8px 0; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary); }
.dsh-pa-actions { flex: none; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding: 20px 24px 24px; }
.dsh-pa-actions button {
  box-sizing: border-box; min-height: 36px; min-width: 72px; padding: 6px 14px; border-radius: var(--dsw-radius-md, 8px);
  border: 1px solid var(--dsw-alias-border-l2); font: inherit; line-height: 22px; white-space: normal;
  background: transparent; color: var(--dsw-alias-label-primary); cursor: pointer;
}
.dsh-pa-actions .dsh-pa-danger { border-color: transparent; color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, currentColor 10%, transparent); font-weight: 500; }
.dsh-pa-actions button:hover:not(:disabled) { background: color-mix(in srgb, currentColor 15%, transparent); }
.dsh-pa-actions button:disabled { opacity: .45; cursor: not-allowed; }
.dsh-pa-dialog :is(input, button):focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dsh-pa-work { display: flex; align-items: flex-start; gap: 9px; margin-top: 16px; padding: 14px 0 2px; border-top: 1px solid var(--dsw-alias-border-l1); cursor: pointer; }
.dsh-pa-work input { flex: none; margin: 4px 0 0; }
.dsh-pa-work .dsh-pa-hint { display: block; margin-top: 2px; }
.dsh-pa-scope { border: 1px solid var(--dsw-alias-border-l1); background: var(--dsw-alias-bg-layer-1); border-radius: 8px; padding: 12px; margin: 14px 0; }
.dsh-pa-scope code { display: block; white-space: pre-wrap; font-size: 13px; user-select: text; margin-bottom: 4px; }
.dsh-pa-name { display: block; width: 100%; box-sizing: border-box; padding: 8px 10px; margin: 6px 0 4px; font: inherit; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; color: inherit; background: var(--dsw-alias-bg-layer-1); }
@media (max-width: 440px) {
  .dsh-pa-backdrop { padding-inline: 12px; }
  .dsh-pa-actions { flex-direction: column-reverse; padding: 16px; }
  .dsh-pa-content { padding: 18px 16px 0; }
}
.dsh-pa-btn { font: inherit; font-size: 13px; }
.dsh-pa-page { height: 100%; overflow: auto; box-sizing: border-box; padding: 28px 24px 40px; }
.dsh-pa-page-inner { max-width: 900px; margin: 0 auto; }
.dsh-pa-page-title { margin: 0 0 6px; font-size: 20px; font-weight: 600; line-height: 28px; }
.dsh-pa-page-intro { margin: 0 0 18px; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }
.dsh-pa-toolbar {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
  padding: 12px 14px; border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px 10px 0 0; border-bottom: 0;
  background: var(--dsw-alias-bg-layer-1);
}
.dsh-pa-toolbar-spacer { flex: 1 1 auto; }
.dsh-pa-summary { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dsh-pa-list {
  margin: 0; padding: 0; list-style: none;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 0 0 10px 10px;
  background: var(--dsw-alias-bg-layer-1); overflow: hidden;
}
.dsh-pa-row {
  display: grid; grid-template-columns: 24px minmax(0, 1fr) auto auto 24px;
  align-items: center; gap: 12px;
  padding: 10px 14px; border-top: 1px solid var(--dsw-alias-border-l1);
  font-size: 13px;
}
.dsh-pa-row:first-child { border-top: 0; }
.dsh-pa-row:hover { background: var(--dsw-alias-bg-layer-2); }
.dsh-pa-row-main { min-width: 0; }
.dsh-pa-row-title {
  display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-primary);
}
.dsh-pa-row-id {
  display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  color: var(--dsw-alias-label-secondary); font-size: 11px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.dsh-pa-row-meta { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dsh-pa-badge {
  display: inline-flex; align-items: center; height: 18px; padding: 0 7px;
  border-radius: 9px; font-size: 11px; white-space: nowrap;
  border: 1px solid var(--dsw-alias-state-warn-primary);
  color: var(--dsw-alias-state-warn-primary);
}
.dsh-pa-badge-info { border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.dsh-pa-empty { padding: 40px 16px; text-align: center; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.dsh-pa-check { width: 15px; height: 15px; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.dsh-pa-item { border-top: 1px solid var(--dsw-alias-border-l1); }
.dsh-pa-item:first-child { border-top: 0; }
.dsh-pa-item .dsh-pa-row { border-top: 0; }
.dsh-pa-chevron {
  display: inline-flex; align-items: center; justify-content: center;
  width: 24px; height: 24px; padding: 0; border: 0; border-radius: 6px;
  background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer;
}
.dsh-pa-chevron:hover { background: var(--dsw-alias-bg-layer-2); }
.dsh-pa-chevron:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: -2px; }
.dsh-pa-details { padding: 2px 14px 14px 50px; }
.dsh-pa-detail {
  display: grid; grid-template-columns: 96px minmax(0, 1fr);
  gap: 8px 12px; margin: 0; padding: 10px 0 0;
  border-top: 1px dashed var(--dsw-alias-border-l1); font-size: 12px;
}
.dsh-pa-detail dt { color: var(--dsw-alias-label-secondary); }
.dsh-pa-detail dd { margin: 0; min-width: 0; color: var(--dsw-alias-label-primary); }
.dsh-pa-code {
  display: block; overflow-wrap: anywhere;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px; color: var(--dsw-alias-label-secondary);
}
.dsh-pa-file { display: flex; align-items: baseline; flex-wrap: wrap; gap: 8px; }
.dsh-pa-copy {
  flex: 0 0 auto; height: 18px; padding: 0 6px; border-radius: 6px;
  border: 1px solid var(--dsw-alias-border-l2); background: transparent;
  color: var(--dsw-alias-label-secondary); font: inherit; font-size: 11px; cursor: pointer;
}
.dsh-pa-copy:hover { background: var(--dsw-alias-bg-layer-2); }
.dsh-pa-undo { margin-inline-start: 6px; font: inherit; border: 0; background: transparent; color: var(--dsw-alias-brand-primary); cursor: pointer; }
.dsh-pa-history { padding: 6px 10px; margin: 0 0 14px; background: transparent; color: inherit; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; font: inherit; font-size: 13px; cursor: pointer; }
.dsh-pa-history:disabled { opacity: .5; cursor: default; }
.dsh-pa-historyids { max-height: 160px; overflow: auto; user-select: text; }
@media (max-width: 640px) {
  .dsh-pa-page { padding: 16px 10px; }
  .dsh-pa-row { grid-template-columns: 18px minmax(0, 1fr) auto 24px; gap: 6px; padding: 10px 8px; }
  .dsh-pa-row-meta:nth-child(4) { grid-row: 2; grid-column: 2 / -1; white-space: normal; }
  .dsh-pa-details { padding: 2px 10px 12px; }
  .dsh-pa-detail { grid-template-columns: minmax(0, 1fr); gap: 4px; }
}
`

    const MAX_BATCH = 500
    const REQUEST_TIMEOUT_MS = 60000
    let localeService
    const localeId = () => localeService?.getLocale().active ?? 'en'
    const localeSubscribe = (listener) => localeService.subscribe(listener)
    const localeSnapshot = () => localeService.getLocale()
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
      return translate(localeService?.bind(NS), key, vars)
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

    function formatTime(ms) {
      if (typeof ms !== 'number' || ms <= 0) return '—'
      try {
        return new Date(ms).toLocaleString(localeId())
      } catch {
        return '—'
      }
    }

    // One pending request plus a data revision shared by the menu row, the
    // dialog, and the cleanup page.
    const store = { pending: null, version: 0, busy: false, deletionAvailable: undefined }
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
      ['CANCEL_FAILED', 'errCancel'],
    ])
    function describeFailure(result, t) {
      const code = result?.code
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
        return translate(t, 'errIncomplete', { detail: detail || code })
      }
      return translate(t, 'errGeneric', { detail: result?.message || code || 'unknown' })
    }

    const activeRequests = new Set()
    async function postJson(url, body, signal) {
      const controller = new AbortController()
      activeRequests.add(controller)
      let timedOut = false
      const abort = () => controller.abort()
      signal?.addEventListener('abort', abort, { once: true })
      if (signal?.aborted) abort()
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, REQUEST_TIMEOUT_MS)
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
      }, signal)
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
      return row.archived === true && row.live === false && typeof row.logFound === 'boolean' &&
        !row.problem && !row.pending && (!row.resident || data?.deferAvailable === true)
    }

    function stateLabel(row) {
      if (row.problem) return copy('problem')
      if (row.pending) return copy(row.pendingRemoval ? 'removePending' : row.pendingWorkspace ? 'workPending' : 'pending')
      if (row.live) return row.activity?.map(kind => copy(kind)).join(' · ') || copy('live')
      return row.resident ? copy('resident') : copy('inactive')
    }

    async function prepareMenu(id, title) {
      const request = { ids: [id], title, preparing: true }
      setPending(request)
      if (store.pending !== request) return
      const data = await requestScan()
      if (store.pending !== request) return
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

    async function prepareHistory() {
      const request = { ids: [], history: true, preparing: true }
      setPending(request)
      if (store.pending !== request) return
      const plan = await postJson(ROUTE_HISTORY, { action: 'preview' })
      if (store.pending !== request) return
      let blocked
      if (!plan.ok || !Array.isArray(plan.rows)) blocked = copy('historyError')
      else if (!plan.token) blocked = `${copy('historyNone')} ${copy('historyBody', {
        count: 0, cache: 0, pins: 0, links: 0, skipped: plan.skipped })} ${searchStatus(plan.search)}`
      store.pending = { ...request, plan, preparing: false, blocked }
      emit()
    }

    /** Clipboard write with a silent failure: the paths stay selectable anyway. */
    async function copyText(value) {
      try {
        await navigator.clipboard.writeText(value)
        return true
      } catch {
        return false
      }
    }

    function CopyButton(props) {
      const [done, setDone] = React.useState(false)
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
          onClick: async () => {
            const copied = await copyText(String(props.value))
            if (!copied || !mountedRef.current) return
            setDone(true)
            clearTimeout(timerRef.current)
            timerRef.current = setTimeout(() => setDone(false), 1200)
          },
        },
        done ? copy('copied') : copy('copy'),
      )
    }

    /** Session menu row: visible only on a Session the archive set contains. */
    function PurgeMenuItem(props) {
      const { sessionId, displayTitle, useWorkspaces, useMenuOpenState, t } = props
      const archived =
        typeof useWorkspaces === 'function'
          ? useWorkspaces(
              (snapshot) =>
                Array.isArray(snapshot?.archivedSessionIds) &&
                snapshot.archivedSessionIds.includes(sessionId),
            )
          : false
      const menuState = typeof useMenuOpenState === 'function' ? useMenuOpenState() : undefined
      const closeMenu = menuState?.[1]

      if (archived !== true) return null

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style' }, CSS),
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
          translate(t, 'menuItem'),
        ),
      )
    }

    /** Frame-wide confirmation dialog shared by the menu row and the page. */
    function PurgeDialog(props) {
      const { t } = props
      const request = usePending()
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)
      const cancelRef = React.useRef(null)
      const dialogRef = React.useRef(null)
      const controllerRef = React.useRef(null)
      const [progress, setProgress] = React.useState(null)
      const [work, setWork] = React.useState(null)
      const [typedName, setTypedName] = React.useState('')
      const nameRef = React.useRef(null)
      useLocale()

      React.useEffect(() => {
        if (request === null) return undefined
        setError(null)
        setProgress(null)
        setWork(null)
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
            const buttons = [...dialog.querySelectorAll('button:not(:disabled), input:not(:disabled), [tabindex="0"]')]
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
        if (work?.preview) nameRef.current?.focus()
      }, [work?.preview])

      if (request === null) return null

      const previous = progress?.request === request ? progress : null
      const ids = previous?.retry ?? request.ids
      const count = ids.length
      const many = count > 1
      const rows = (request.rows ?? []).filter(row => ids.includes(row.sessionId))
      const later = rows.filter(row => row.resident).length
      const missing = rows.filter(row => row.logFound === false).length
      const singleTitle = rows[0]?.title || request.title || ids[0] || translate(t, 'untitled')
      const blocked = request.preparing || request.blocked
      const singleWorkspace = !blocked && !previous && request.ids.length === 1 && rows[0]?.logFound === true &&
        rows[0].inWorkspaces === 1 && Boolean(rows[0].header?.cwd)
      const canClear = singleWorkspace && rows[0].workspaceMemberCount === 1
      const clearWork = canClear && work?.request === request
      const removeWorkspace = clearWork && work.removeWorkspace === true
      const scope = removeWorkspace ? { removeWorkspace: true } : {}
      const preview = clearWork ? work.preview : null
      const reviewing = clearWork && !preview
      const switchWork = (enabled, removeWorkspace = false) => {
        if (store.busy) return
        setWork(enabled ? { request, removeWorkspace } : null)
        setTypedName('')
        setError(null)
      }
      const close = () => {
        if (store.busy) return
        setPending(null)
      }

      const confirm = async () => {
        if (store.busy || blocked || store.pending !== request || (preview && typedName !== preview.name)) return
        store.busy = true
        setBusy(true)
        setError(null)
        const controller = new AbortController()
        controllerRef.current = controller
        if (request.history) {
          const outcome = await postJson(ROUTE_HISTORY, { action: 'clean', token: request.plan.token }, controller.signal)
          if (controller.signal.aborted || store.pending !== request) return
          store.busy = false
          setBusy(false)
          const message = outcome.ok ? `${copy('historyDone', outcome)} ${searchStatus(outcome.search)}`
            : copy(outcome.code === 'HISTORY_EXPIRED' ? 'historyExpired' : 'historyError')
          store.pending = { ids: [], history: true, returnFocus: request.returnFocus, blocked: message }
          bumpVersion()
          return
        }
        if (reviewing) {
          const plan = await postJson(ROUTE_PREVIEW, { sessionId: ids[0], restart: later === 1, ...scope }, controller.signal)
          if (controller.signal.aborted || store.pending !== request) return
          store.busy = false
          setBusy(false)
          if (!plan.ok || !plan.token || !plan.preview?.name || !plan.preview.path ||
              (plan.preview.removeWorkspace === true) !== removeWorkspace) {
            setError(describeFailure(plan.ok ? { code: 'WORKSPACE_UNVERIFIED' } : plan, t))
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
        const syncIssue = outcome.search === 'failed' || outcome.search === 'unavailable'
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
            store.pending = { ...request, blocked: summary }
          } else setPending(null)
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
      const title = request.history ? copy('historyTitle') : blocked ? translate(t, 'panelLabel') : preview ? translate(t, removeWorkspace ? 'removeTitle' : 'workTitle') : many
        ? translate(t, 'titleMany', { count })
        : translate(t, 'title')
      let body
      if (request.preparing) body = translate(t, request.history ? 'historyChecking' : 'loading')
      else if (request.blocked) body = request.blocked
      else if (history) body = copy('historyBody', { count: history.rows.length, skipped: history.skipped,
        cache: history.rows.filter(row => row.cache).length, pins: history.rows.filter(row => row.pin).length,
        links: history.rows.reduce((sum, row) => sum + row.workspaces, 0) })
      else if (preview && removeWorkspace) body = translate(t, later ? 'removeLater' : 'removeNow')
      else if (preview) body = translate(t, later ? 'workLater' : 'workNow')
      else if (many && missing > 0 && missing < count) {
        body = translate(t, 'mixedBody', { now: count - later - missing, later, missing })
      }
      else if (rows.length && rows.every(row => row.logFound === false)) {
        body = many
          ? translate(t, 'bodyManyDangling', { count })
          : translate(t, 'bodyDangling', { title: singleTitle })
      } else {
        body = many
          ? translate(t, 'bodyMany', { count })
          : translate(t, 'body', { title: singleTitle })
      }

      const action = history ? (busy ? 'historyBusy' : history.rows.length ? 'historyRun' : 'historyIndex')
        : busy ? (reviewing ? 'workChecking' : 'working')
        : preview && removeWorkspace ? (later ? 'removeDefer' : 'removeConfirm')
        : preview ? (later ? 'workDefer' : 'workConfirm')
        : reviewing ? 'workReview'
        : later > 0 ? (later === count ? 'restartConfirm' : 'mixedConfirm')
        : many ? 'confirmMany' : 'confirm'

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style' }, CSS),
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
              'aria-busy': busy,
              'aria-modal': 'true',
              'aria-labelledby': 'dsh-pa-dialog-title',
              'aria-describedby': 'dsh-pa-dialog-description',
            },
            h('div', { className: 'dsh-pa-content' },
              h('h2', { className: 'dsh-pa-title', id: 'dsh-pa-dialog-title' }, title),
              h('p', { className: 'dsh-pa-body', id: 'dsh-pa-dialog-description', 'aria-live': 'polite' }, body),
              !blocked && !preview && later > 0 ? h('p', { className: 'dsh-pa-notice' },
                translate(t, missing ? 'pendingHint' : 'restartPlan', { now: count - later, later })) : null,
              blocked || preview ? null : h('p', { className: 'dsh-pa-hint' }, translate(t, history ? 'historyHint' : 'hint')),
              history ? h(React.Fragment, null,
                h('p', { className: 'dsh-pa-notice' }, searchStatus(history.search)),
                history.more ? h('p', { className: 'dsh-pa-hint' }, copy('historyMore')) : null,
                history.rows.length ? h('details', null, h('summary', { tabIndex: 0 }, copy('historyIds')),
                  h('div', { className: 'dsh-pa-historyids' }, history.rows.map(row =>
                    h('code', { className: 'dsh-pa-code', key: row.id }, row.id)))) : null,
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
              preview ? h(React.Fragment, null,
                h('div', { className: 'dsh-pa-scope' },
                  h('code', { dir: 'ltr' }, preview.path),
                  h('span', { className: 'dsh-pa-hint' }, translate(t, 'workScope', {
                    files: preview.files, dirs: preview.directories, size: preview.bytes ? formatBytes(preview.bytes) : '0 B',
                  })),
                ),
                preview.git ? h('p', { role: 'alert', className: 'dsh-pa-error' }, translate(t, 'workGit')) : null,
                h('label', null, translate(t, 'workType', { name: preview.name }),
                  h('input', { type: 'text', className: 'dsh-pa-name', ref: nameRef, autoComplete: 'off',
                    spellCheck: false, disabled: busy, value: typedName, onChange: event => setTypedName(event.target.value) })),
              ) : null,
              !blocked && previous ? h('p', { className: 'dsh-pa-notice', role: 'status' }, previous.summary) : null,
              busy || request.preparing ? h('progress', { 'aria-label': translate(t, busy ? action : 'loading') }) : null,
              error === null ? null : h('p', { className: 'dsh-pa-error', role: 'alert' }, error),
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
                  onClick: preview ? () => switchWork(true, removeWorkspace) : close,
                },
                translate(t, request.blocked ? 'close' : preview ? 'workBack' : 'cancel'),
              ),
              blocked ? null : h(
                'button',
                {
                  type: 'button',
                  className: reviewing ? undefined : 'dsh-pa-danger',
                  disabled: busy || Boolean(preview && typedName !== preview.name),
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
    function PurgePage() {
      useLocale()
      const pending = usePending()
      const version = useVersion()
      const [data, setData] = React.useState(null)
      const [loading, setLoading] = React.useState(true)
      const [error, setError] = React.useState(null)
      const [selected, setSelected] = React.useState(() => new Set())
      const [expanded, setExpanded] = React.useState(() => new Set())
      const [reloadToken, setReloadToken] = React.useState(0)
      const [undoing, setUndoing] = React.useState(false)
      const [undoError, setUndoError] = React.useState(false)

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
          const available = new Set(entries.filter(entry => selectableRow(entry, payload)).map(entry => entry.sessionId))
          setSelected(previous => new Set([...previous].filter(id => available.has(id))))
        })
        return () => {
          cancelled = true
          controller.abort()
        }
      }, [version, reloadToken])

      const entries = data?.entries ?? []
      const eligible = entries.filter(entry => selectableRow(entry, data))
      const dangling = eligible.filter(entry => entry.logFound === false).slice(0, MAX_BATCH)
      const selectable = eligible.slice(0, MAX_BATCH)
      const allSelected = selectable.length > 0 && selectable.every((entry) => selected.has(entry.sessionId))
      const locked = loading || undoing || error !== null || pending !== null || data?.deletionAvailable !== true

      const undo = async (id) => {
        if (undoing) return
        setUndoing(true)
        const outcome = await postJson(ROUTE_CANCEL, { sessionId: id })
        setUndoError(outcome.ok !== true)
        setUndoing(false)
        setReloadToken(value => value + 1)
      }

      const toggle = (sessionId) => {
        if (locked || !eligible.some((entry) => entry.sessionId === sessionId)) return
        setSelected((previous) => {
          const next = new Set(previous)
          if (next.has(sessionId)) next.delete(sessionId)
          else if (next.size < MAX_BATCH) next.add(sessionId)
          return next
        })
      }

      const openDialog = (ids) => {
        if (locked) return
        ids = [...new Set(ids)].filter((id) => eligible.some((entry) => entry.sessionId === id)).slice(0, MAX_BATCH)
        if (ids.length === 0) return
        setPending({ ids, rows: eligible.filter(row => ids.includes(row.sessionId)) })
      }

      const toolbar = h(
        'div',
        { className: 'dsh-pa-toolbar' },
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-pa-btn',
            style: {
              height: 28,
              padding: '0 12px',
              borderRadius: 8,
              cursor: 'pointer',
              border: '1px solid var(--dsw-alias-border-l2)',
              background: 'transparent',
              color: 'var(--dsw-alias-label-primary)',
            },
            onClick: () => { setUndoError(false); setReloadToken(value => value + 1) },
            disabled: loading,
          },
          copy('refresh'),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-pa-btn',
            style: {
              height: 28,
              padding: '0 12px',
              borderRadius: 8,
              cursor: entries.length === 0 ? 'default' : 'pointer',
              border: '1px solid var(--dsw-alias-border-l2)',
              background: 'transparent',
              color: 'var(--dsw-alias-label-primary)',
              opacity: entries.length === 0 ? 0.5 : 1,
            },
            disabled: locked || eligible.length === 0,
            onClick: () =>
              setSelected(allSelected ? new Set() : new Set(selectable.map((entry) => entry.sessionId))),
          },
          copy(allSelected ? 'clearSelection' : 'selectAll'),
        ),
        h('div', { className: 'dsh-pa-toolbar-spacer' }),
        h(
          'span',
          { className: 'dsh-pa-summary' },
          copy('summary', {
            archived: data?.archivedCount ?? 0,
            dangling: data?.danglingCount ?? 0,
            size: formatBytes(data?.totalBytes ?? 0),
          }),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-pa-btn',
            style: {
              height: 28,
              padding: '0 12px',
              borderRadius: 8,
              cursor: selected.size === 0 ? 'default' : 'pointer',
              border: '1px solid var(--dsw-alias-state-error-primary)',
              background: 'transparent',
              color: 'var(--dsw-alias-state-error-primary)',
              opacity: selected.size === 0 ? 0.5 : 1,
            },
            disabled: locked || selected.size === 0,
            onClick: () => openDialog([...selected]),
          },
          copy('deleteSelected', { count: selected.size }),
        ),
        h(
          'button',
          {
            type: 'button',
            className: 'dsh-pa-btn',
            style: {
              height: 28,
              padding: '0 12px',
              borderRadius: 8,
              cursor: dangling.length === 0 ? 'default' : 'pointer',
              border: '1px solid var(--dsw-alias-state-warn-primary)',
              background: 'transparent',
              color: 'var(--dsw-alias-state-warn-primary)',
              fontWeight: 600,
              opacity: dangling.length === 0 ? 0.5 : 1,
            },
            disabled: locked || dangling.length === 0,
            onClick: () => openDialog(dangling.map(entry => entry.sessionId)),
          },
          copy('deleteDangling', { count: dangling.length }),
        ),
      )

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
          h('code', { className: 'dsh-pa-code', style: { flex: '1 1 auto' } }, label),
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
          { className: 'dsh-pa-details' },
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
        body = h('div', { className: 'dsh-pa-empty' }, copy('loading'))
      } else if (error && !data) {
        body = null
      } else if (entries.length === 0) {
        body = h('div', { className: 'dsh-pa-empty' }, copy('empty'))
      } else {
        body = h(
          'ul',
          { className: 'dsh-pa-list' },
          entries.map((entry) => {
            const open = expanded.has(entry.sessionId)
            const allowed = selectableRow(entry, data)
            return h(
              'li',
              { className: 'dsh-pa-item', key: entry.sessionId },
              h(
                'div',
                { className: 'dsh-pa-row' },
                h('input', {
                  type: 'checkbox',
                  className: 'dsh-pa-check',
                  checked: allowed && selected.has(entry.sessionId),
                  disabled: locked || !allowed || (!selected.has(entry.sessionId) && selected.size >= MAX_BATCH),
                  onChange: () => toggle(entry.sessionId),
                  'aria-label': entry.title || entry.sessionId,
                }),
                h(
                  'div',
                  { className: 'dsh-pa-row-main' },
                  h(
                    'span',
                    { className: 'dsh-pa-row-title', title: entry.title || entry.sessionId },
                    entry.title || copy('untitled'),
                  ),
                  h('span', { className: 'dsh-pa-row-id' }, entry.sessionId),
                ),
                h(
                  'span',
                  { className: 'dsh-pa-row-meta' },
                  entry.logFound !== false
                    ? formatBytes(entry.sizeBytes)
                    : h(
                        'span',
                        { className: 'dsh-pa-badge', title: copy('badgeDanglingHint') },
                        copy('badgeDangling'),
                      ),
                ),
                h(
                  'span',
                  { className: 'dsh-pa-row-meta' },
                  entry.live || entry.pending || entry.resident || entry.problem
                    ? h('span', { className: 'dsh-pa-badge dsh-pa-badge-info' }, stateLabel(entry))
                    : formatTime(entry.updatedAt),
                  entry.pending ? h('button', {
                    type: 'button', className: 'dsh-pa-undo', disabled: loading || undoing,
                    'aria-label': copy('undoLabel', { title: entry.title || entry.sessionId }),
                    onClick: () => undo(entry.sessionId),
                  }, copy('undo')) : null,
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dsh-pa-chevron',
                    'aria-expanded': open,
                    'aria-label': copy('details'),
                    title: copy('details'),
                    onClick: () => toggleExpanded(entry.sessionId),
                  },
                  h(
                    'svg',
                    {
                      width: 14,
                      height: 14,
                      viewBox: '0 0 24 24',
                      fill: 'none',
                      stroke: 'currentColor',
                      strokeWidth: 2,
                      strokeLinecap: 'round',
                      strokeLinejoin: 'round',
                      'aria-hidden': true,
                      style: { transform: open ? 'rotate(90deg)' : 'none', transition: 'transform 120ms' },
                    },
                    h('path', { d: 'M9 6l6 6-6 6' }),
                  ),
                ),
              ),
              entry.deferredFailure ? h('div', { className: 'dsh-pa-details dsh-pa-error' },
                copy('restartFailed', { detail: describeFailure({ code: entry.deferredFailure }) })) : null,
              open ? detailsOf(entry) : null,
            )
          }),
        )
      }

      return h(
        React.Fragment,
        null,
        h('style', { key: 'style' }, CSS),
        h(
          'div',
          { className: 'dsh-pa-page', key: 'page' },
          h(
            'div',
            { className: 'dsh-pa-page-inner' },
            h('h1', { className: 'dsh-pa-page-title' }, copy('pageTitle')),
            h('p', { className: 'dsh-pa-page-intro' }, copy('pageIntro')),
            h('p', { className: 'dsh-pa-page-intro' }, copy('batchLimit'), ' ', copy('indexHint')),
            h('button', { type: 'button', className: 'dsh-pa-history', disabled: locked, onClick: prepareHistory }, copy('historyScan')),
            entries.some(row => row.pending) ? h('p', { role: 'status', className: 'dsh-pa-notice' }, copy('pendingHint')) : null,
            entries.some(row => row.resident && !row.live && !row.pending) ? h('p', { className: 'dsh-pa-notice' },
              copy(data.deferAvailable ? 'restartHint' : 'errDefer')) : null,
            undoError ? h('p', { role: 'alert', className: 'dsh-pa-error' }, copy('errCancel')) : null,
            loading ? h('progress', { 'aria-label': copy('loading') }) : null,
            data?.deletionAvailable === false
              ? h('p', { className: 'dsh-pa-error', role: 'status' }, copy('errUnsafeDelete'))
              : null,
            error === null ? null : h('p', { className: 'dsh-pa-error', role: 'alert' }, error),
            toolbar,
            body,
          ),
        ),
      )
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        localeService = ctx.locale
        ctx.effect(() => () => {
          for (const controller of activeRequests) controller.abort()
          store.pending = null
          store.busy = false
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
              label: () => {
                const id = localeId()
                return id.startsWith('zh') ? DICT.zh.panelLabel : DICT.en.panelLabel
              },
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
