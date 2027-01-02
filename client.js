/**
 * dsh-better-sessions — browser half.
 *
 * Mobile-first session manager for DSH 0.4: daily grouping, pins, tags, notes,
 * native full-text search, Markdown export, batch archive/delete, and fast
 * two-tap inline permanent deletion.
 *
 * Design notes:
 *  - No `@deepseek-ai/dsh-client-ui-primitives` import. The whole surface is
 *    plain React plus one package-owned <style> element, so a renamed or
 *    removed primitive export cannot break this entry.
 *  - Single-session delete previews on the first tap and arms inline inside
 *    the action menu with a short anti-double-tap cooldown and auto-disarm
 *    timer, unifying normal, sub-session, and active-work flows without a modal.
 *  - Batch deletion keeps an explicit preview-backed confirmation sheet.
 *
 * @module dsh-better-sessions/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-better-sessions',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'better-sessions'
    const ROUTE = '/api/better-sessions'
    const PREFIX = 'dsbs'

    const MESSAGES = {
      en: {
        'menu.delete': 'Delete',
        'dialog.removes': 'Removes: the conversation log, its subagent and side-chat descendants, projection cache, workspace membership, pin/archive state, scheduled reminders bound to this session, and its spill files. Files created in your workspace, shared attachments, and independent forked sessions are kept.',
        'dialog.ack': 'I understand this cannot be undone',
        'dialog.stop': 'Stop its running work, then delete',
        'dialog.cancel': 'Cancel',
        'inline.checking': 'Checking…',
        'inline.tapAgain': 'Tap again to delete',
        'inline.stopAndDelete': 'Stop & delete',
        'inline.stopsActive': 'Stops running work',
        'inline.includesDescendants': '+{count} sub-session(s)',
        'inline.stopsActiveAndDescendants': 'Stops running work · +{count} sub-session(s)',
        'inline.deleting': 'Deleting…',
        'inline.batchTapAgain': 'Tap again to delete ({count})',
        'inline.batchStopAndDelete': 'Stop & delete ({count})',
        'inline.batchStopsActive': 'Stops {count} active',
        'inline.batchStopsActiveAndDescendants': 'Stops {active} active · +{descendants} sub-session(s)',
        'error.SESSION_LOADED': 'DSH still holds this session. Retry to release and delete it.',
        'error.SESSION_RELEASE_FAILED': 'The session could not be released. Close its tab and retry, or restart DSH.',
        'error.SESSION_RELEASE_TIMEOUT': 'The session did not release its live holders in time. Retry once it settles.',
        'error.SESSION_BUSY': 'This session is open in another writer. Close it and retry.',
        'error.SESSION_ACTIVE': 'This session has work in progress. Tap “Stop & delete” to stop and remove it.',
        'error.SESSION_STILL_ACTIVE': 'Work did not stop in time. Retry once it settles.',
        'error.ACTIVITY_CHECK_FAILED': 'Could not verify whether this session has running work. Nothing was changed.',
        'error.SESSION_PENDING': 'This session still has unmaterialized content. Retry shortly.',
        'error.SESSION_NOT_FOUND': 'No session record was found; it may already be gone.',
        'error.SUBAGENT_DELETE_FORBIDDEN': 'A subagent session can only be deleted together with its parent session.',
        'error.DELETE_UNSUPPORTED': 'This DSH storage backend does not support permanent session deletion.',
        'error.DELETE_IN_PROGRESS': 'This session is already being deleted.',
        'error.SESSION_LIST_FAILED': 'The stored session list could not be read. Nothing was changed.',
        'error.HTTP_404': 'The Better Sessions host service is not loaded yet. Restart DSH once to finish activating this plugin.',
        'error.META_CONFLICT': 'Session metadata was updated on another device.',
        'error.META_READ_FAILED': 'Could not read session metadata file; write aborted to prevent data loss.',
        'error.PIN_SYNC_FAILED': 'DSH declined updating the pin state for this session.',
        'toast.deleted': 'Session permanently deleted',
        'toast.cleaned': 'Leftover session records cleared',
        'toast.partial': 'Deleted, but some session data could not be removed. See the host log.',
        'settings.title': 'Display language',
        'settings.desc': 'Language for the Sessions panel, menus, dialogs, and notifications.',
        'settings.auto': 'Auto (DSH)',
        'settings.saved': 'Language saved',
        'settings.saveFailed': 'Could not save language: {message}',
        'settings.sidebarTitle': 'Left sidebar view',
        'settings.sidebarDesc': 'Optionally replace the default left sidebar with the Daily view. You can switch back at any time.',
        'settings.sidebarNative': 'Native (DSH default)',
        'settings.sidebarDaily': 'Daily view',
        'settings.sidebarSaved': 'Left sidebar updated',
        'settings.sidebarSaveFailed': 'Could not update sidebar: {message}',
        'settings.aboutTitle': 'About this plugin',
        'settings.useLabel': 'How to use',
        'settings.use': 'Open any session’s “…” menu in the sidebar and tap “Delete” twice to permanently remove it. Use “Select” for batch archive or deletion.',
        'settings.removesLabel': 'Removes',
        'settings.removes': 'Conversation log, subagent and side-chat descendants, projection cache, workspace membership, pin/archive state, scheduled reminders bound to the session, and spill files.',
        'settings.keepsLabel': 'Keeps',
        'settings.keeps': 'Files created in your workspace, shared attachments, and independent forked or rewound sessions.',
        'settings.noteLabel': 'Safety',
        'settings.note': 'Permanent deletion cannot be undone. Active sessions display a “Stop & delete” prompt before stopping running work.',
        'menu.deleteAll': 'Delete all sessions…',
        'batch.title': 'Delete all sessions permanently?',
        'batch.count': '{count} sessions in “{name}”',
        'batch.confirm': 'Delete all ({count})',
        'batch.busy': 'Deleting {done} / {total}…',
        'batch.toastDeleted': '{count} sessions permanently deleted',
        'batch.toastPartial': 'Deleted {done} / {total} sessions ({failed} failed)',
        'daily.nav': 'Daily',
        'daily.desc': 'Browse sessions by day, search inside conversations, pin, tag, and export Markdown.',
        'daily.title': 'Sessions',
        'daily.search': 'Search…',
        'daily.filtersTitle': 'Search & filters',
        'daily.scopeHeading': 'Search scope',
        'daily.scope.quick': 'Titles, tags & notes',
        'daily.scope.all': 'Everywhere incl. messages',
        'daily.scope.messages': 'Messages only',
        'daily.filterHeading': 'Filters',
        'daily.filterAll': 'All sessions',
        'daily.clearFilters': 'Clear search & filters',
        'daily.searching': 'Searching content…',
        'daily.indexing': 'Updating DSH search index…',
        'daily.searchUnavailable': 'DSH native message search is disabled; showing title, tag and note matches only.',
        'daily.searchMore': 'Showing top matches; refine your query for more.',
        'daily.searchIncomplete': 'Search index is still updating; results may be incomplete.',
        'daily.searchFailed': 'Content search failed: {message}',
        'daily.pinned': 'Pinned',
        'daily.pinnedBadge': 'Pinned',
        'daily.today': 'Today',
        'daily.yesterday': 'Yesterday',
        'daily.empty': 'No sessions found',
        'daily.untitled': 'Untitled',
        'daily.select': 'Select',
        'daily.selectedCount': '{count} selected',
        'daily.selectAll': 'Select all',
        'daily.deselectAll': 'Clear selection',
        'daily.cancel': 'Cancel',
        'daily.close': 'Close',
        'daily.delete': 'Delete',
        'daily.confirmDeleteTitle': 'Delete {count} sessions permanently?',
        'daily.confirmDeleteNote': 'This permanently removes the selected sessions from disk and cannot be undone.',
        'daily.confirmDescendants': '{count} session(s) and {descendants} linked sub-session(s) will be permanently deleted.',
        'daily.confirmDeleteAction': 'Delete permanently ({count})',
        'daily.confirmListChanged': 'Some selected sessions are no longer in the list. Only the sessions shown below will be deleted.',
        'daily.confirmActiveWarn': '{count} selected session(s) have active work. Confirm stopping them before deleting.',
        'daily.deleting': 'Deleting…',
        'daily.more': 'Actions',
        'daily.pin': 'Pin',
        'daily.unpin': 'Unpin',
        'daily.editMeta': 'Tags & note',
        'daily.tagsLabel': 'Tags (comma-separated)',
        'daily.tagsPlaceholder': 'docker, bug, idea',
        'daily.noteLabel': 'Short note',
        'daily.notePlaceholder': 'Optional short note…',
        'daily.save': 'Save',
        'daily.metaConflict': 'Updated on another device. Reload before saving.',
        'daily.reloadLatest': 'Reload',
        'daily.exportMd': 'Export Markdown',
        'daily.exportDone': 'Markdown exported',
        'daily.exportFailed': 'Export failed: {message}',
        'daily.metaSaved': 'Saved',
        'daily.status.approval': 'Approval',
        'daily.status.question': 'Input',
        'daily.status.planReview': 'Plan',
        'daily.status.running': 'Running',
        'daily.status.subagents': '+{count}',
        'daily.status.completed': 'Done',
        'daily.rename': 'Rename',
        'daily.renameTitle': 'Rename session',
        'daily.renamePlaceholder': 'Session name…',
        'daily.renamed': 'Session renamed',
        'daily.markUnread': 'Mark as unread',
        'daily.markRead': 'Mark as read',
        'daily.markFailed': 'Could not update read state. Try again.',
        'daily.fork': 'Fork session',
        'daily.forked': 'Session forked',
        'daily.forkRequiresOpen': 'Open this session once before forking.',
        'daily.forkUnavailable': 'Fork is unavailable for this session.',
        'daily.forkFailed': 'Fork failed: {message}',
        'daily.copyId': 'Copy Session ID',
        'daily.idCopied': 'Session ID copied',
        'daily.idCopyFailed': 'Could not copy Session ID',
        'daily.archive': 'Archive session',
        'daily.unarchive': 'Unarchive session',
        'daily.archived': 'Session archived',
        'daily.unarchived': 'Session restored from archive',
        'daily.archiveFailed': 'Archive failed: {message}',
        'daily.archivedFilter': 'Archived',
        'daily.archivedNotOpenable': 'Archived sessions cannot be opened. Unarchive it first.',
        'daily.confirmArchiveTitle': 'Stop and archive this session?',
        'daily.confirmArchiveNote': '“{title}” still has work in progress. Archiving stops it first; you can restore it later from the Archived filter.',
        'daily.confirmArchiveAction': 'Stop and archive',
        'daily.activeFilter': 'Active & unread',
        'daily.undo': 'Undo',
        'daily.archiveShort': 'Archive',
        'daily.unarchiveShort': 'Restore',
        'daily.batchArchived': '{count} session(s) archived',
        'daily.batchArchivePartial': 'Archived {done} / {total} sessions ({failed} failed)',
        'daily.batchUnarchived': '{count} session(s) restored',
        'daily.batchUnarchivePartial': 'Restored {done} / {total} sessions ({failed} failed)',
        'daily.previewLoading': 'Checking linked sub-sessions…',
        'daily.previewFailed': 'Could not inspect selected sessions: {message}',
        'daily.retry': 'Retry',
      },
      zh: {
        'menu.delete': '删除',
        'dialog.removes': '将删除：会话日志、其子代理与侧边对话、投影缓存、工作区归属、置顶/归档状态、绑定到该会话的定时提醒及其溢出文件。工作区里生成的文件、共享附件以及独立的分支会话会保留。',
        'dialog.ack': '我已了解此操作不可恢复',
        'dialog.stop': '先停止其正在运行的工作，再删除',
        'dialog.cancel': '取消',
        'inline.checking': '正在检查…',
        'inline.tapAgain': '再次点击以删除',
        'inline.stopAndDelete': '停止并删除',
        'inline.stopsActive': '将先停止运行中任务',
        'inline.includesDescendants': '+{count} 个关联子会话',
        'inline.stopsActiveAndDescendants': '停止运行中任务 · +{count} 个子会话',
        'inline.deleting': '正在删除…',
        'inline.batchTapAgain': '再次点击以删除 ({count})',
        'inline.batchStopAndDelete': '停止并删除 ({count})',
        'inline.batchStopsActive': '将先停止 {count} 个运行中会话',
        'inline.batchStopsActiveAndDescendants': '停止 {active} 个运行中 · +{descendants} 个子会话',
        'error.SESSION_LOADED': 'DSH 仍持有该会话，请重试以释放并删除。',
        'error.SESSION_RELEASE_FAILED': '无法释放该会话。请关闭其标签页后重试，或重启 DSH。',
        'error.SESSION_RELEASE_TIMEOUT': '会话未能在限定时间内释放持有者，请稍后重试。',
        'error.SESSION_BUSY': '该会话正被其他写入方占用，请关闭后重试。',
        'error.SESSION_ACTIVE': '该会话仍有正在运行的工作，请再次点击「停止并删除」确认。',
        'error.SESSION_STILL_ACTIVE': '工作未在预期时间内停止，请稍后重试。',
        'error.ACTIVITY_CHECK_FAILED': '无法确认该会话是否有正在运行的工作，未做任何更改。',
        'error.SESSION_PENDING': '该会话还有未落盘的内容，请稍后重试。',
        'error.SESSION_NOT_FOUND': '未找到会话记录，可能已被删除。',
        'error.SUBAGENT_DELETE_FORBIDDEN': '子代理会话只能随其父会话一起删除。',
        'error.DELETE_UNSUPPORTED': '当前 DSH 存储后端不支持永久删除会话。',
        'error.DELETE_IN_PROGRESS': '该会话正在被删除中。',
        'error.SESSION_LIST_FAILED': '无法读取已存储的会话列表，未做任何更改。',
        'error.HTTP_404': 'Better Sessions 的宿主服务尚未加载。请重启一次 DSH 以完成启用。',
        'error.META_CONFLICT': '该会话的元数据已在其他设备上更新。',
        'error.META_READ_FAILED': '无法读取会话元数据文件；已中止写入以防数据丢失。',
        'error.PIN_SYNC_FAILED': 'DSH 拒绝更新该会话的固定状态。',
        'toast.deleted': '已彻底删除会话',
        'toast.cleaned': '已清理残留的会话记录',
        'toast.partial': '已删除，但部分会话数据未能移除，详情见宿主日志。',
        'settings.title': '显示语言',
        'settings.desc': '用于会话面板、菜单、弹窗和通知的显示语言。',
        'settings.auto': '自动（跟随 DSH）',
        'settings.saved': '语言已保存',
        'settings.saveFailed': '无法保存语言：{message}',
        'settings.sidebarTitle': '左侧边栏视图',
        'settings.sidebarDesc': '可选将默认左侧边栏替换为按日视图，随时可以切回原生视图。',
        'settings.sidebarNative': '原生（DSH 默认）',
        'settings.sidebarDaily': '按日视图',
        'settings.sidebarSaved': '左侧边栏已更新',
        'settings.sidebarSaveFailed': '无法更新侧边栏：{message}',
        'settings.aboutTitle': '插件说明',
        'settings.useLabel': '使用方法',
        'settings.use': '在侧边栏中打开任意会话的「…」菜单并连续点击两次「删除」即可永久删除；点击「选择」可批量归档或删除。',
        'settings.removesLabel': '会删除',
        'settings.removes': '会话日志、子代理与侧边对话、投影缓存、工作区归属、置顶/归档状态、绑定的定时提醒和溢出文件。',
        'settings.keepsLabel': '会保留',
        'settings.keeps': '会话在工作区里生成的文件、共享附件，以及独立的分支（fork）或回溯会话。',
        'settings.noteLabel': '安全提示',
        'settings.note': '永久删除不可撤销。正在运行的会话会先显示「停止并删除」二次确认。',
        'menu.deleteAll': '彻底删除所有会话…',
        'batch.title': '彻底删除所有会话？',
        'batch.count': '「{name}」中的 {count} 个会话',
        'batch.confirm': '全部彻底删除 ({count})',
        'batch.busy': '正在删除 {done} / {total}…',
        'batch.toastDeleted': '已彻底删除 {count} 个会话',
        'batch.toastPartial': '已删除 {done} / {total} 个会话（{failed} 个失败）',
        'daily.nav': '按日',
        'daily.desc': '按日期浏览会话、搜索对话正文、固定、打标签与导出 Markdown。',
        'daily.title': '会话',
        'daily.search': '搜索…',
        'daily.filtersTitle': '搜索与筛选',
        'daily.scopeHeading': '搜索范围',
        'daily.scope.quick': '标题、标签和备注',
        'daily.scope.all': '全部（含对话正文）',
        'daily.scope.messages': '仅对话正文',
        'daily.filterHeading': '筛选',
        'daily.filterAll': '全部会话',
        'daily.clearFilters': '清除搜索和筛选',
        'daily.searching': '正在搜索正文…',
        'daily.indexing': '正在更新 DSH 搜索索引…',
        'daily.searchUnavailable': 'DSH 原生全文搜索未启用，当前仅匹配标题、标签与备注。',
        'daily.searchMore': '仅显示前部分匹配结果，请缩小关键词范围。',
        'daily.searchIncomplete': '搜索索引仍在更新中，当前结果可能不完整。',
        'daily.searchFailed': '正文搜索失败：{message}',
        'daily.pinned': '已固定',
        'daily.pinnedBadge': '已固定',
        'daily.today': '今天',
        'daily.yesterday': '昨天',
        'daily.empty': '未找到会话',
        'daily.untitled': '未命名',
        'daily.select': '选择',
        'daily.selectedCount': '已选 {count} 项',
        'daily.selectAll': '全选',
        'daily.deselectAll': '取消全选',
        'daily.cancel': '取消',
        'daily.close': '关闭',
        'daily.delete': '删除',
        'daily.confirmDeleteTitle': '彻底删除 {count} 个会话？',
        'daily.confirmDeleteNote': '将从磁盘永久删除所选会话，此操作不可撤销。',
        'daily.confirmDescendants': '将彻底删除 {count} 个会话及其关联的 {descendants} 个子会话。',
        'daily.confirmDeleteAction': '彻底删除 ({count})',
        'daily.confirmListChanged': '部分已选会话已不在列表中，仅会删除下方列出的会话。',
        'daily.confirmActiveWarn': '所选会话中有 {count} 个正在运行，请先确认停止后再删除。',
        'daily.deleting': '正在删除…',
        'daily.more': '操作',
        'daily.pin': '固定',
        'daily.unpin': '取消固定',
        'daily.editMeta': '标签与备注',
        'daily.tagsLabel': '标签（逗号分隔）',
        'daily.tagsPlaceholder': 'docker, bug, 想法',
        'daily.noteLabel': '简短备注',
        'daily.notePlaceholder': '可选的简短备注…',
        'daily.save': '保存',
        'daily.metaConflict': '已在其他设备上更新，请先重新加载再保存。',
        'daily.reloadLatest': '重新加载',
        'daily.exportMd': '导出 Markdown',
        'daily.exportDone': '已导出 Markdown',
        'daily.exportFailed': '导出失败：{message}',
        'daily.metaSaved': '已保存',
        'daily.status.approval': '待审批',
        'daily.status.question': '待回答',
        'daily.status.planReview': '待审核',
        'daily.status.running': '运行中',
        'daily.status.subagents': '+{count}',
        'daily.status.completed': '已完成',
        'daily.rename': '重命名',
        'daily.renameTitle': '重命名会话',
        'daily.renamePlaceholder': '会话名称…',
        'daily.renamed': '已重命名会话',
        'daily.markUnread': '标为未读',
        'daily.markRead': '标为已读',
        'daily.markFailed': '未能更新阅读状态，请重试。',
        'daily.fork': '分支会话',
        'daily.forked': '已创建分支会话',
        'daily.forkRequiresOpen': '请先打开一次该会话后再分支。',
        'daily.forkUnavailable': '该会话当前无法分支。',
        'daily.forkFailed': '分支失败：{message}',
        'daily.copyId': '复制会话 ID',
        'daily.idCopied': '已复制会话 ID',
        'daily.idCopyFailed': '复制会话 ID 失败',
        'daily.archive': '归档会话',
        'daily.unarchive': '取消归档',
        'daily.archived': '已归档会话',
        'daily.unarchived': '已从归档恢复会话',
        'daily.archiveFailed': '归档失败：{message}',
        'daily.archivedFilter': '已归档',
        'daily.archivedNotOpenable': '已归档会话无法打开，请先取消归档。',
        'daily.confirmArchiveTitle': '停止并归档此会话？',
        'daily.confirmArchiveNote': '「{title}」仍有正在进行的工作。归档会先停止它，之后可从「已归档」筛选中恢复。',
        'daily.confirmArchiveAction': '停止并归档',
        'daily.activeFilter': '运行中与未读',
        'daily.undo': '撤销',
        'daily.archiveShort': '归档',
        'daily.unarchiveShort': '恢复',
        'daily.batchArchived': '已归档 {count} 个会话',
        'daily.batchArchivePartial': '已归档 {done} / {total} 个会话（{failed} 个失败）',
        'daily.batchUnarchived': '已恢复 {count} 个会话',
        'daily.batchUnarchivePartial': '已恢复 {done} / {total} 个会话（{failed} 个失败）',
        'daily.previewLoading': '正在检查关联子会话…',
        'daily.previewFailed': '无法检查所选会话：{message}',
        'daily.retry': '重试',
      },
      tr: {
        'menu.delete': 'Sil',
        'dialog.removes': 'Silinecekler: konuşma logu, subagent ve yan sohbet alt oturumları, projeksiyon önbelleği, çalışma alanı üyeliği, sabitle/arşiv durumu, bu oturuma bağlı zamanlanmış hatırlatmalar ve taşma dosyaları. Çalışma alanında oluşturulan dosyalar, paylaşılan ekler ve bağımsız fork oturumları korunur.',
        'dialog.ack': 'Bunun geri alınamayacağını anladım',
        'dialog.stop': 'Çalışan işini durdur, sonra sil',
        'dialog.cancel': 'Vazgeç',
        'inline.checking': 'Kontrol ediliyor…',
        'inline.tapAgain': 'Silmek için tekrar dokun',
        'inline.stopAndDelete': 'Durdur ve sil',
        'inline.stopsActive': 'Çalışan iş durdurulur',
        'inline.includesDescendants': '+{count} alt oturum',
        'inline.stopsActiveAndDescendants': 'Çalışan iş durdurulur · +{count} alt oturum',
        'inline.deleting': 'Siliniyor…',
        'inline.batchTapAgain': 'Silmek için tekrar dokun ({count})',
        'inline.batchStopAndDelete': 'Durdur ve sil ({count})',
        'inline.batchStopsActive': '{count} aktif oturum durdurulur',
        'inline.batchStopsActiveAndDescendants': '{active} aktif durdurulur · +{descendants} alt oturum',
        'error.SESSION_LOADED': 'DSH bu oturumu hâlâ tutuyor. Serbest bırakıp silmek için tekrar dene.',
        'error.SESSION_RELEASE_FAILED': 'Oturum serbest bırakılamadı. Sekmesini kapatıp tekrar dene veya DSH’yi yeniden başlat.',
        'error.SESSION_RELEASE_TIMEOUT': 'Oturum zamanında serbest bırakılamadı. Oturduktan sonra tekrar dene.',
        'error.SESSION_BUSY': 'Bu oturum başka bir yazıcı tarafından kullanılıyor. Kapatıp tekrar dene.',
        'error.SESSION_ACTIVE': 'Bu oturumda hâlâ çalışan iş var. Durdurup silmek için “Durdur ve sil”e dokun.',
        'error.SESSION_STILL_ACTIVE': 'İş zamanında durmadı. Oturduktan sonra tekrar dene.',
        'error.ACTIVITY_CHECK_FAILED': 'Bu oturumda çalışan iş olup olmadığı doğrulanamadı. Hiçbir şey değiştirilmedi.',
        'error.SESSION_PENDING': 'Bu oturumun henüz diske yazılmamış içeriği var. Kısa süre sonra tekrar dene.',
        'error.SESSION_NOT_FOUND': 'Oturum kaydı bulunamadı; zaten silinmiş olabilir.',
        'error.SUBAGENT_DELETE_FORBIDDEN': 'Bir alt oturum (subagent) yalnızca üst oturumuyla birlikte silinebilir.',
        'error.DELETE_UNSUPPORTED': 'Bu DSH depolama arka ucu kalıcı oturum silmeyi desteklemiyor.',
        'error.DELETE_IN_PROGRESS': 'Bu oturum zaten siliniyor.',
        'error.SESSION_LIST_FAILED': 'Saklanan oturum listesi okunamadı. Hiçbir şey değiştirilmedi.',
        'error.HTTP_404': 'Better Sessions eklentisinin host tarafı henüz yüklenmedi. Kurulumu tamamlamak için DSH’yi bir kez yeniden başlat.',
        'error.META_CONFLICT': 'Oturum bilgileri başka bir cihazda güncellendi.',
        'error.META_READ_FAILED': 'Oturum metadata dosyası okunamadı; veri kaybını önlemek için yazma iptal edildi.',
        'error.PIN_SYNC_FAILED': 'DSH bu oturumun sabitleme durumunu güncellemeyi reddetti.',
        'toast.deleted': 'Oturum kalıcı olarak silindi',
        'toast.cleaned': 'Kalan oturum kayıtları temizlendi',
        'toast.partial': 'Silindi, ancak bazı oturum verileri kaldırılamadı. Host log’una bak.',
        'settings.title': 'Görüntüleme dili',
        'settings.desc': 'Oturumlar paneli, menüler, onaylar ve bildirimler için kullanılacak dil.',
        'settings.auto': 'Otomatik (DSH)',
        'settings.saved': 'Dil kaydedildi',
        'settings.saveFailed': 'Dil kaydedilemedi: {message}',
        'settings.sidebarTitle': 'Sol kenar çubuğu görünümü',
        'settings.sidebarDesc': 'İsteğe bağlı olarak varsayılan sol kenar çubuğu yerine Günlük görünümü kullan. İstediğin zaman geri dönebilirsin.',
        'settings.sidebarNative': 'Yerel (DSH varsayılanı)',
        'settings.sidebarDaily': 'Günlük görünüm',
        'settings.sidebarSaved': 'Sol kenar çubuğu güncellendi',
        'settings.sidebarSaveFailed': 'Kenar çubuğu güncellenemedi: {message}',
        'settings.aboutTitle': 'Eklenti hakkında',
        'settings.useLabel': 'Nasıl kullanılır',
        'settings.use': 'Kenar çubuğunda herhangi bir oturumun “…” menüsünü açıp “Sil” satırına iki kez dokunarak kalıcı silebilir, “Seç” ile toplu arşiv veya silme yapabilirsin.',
        'settings.removesLabel': 'Silinenler',
        'settings.removes': 'Konuşma logu, subagent ve yan sohbet alt oturumları, projeksiyon önbelleği, çalışma alanı üyeliği, sabitle/arşiv durumu, oturuma bağlı zamanlanmış hatırlatmalar ve taşma dosyaları.',
        'settings.keepsLabel': 'Korunanlar',
        'settings.keeps': 'Çalışma alanında oluşturulan proje dosyaları, paylaşılan ekler ve bağımsız fork / rewind oturumları.',
        'settings.noteLabel': 'Güvenlik',
        'settings.note': 'Kalıcı silme geri alınamaz. Çalışan işi olan oturumlarda durdurmadan önce “Durdur ve sil” uyarısı görünür.',
        'menu.deleteAll': 'Tüm oturumları kalıcı sil…',
        'batch.title': 'Tüm oturumlar kalıcı olarak silinsin mi?',
        'batch.count': '“{name}” içindeki {count} oturum',
        'batch.confirm': 'Tümünü kalıcı sil ({count})',
        'batch.busy': 'Siliniyor {done} / {total}…',
        'batch.toastDeleted': '{count} oturum kalıcı olarak silindi',
        'batch.toastPartial': '{done} / {total} oturum silindi ({failed} başarısız)',
        'daily.nav': 'Günlük',
        'daily.desc': 'Oturumları güne göre gör, mesaj içinde ara, sabitle, etiketle ve .md indir.',
        'daily.title': 'Oturumlar',
        'daily.search': 'Ara…',
        'daily.filtersTitle': 'Arama ve filtreler',
        'daily.scopeHeading': 'Arama kapsamı',
        'daily.scope.quick': 'Başlık, etiket ve not',
        'daily.scope.all': 'Mesajlar dahil her yerde',
        'daily.scope.messages': 'Yalnızca mesajlar',
        'daily.filterHeading': 'Filtreler',
        'daily.filterAll': 'Tüm oturumlar',
        'daily.clearFilters': 'Aramayı ve filtreleri temizle',
        'daily.searching': 'İçerik aranıyor…',
        'daily.indexing': 'DSH arama indeksi güncelleniyor…',
        'daily.searchUnavailable': 'DSH yerel içerik araması kapalı; yalnızca başlık, etiket ve not eşleşmeleri gösteriliyor.',
        'daily.searchMore': 'İlk sonuçlar gösteriliyor; daha fazlası için aramayı daralt.',
        'daily.searchIncomplete': 'Arama indeksi hâlâ güncelleniyor; sonuçlar eksik olabilir.',
        'daily.searchFailed': 'İçerik araması başarısız: {message}',
        'daily.pinned': 'Sabitlenenler',
        'daily.pinnedBadge': 'Sabitlenmiş',
        'daily.today': 'Bugün',
        'daily.yesterday': 'Dün',
        'daily.empty': 'Eşleşen oturum yok',
        'daily.untitled': 'Başlıksız',
        'daily.select': 'Seç',
        'daily.selectedCount': '{count} seçili',
        'daily.selectAll': 'Tümünü seç',
        'daily.deselectAll': 'Seçimi temizle',
        'daily.cancel': 'Vazgeç',
        'daily.close': 'Kapat',
        'daily.delete': 'Sil',
        'daily.confirmDeleteTitle': '{count} oturum kalıcı olarak silinsin mi?',
        'daily.confirmDeleteNote': 'Seçilen oturumlar diskten kalıcı olarak silinir ve geri alınamaz.',
        'daily.confirmDescendants': '{count} oturum ve bunlara bağlı {descendants} alt oturum kalıcı olarak silinecek.',
        'daily.confirmDeleteAction': 'Kalıcı olarak sil ({count})',
        'daily.confirmListChanged': 'Seçili oturumlardan bazıları artık listede değil. Yalnızca aşağıda gösterilen oturumlar silinecek.',
        'daily.confirmActiveWarn': 'Seçili {count} oturumda çalışan işlem var. Silmeden önce durdurmayı onaylayın.',
        'daily.deleting': 'Siliniyor…',
        'daily.more': 'İşlemler',
        'daily.pin': 'Sabitle',
        'daily.unpin': 'Sabitlemeyi kaldır',
        'daily.editMeta': 'Etiket ve not',
        'daily.tagsLabel': 'Etiketler (virgülle ayır)',
        'daily.tagsPlaceholder': 'docker, bug, fikir',
        'daily.noteLabel': 'Kısa not',
        'daily.notePlaceholder': 'İsteğe bağlı kısa not…',
        'daily.save': 'Kaydet',
        'daily.metaConflict': 'Başka bir cihazda güncellendi. Kaydetmeden önce yeniden yükle.',
        'daily.reloadLatest': 'Yeniden yükle',
        'daily.exportMd': 'Markdown indir',
        'daily.exportDone': 'Markdown indirildi',
        'daily.exportFailed': 'Dışa aktarma başarısız: {message}',
        'daily.metaSaved': 'Kaydedildi',
        'daily.status.approval': 'Onay',
        'daily.status.question': 'Soru',
        'daily.status.planReview': 'Plan',
        'daily.status.running': 'Çalışıyor',
        'daily.status.subagents': '+{count}',
        'daily.status.completed': 'Bitti',
        'daily.rename': 'Yeniden adlandır',
        'daily.renameTitle': 'Oturumu yeniden adlandır',
        'daily.renamePlaceholder': 'Oturum adı…',
        'daily.renamed': 'Oturum yeniden adlandırıldı',
        'daily.markUnread': 'Okunmadı olarak işaretle',
        'daily.markRead': 'Okundu olarak işaretle',
        'daily.markFailed': 'Okunma durumu güncellenemedi. Tekrar deneyin.',
        'daily.fork': 'Oturumu çatalla',
        'daily.forked': 'Oturum çatallandı',
        'daily.forkRequiresOpen': 'Çatallamadan önce bu oturumu bir kez açın.',
        'daily.forkUnavailable': 'Bu oturum şu anda çatallanamıyor.',
        'daily.forkFailed': 'Çatallama başarısız: {message}',
        'daily.copyId': 'Oturum kimliğini kopyala',
        'daily.idCopied': 'Oturum kimliği kopyalandı',
        'daily.idCopyFailed': 'Oturum kimliği kopyalanamadı',
        'daily.archive': 'Oturumu arşivle',
        'daily.unarchive': 'Arşivden çıkar',
        'daily.archived': 'Oturum arşivlendi',
        'daily.unarchived': 'Oturum arşivden çıkarıldı',
        'daily.archiveFailed': 'Arşivleme başarısız: {message}',
        'daily.archivedFilter': 'Arşivlenenler',
        'daily.archivedNotOpenable': 'Arşivlenmiş oturumlar açılamaz. Önce arşivden çıkarın.',
        'daily.confirmArchiveTitle': 'Bu oturum durdurulup arşivlensin mi?',
        'daily.confirmArchiveNote': '“{title}” oturumunda hâlâ devam eden iş var. Arşivlemek önce işi durdurur; daha sonra Arşivlenenler filtresinden geri yükleyebilirsiniz.',
        'daily.confirmArchiveAction': 'Durdur ve arşivle',
        'daily.activeFilter': 'Aktif ve okunmamış',
        'daily.undo': 'Geri al',
        'daily.archiveShort': 'Arşivle',
        'daily.unarchiveShort': 'Çıkar',
        'daily.batchArchived': '{count} oturum arşivlendi',
        'daily.batchArchivePartial': '{done} / {total} oturum arşivlendi ({failed} başarısız)',
        'daily.batchUnarchived': '{count} oturum arşivden çıkarıldı',
        'daily.batchUnarchivePartial': '{done} / {total} oturum çıkarıldı ({failed} başarısız)',
        'daily.previewLoading': 'Bağlı alt oturumlar kontrol ediliyor…',
        'daily.previewFailed': 'Seçili oturumlar incelenemedi: {message}',
        'daily.retry': 'Tekrar dene',
      },
    }

    /** Built-in table fallback, used only when the locale seat is absent. */
    let fallbackLocale = 'en'

    /** Persisted language override: `'auto' | 'tr'`. */
    let languageStore = createStore('auto')

    /**
     * Translate one key, preferring an explicit plugin language override over
     * the slot-injected `t` seat (DSH itself only ships English and Chinese).
     * @param {((key: string, params?: Record<string, unknown>) => string) | undefined} seat - injected translator.
     * @param {string} key - message key.
     * @param {Record<string, unknown>} [params] - interpolation values.
     * @returns {string}
     */
    function translate(seat, key, params) {
      const override = languageStore.getSnapshot()
      if (override !== 'auto' && MESSAGES[override]?.[key] !== undefined) {
        return String(MESSAGES[override][key]).replace(/\{(\w+)\}/g, (_match, name) => String(params?.[name] ?? ''))
      }
      if (typeof seat === 'function') {
        try {
          const value = seat(key, params)
          if (typeof value === 'string' && value !== key) return value
        } catch {
          // Fall through to the built-in table.
        }
      }
      const template = MESSAGES[fallbackLocale]?.[key] ?? MESSAGES.en[key] ?? key
      return String(template).replace(/\{(\w+)\}/g, (_match, name) => String(params?.[name] ?? ''))
    }

    /** Minimal observable store; the slot hook contract only needs two methods. */
    function createStore(initial) {
      let value = initial
      const listeners = new Set()
      return {
        getSnapshot: () => value,
        set(next) {
          value = next
          notify()
        },
        /** Re-render subscribers without changing the value. */
        touch: notify,
        subscribe(listener) {
          listeners.add(listener)
          return () => listeners.delete(listener)
        },
      }

      function notify() {
        for (const listener of [...listeners]) {
          try {
            listener()
          } catch {
            // A broken subscriber must not stop the others.
          }
        }
      }
    }

    /** Trash glyph, drawn here so no icon export can disappear. */
    function TrashIcon({ size = 14 }) {
      return h('svg', {
        viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true, style: { flex: 'none' },
      },
      h('path', {
        d: 'M6.4 1.6a.9.9 0 0 0-.9.9v.7H2.9a.8.8 0 0 0 0 1.6h10.2a.8.8 0 0 0 0-1.6h-2.6v-.7a.9.9 0 0 0-.9-.9H6.4Zm.7 1.6h1.8v.7H7.1v-.7Z',
        fill: 'currentColor',
      }),
      h('path', {
        d: 'M3.9 5.9h8.2l-.6 7.1a1.7 1.7 0 0 1-1.7 1.6H6.2a1.7 1.7 0 0 1-1.7-1.6l-.6-7.1Zm2.6 1.7v4.7h1.2V7.6H6.5Zm2.9 0v4.7h1.2V7.6H9.4Z',
        fill: 'currentColor',
      }))
    }

    /** Compact warning triangle glyph for active-session inline delete confirmation. */
    function WarnIcon({ size = 14 }) {
      return h('svg', {
        viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true, style: { flex: 'none' },
      },
      h('path', {
        d: 'M7.15 2.45a.98.98 0 0 1 1.7 0l5.45 9.65A.98.98 0 0 1 13.45 13.6H2.55a.98.98 0 0 1-.85-1.5l5.45-9.65Z',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.5,
        strokeLinejoin: 'round',
      }),
      h('path', { d: 'M8 6.1v3.4', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round' }),
      h('circle', { cx: 8, cy: 11.4, r: 0.85, fill: 'currentColor' }))
    }

    /** Compact X glyph for cancelling an armed inline delete. */
    function CloseMiniIcon({ size = 13 }) {
      return h('svg', {
        viewBox: '0 0 16 16', width: size, height: size, 'aria-hidden': true, style: { flex: 'none' },
      },
      h('path', {
        d: 'M4.2 4.2l7.6 7.6M11.8 4.2l-7.6 7.6',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
      }))
    }

    const CSS = `
.${PREFIX}-item{display:flex;align-items:center;gap:8px;width:100%;min-height:32px;padding:6px 10px;border:0;border-radius:var(--dsw-radius-md,6px);background:transparent;color:var(--dsw-alias-state-error-primary,#e5484d);font:inherit;font-size:13px;line-height:20px;text-align:left;cursor:pointer}
.${PREFIX}-item:hover,.${PREFIX}-item:focus-visible{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));outline:none}
.${PREFIX}-item-label{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}-root{position:fixed;inset:0;z-index:1000;display:flex;align-items:center;justify-content:center;padding:24px;pointer-events:auto}
.${PREFIX}-mask{position:absolute;inset:0;background:var(--dsw-alias-bg-mask-1,rgba(0,0,0,.42));backdrop-filter:var(--dsw-mask-blur,blur(2px))}
.${PREFIX}-dialog{position:relative;z-index:1;box-sizing:border-box;display:flex;flex-direction:column;gap:14px;width:min(460px,100%);max-height:min(78vh,720px);overflow:auto;padding:22px 22px 18px;border-radius:var(--dsw-radius-panel,12px);background:var(--dsw-alias-bg-layer-2,#fff);box-shadow:var(--dsw-elevation-prominent,0 18px 48px rgba(0,0,0,.28));color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-title{margin:0;font-size:16px;line-height:24px;font-weight:600}
.${PREFIX}-lede{margin:0;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-facts{display:flex;flex-direction:column;gap:6px;margin:0;padding:10px 12px;border-radius:var(--dsw-radius-md,6px);background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08))}
.${PREFIX}-fact{display:flex;gap:8px;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-fact b{flex:none;font-weight:500;color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-fact span{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}-warn{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-state-warn-primary,#f5a524)}
.${PREFIX}-note{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-check{display:flex;align-items:flex-start;gap:8px;font-size:13px;line-height:20px;cursor:pointer;user-select:none}
.${PREFIX}-check input{margin:2px 0 0;width:14px;height:14px;accent-color:var(--dsw-alias-state-error-primary,#e5484d);cursor:pointer}
.${PREFIX}-error{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-state-error-primary,#e5484d)}
.${PREFIX}-status{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-footer{display:flex;justify-content:flex-end;gap:8px;padding-top:2px}
.${PREFIX}-btn{box-sizing:border-box;height:34px;padding:0 14px;border:0;border-radius:var(--dsw-radius-md,6px);font:inherit;font-size:13px;line-height:20px;cursor:pointer}
.${PREFIX}-btn:disabled{cursor:not-allowed;opacity:.45}
.${PREFIX}-btn-ghost{border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.4));background:transparent;color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-btn-ghost:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14))}
.${PREFIX}-btn-danger{background:var(--dsw-alias-state-error-primary,#e5484d);color:#fff}
.${PREFIX}-toast{position:fixed;right:20px;bottom:20px;z-index:1001;max-width:360px;padding:10px 14px;border-radius:var(--dsw-radius-md,6px);background:var(--dsw-alias-bg-layer-3,#2a2a2e);color:var(--dsw-alias-label-primary,#fff);font-size:13px;line-height:20px;box-shadow:var(--dsw-elevation-prominent,0 12px 32px rgba(0,0,0,.3));pointer-events:none}
.${PREFIX}-toast-actionable{display:flex;align-items:center;gap:10px;pointer-events:auto}
.${PREFIX}-toast-btn{flex:none;padding:2px 8px;border:0;border-radius:6px;background:rgba(255,255,255,.14);color:inherit;font:inherit;font-size:12.5px;font-weight:600;cursor:pointer;touch-action:manipulation}
.${PREFIX}-toast-btn:hover{background:rgba(255,255,255,.22)}
.${PREFIX}-settings{display:flex;flex-direction:column;gap:8px;padding:12px 14px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08))}
.${PREFIX}-settings-title{margin:0;font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-settings-desc{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-lang-row{display:flex;flex-wrap:wrap;gap:6px;padding-top:2px}
.${PREFIX}-lang-btn{box-sizing:border-box;height:30px;padding:0 12px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.4));border-radius:var(--dsw-radius-md,6px);background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;line-height:18px;cursor:pointer}
.${PREFIX}-lang-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14))}
.${PREFIX}-lang-btn[aria-pressed="true"]{border-color:transparent;background:var(--dsw-alias-interactive-bg-primary,#247bbf);color:var(--dsw-alias-label-on-primary,#fff)}
.${PREFIX}-lang-btn:disabled{cursor:not-allowed;opacity:.5}
.${PREFIX}-settings-sec{display:flex;flex-direction:column;gap:8px;margin-top:6px;padding-top:10px;border-top:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.25))}
.${PREFIX}-about{display:flex;flex-direction:column;gap:6px;margin-top:6px;padding-top:10px;border-top:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.25))}
.${PREFIX}-about-row{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-about-row b{font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-row-date{display:none;flex:0 0 auto;font-size:11px;line-height:14px;color:var(--dsw-alias-label-tertiary,#8e8e93);font-variant-numeric:tabular-nums;white-space:nowrap;padding-left:4px;pointer-events:none}
@media (hover: none), (pointer: coarse){.${PREFIX}-row-date{display:inline}}
.${PREFIX}-daily,.${PREFIX}-sheet,.${PREFIX}-popover{--${PREFIX}-accent:var(--dsw-alias-brand-primary,var(--dsw-alias-interactive-bg-primary,#3b82f6))}
.${PREFIX}-daily{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary,inherit);background:var(--dsw-alias-bg-page,transparent)}
.${PREFIX}-daily svg{flex:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round;fill:none}
.${PREFIX}-daily-top{display:flex;align-items:center;justify-content:space-between;gap:6px;min-height:32px;padding:0 6px 2px 12px;flex:0 0 auto}
.${PREFIX}-daily-top-select{padding:0 6px 2px 8px}
.${PREFIX}-daily-top-actions{display:flex;align-items:center;gap:2px;flex:0 0 auto}
.${PREFIX}-daily-heading{margin:0;font-size:13px;line-height:18px;font-weight:600;color:var(--dsw-alias-label-secondary,#8e8e93);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}-daily-master-btn{display:inline-flex;align-items:center;gap:7px;flex:0 1 auto;min-width:0;min-height:30px;padding:0 6px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12.5px;font-weight:500;font-variant-numeric:tabular-nums;white-space:nowrap;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background .12s ease,color .12s ease,opacity .12s ease}
.${PREFIX}-daily-master-btn:disabled{opacity:.4;cursor:default}
.${PREFIX}-daily-master-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.2)))}
.${PREFIX}-daily-master-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}-daily-action-btn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-primary,inherit);cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background .12s ease,color .12s ease,opacity .12s ease}
.${PREFIX}-daily-action-btn:disabled{opacity:.35;cursor:default}
.${PREFIX}-daily-action-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.2)))}
.${PREFIX}-daily-action-danger{color:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#e5484d))}
.${PREFIX}-daily-action-danger:active:not(:disabled){background:var(--dsw-alias-status-danger-bg,rgba(217,45,32,.18))}
.${PREFIX}-daily-divider{flex:none;width:1px;height:16px;margin:0 3px;background:var(--dsw-alias-border-l3,rgba(128,128,128,.28))}
.${PREFIX}-daily-text-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;min-height:30px;padding:0 8px;border:0;border-radius:7px;background:transparent;color:var(--${PREFIX}-accent);font:inherit;font-size:12px;font-weight:500;white-space:nowrap;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background .12s ease,color .12s ease,opacity .12s ease}
.${PREFIX}-daily-text-btn:disabled{opacity:.4;cursor:default}
.${PREFIX}-daily-text-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.2)))}
.${PREFIX}-daily-text-neutral{color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-daily-text-danger{color:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#d92d20))}
.${PREFIX}-daily-search{display:flex;align-items:center;margin:2px 8px 4px;padding-left:9px;border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.07));color:var(--dsw-alias-label-secondary,#6b6b70);flex:0 0 auto;transition:box-shadow .12s ease}
.${PREFIX}-daily-search:focus-within{box-shadow:0 0 0 1.5px var(--${PREFIX}-accent)}
.${PREFIX}-daily-search-icon{display:inline-flex;align-items:center;justify-content:center;flex:none;color:var(--dsw-alias-label-tertiary,#8e8e93)}
.${PREFIX}-daily-search-input{flex:1 1 auto;min-width:0;width:100%;height:36px;padding:0 6px;border:0;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;outline:none}
.${PREFIX}-daily-search-input::placeholder{color:var(--dsw-alias-label-tertiary,#8e8e93);font-size:13px}
.${PREFIX}-daily-icon-btn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:36px;height:36px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#6b6b70);cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background .12s ease,color .12s ease,opacity .12s ease}
.${PREFIX}-daily-icon-btn:disabled{opacity:.4;cursor:default}
.${PREFIX}-daily-icon-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.2)))}
.${PREFIX}-daily-icon-active{color:var(--${PREFIX}-accent)}
.${PREFIX}-daily-mode{display:flex;align-items:center;flex-wrap:wrap;gap:5px;margin:0 8px 4px;flex:0 0 auto}
.${PREFIX}-daily-mode-chip{display:inline-flex;align-items:center;gap:4px;min-height:26px;padding:0 8px;border:0;border-radius:7px;background:var(--dsw-alias-interactive-bg-selected,rgba(18,102,171,.13));color:var(--${PREFIX}-accent);font:inherit;font-size:11.5px;font-weight:500;cursor:pointer;touch-action:manipulation}
.${PREFIX}-daily-body{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin;padding:0 6px calc(12px + env(safe-area-inset-bottom,0px))}
.${PREFIX}-daily-status{padding:5px 8px;font-size:12px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-daily-err{margin:4px 4px 6px;padding:7px 10px;border-radius:8px;background:var(--dsw-alias-status-danger-bg,rgba(217,45,32,.12));color:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#d92d20));font-size:12px;line-height:17px}
.${PREFIX}-daily-conflict{display:flex;align-items:center;gap:8px;margin-bottom:10px;padding:8px 10px;border-radius:9px;background:rgba(245,165,36,.14);color:var(--dsw-alias-state-warn-primary,#d97706);font-size:12px;line-height:16px}
.${PREFIX}-daily-conflict span{flex:1 1 auto;min-width:0}
.${PREFIX}-daily-empty{padding:30px 12px;text-align:center;font-size:13px;color:var(--dsw-alias-label-secondary,#6b6b70);display:flex;flex-direction:column;align-items:center;gap:6px}
.${PREFIX}-daily-sec{padding-top:1px}
.${PREFIX}-daily-sec + .${PREFIX}-daily-sec{margin-top:4px;padding-top:3px;border-top:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.18))}
.${PREFIX}-daily-sec-btn{display:flex;align-items:center;justify-content:flex-start;gap:6px;width:100%;min-height:28px;padding:0 8px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#8e8e93);font:inherit;font-size:11px;font-weight:500;text-align:left;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background .12s ease,color .12s ease}
.${PREFIX}-daily-sec-btn:disabled{opacity:1;cursor:default}
.${PREFIX}-daily-sec-btn:active:not(:disabled){background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16)))}
.${PREFIX}-daily-sec-num{font-weight:450;color:var(--dsw-alias-label-tertiary,#8e8e93);font-variant-numeric:tabular-nums}
.${PREFIX}-daily-star{color:var(--dsw-alias-state-warn-primary,#d97706);fill:currentColor !important}
.${PREFIX}-daily-arrow{margin-left:auto;transition:transform .14s ease}
.${PREFIX}-daily-sec-btn[aria-expanded="false"] .${PREFIX}-daily-arrow{transform:rotate(-90deg)}
.${PREFIX}-daily-list{display:flex;flex-direction:column;gap:2px}
.${PREFIX}-daily-row{display:flex;align-items:center;position:relative;border-radius:8px;transition:background .12s ease,box-shadow .12s ease}
.${PREFIX}-daily-row:active{background:var(--dsw-alias-interactive-bg-active,var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16)))}
.${PREFIX}-daily-row-active{background:var(--dsw-alias-interactive-bg-selected,rgba(18,102,171,.14))}
.${PREFIX}-daily-row-active::before{content:"";width:3px;height:16px;position:absolute;left:0;top:50%;transform:translateY(-50%);background:var(--${PREFIX}-accent);border-radius:3px;pointer-events:none}
.${PREFIX}-daily-row-selected{background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.13));box-shadow:inset 0 0 0 1px var(--dsw-alias-border-l3,rgba(128,128,128,.22))}
.${PREFIX}-daily-row-selected:active{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.2))}
.${PREFIX}-daily-open{display:flex;align-items:center;justify-content:flex-start;gap:8px;flex:1 1 auto;min-width:0;min-height:32px;padding:4px 6px 4px 10px;border:0;border-radius:8px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.${PREFIX}-daily-row-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.${PREFIX}-daily-row-top{display:flex;align-items:center;gap:6px;min-width:0}
.${PREFIX}-daily-title{flex:1 1 auto;min-width:0;font-size:13px;font-weight:450;line-height:17px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-daily-row-active .${PREFIX}-daily-title{font-weight:550;color:var(--dsw-alias-label-primary,inherit);white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.${PREFIX}-daily-row-selected .${PREFIX}-daily-title{font-weight:550;color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-daily-row-result .${PREFIX}-daily-title{font-weight:550;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.${PREFIX}-daily-time{flex:none;font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary,#8e8e93);font-variant-numeric:tabular-nums}
.${PREFIX}-daily-more-btn{flex:none;display:inline-flex;align-items:center;justify-content:center;width:32px;height:32px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-secondary,#6b6b70);cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:background .12s ease,color .12s ease}
.${PREFIX}-daily-tick{flex:none;width:16px;height:16px;border:1.5px solid var(--dsw-alias-label-tertiary,#8e8e93);border-radius:5px;display:inline-grid;place-items:center;box-sizing:border-box;transition:background .12s ease,border-color .12s ease,color .12s ease}
.${PREFIX}-daily-tick-on{background:var(--dsw-alias-interactive-bg-primary,#1266ab);border-color:var(--dsw-alias-interactive-bg-primary,#1266ab);color:var(--dsw-alias-label-on-primary,#fff)}
.${PREFIX}-daily-tick-mixed{border-color:var(--dsw-alias-label-primary,currentColor);color:var(--dsw-alias-label-primary,currentColor)}
.${PREFIX}-daily-tick svg{stroke-width:2.5}
@keyframes ${PREFIX}-pulse{0%,100%{opacity:1}50%{opacity:.4}}
.${PREFIX}-daily-dot{flex:none;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-status-success-fg,#4ade80)}
.${PREFIX}-daily-dot-pending{background:var(--dsw-alias-state-warn-primary,#f59e0b)}
.${PREFIX}-daily-dot-running{background:var(--${PREFIX}-accent);animation:${PREFIX}-pulse 1.5s ease-in-out infinite}
.${PREFIX}-daily-dot-completed{background:var(--dsw-alias-status-success-fg,#22c55e)}
.${PREFIX}-daily-badge{flex:none;padding:0 5px;border-radius:999px;font-size:10px;line-height:15px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.${PREFIX}-daily-badge-pending{background:rgba(245,158,11,.16);color:var(--dsw-alias-state-warn-primary,#d97706)}
.${PREFIX}-daily-badge-running{background:rgba(59,130,246,.16);color:var(--${PREFIX}-accent)}
.${PREFIX}-daily-sub{display:flex;align-items:center;gap:5px;min-width:0;overflow:hidden;font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-daily-tag{flex:none;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary,#6b6b70);font-weight:500}
.${PREFIX}-daily-note{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary,#8e8e93)}
.${PREFIX}-daily-snip{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary,#6b6b70);word-break:break-word}
.${PREFIX}-daily-match-cnt{margin-right:5px;font-weight:600;color:var(--${PREFIX}-accent)}
.${PREFIX}-sheet{padding:0;margin:auto;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.28));border-radius:12px;background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,inherit);box-shadow:var(--dsw-elevation-prominent,0 14px 36px rgba(0,0,0,.28));width:min(272px,calc(100vw - 48px));max-height:85dvh;overflow:hidden}
.${PREFIX}-sheet::backdrop{background:var(--dsw-alias-bg-mask-1,rgba(11,29,53,.38));backdrop-filter:var(--dsw-mask-blur,blur(2px))}
.${PREFIX}-sheet svg{flex:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round;fill:none}
.${PREFIX}-popover{position:fixed;inset:auto;margin:0;padding:0;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.22));border-radius:12px;background:var(--dsw-alias-bg-layer-2,#fff);color:var(--dsw-alias-label-primary,inherit);box-shadow:var(--dsw-elevation-prominent,0 8px 28px rgba(0,0,0,.16));width:min(220px,calc(100vw - 16px));max-height:min(420px,calc(100dvh - 16px));overflow:hidden}
.${PREFIX}-popover-wide{width:min(248px,calc(100vw - 16px))}
.${PREFIX}-popover::backdrop{background:transparent;backdrop-filter:none}
.${PREFIX}-popover svg{flex:none;stroke:currentColor;stroke-width:1.75;stroke-linecap:round;stroke-linejoin:round;fill:none}
.${PREFIX}-popover-inner{display:flex;flex-direction:column;max-height:min(420px,calc(100dvh - 16px));overflow-y:auto;-webkit-overflow-scrolling:touch;padding:5px}
.${PREFIX}-popover-sep{height:0;margin:4px 6px;border:0;border-top:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.18))}
.${PREFIX}-popover .${PREFIX}-sheet-choice{min-height:34px;padding:0 10px;gap:10px;border-radius:8px;font-size:13px}
.${PREFIX}-popover .${PREFIX}-sheet-sec{margin:4px 8px 2px}
.${PREFIX}-popover .${PREFIX}-sheet-commit{margin:6px 4px 2px;width:auto;min-height:32px;font-size:12.5px}
.${PREFIX}-sheet-inner{display:flex;flex-direction:column;max-height:85dvh;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:10px}
.${PREFIX}-sheet-hdr{display:flex;align-items:center;justify-content:space-between;gap:4px;margin-bottom:2px}
.${PREFIX}-sheet-hdr .${PREFIX}-daily-icon-btn{width:28px;height:28px}
.${PREFIX}-sheet-title{margin:0 0 0 6px;font-size:13.5px;line-height:19px;font-weight:600;flex:1 1 auto;min-width:0;overflow-wrap:anywhere}
.${PREFIX}-sheet-sec{margin:6px 6px 2px;font-size:11px;line-height:15px;font-weight:600;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-sheet-p{margin:0 6px 6px;font-size:11.5px;line-height:16px;color:var(--dsw-alias-label-secondary,#6b6b70);overflow-wrap:anywhere}
.${PREFIX}-sheet-choice{display:flex;align-items:center;justify-content:flex-start;gap:8px;width:100%;min-height:36px;padding:0 8px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;text-align:left;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.${PREFIX}-sheet-choice:disabled{opacity:.45;cursor:default}
.${PREFIX}-sheet-choice-active{color:var(--${PREFIX}-accent);font-weight:550}
.${PREFIX}-sheet-choice-danger{color:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#d92d20))}
.${PREFIX}-sheet-check-ico{margin-left:auto;color:var(--${PREFIX}-accent)}
.${PREFIX}-sheet-field{display:flex;flex-direction:column;gap:4px;margin:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-sheet-input{box-sizing:border-box;width:100%;height:34px;padding:0 9px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.35));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;outline:none}
.${PREFIX}-sheet-input:focus{border-color:var(--${PREFIX}-accent)}
.${PREFIX}-sheet-textarea{box-sizing:border-box;width:100%;min-height:58px;max-height:140px;padding:7px 9px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.35));border-radius:8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08));color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:13px;line-height:19px;resize:vertical;outline:none}
.${PREFIX}-sheet-textarea:focus{border-color:var(--${PREFIX}-accent)}
.${PREFIX}-sheet-tags{display:flex;flex-wrap:wrap;gap:5px;margin:2px 6px 4px}
.${PREFIX}-sheet-tag-btn{display:inline-flex;align-items:center;min-height:28px;padding:0 9px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.3));border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,#6b6b70);font:inherit;font-size:11.5px;cursor:pointer}
.${PREFIX}-sheet-tag-btn[aria-pressed="true"]{border-color:transparent;background:var(--dsw-alias-interactive-bg-primary,#1266ab);color:var(--dsw-alias-label-on-primary,#fff)}
.${PREFIX}-sheet-commit{display:inline-flex;align-items:center;justify-content:center;gap:6px;width:100%;min-height:36px;margin-top:8px;padding:0 12px;border:0;border-radius:8px;background:var(--dsw-alias-interactive-bg-primary,#1266ab);color:var(--dsw-alias-label-on-primary,#fff);font:inherit;font-size:13px;font-weight:550;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.${PREFIX}-sheet-commit:disabled{opacity:.45;cursor:default}
@keyframes ${PREFIX}-countdown{from{transform:scaleX(1)}to{transform:scaleX(0)}}
.${PREFIX}-inline-del-armed{position:relative;overflow:hidden;border-radius:8px;border:.5px solid var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#e5484d));background:var(--dsw-alias-status-danger-bg,rgba(229,72,77,.14))}
.${PREFIX}-inline-del-active{border-color:var(--dsw-alias-state-warn-primary,#f59e0b);background:rgba(245,158,11,.14)}
.${PREFIX}-inline-del-row{display:flex;align-items:stretch;width:100%}
.${PREFIX}-inline-del-confirm{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:8px;min-height:34px;padding:5px 8px 6px 10px;border:0;background:transparent;color:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#e5484d));font:inherit;font-size:12.5px;line-height:17px;font-weight:600;text-align:left;cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:opacity .15s ease}
.${PREFIX}-inline-del-confirm[data-cooldown="true"]{opacity:.55;cursor:default}
.${PREFIX}-inline-del-text{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:1px}
.${PREFIX}-inline-del-main{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}-inline-del-sub{font-size:11px;line-height:14px;font-weight:450;color:var(--dsw-alias-label-secondary,#8e8e93);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}-inline-del-active .${PREFIX}-inline-del-sub{color:var(--dsw-alias-state-warn-primary,#d97706)}
.${PREFIX}-inline-del-cancel{flex:none;display:inline-flex;align-items:center;justify-content:center;width:30px;padding:0;border:0;border-left:.5px solid rgba(229,72,77,.28);background:transparent;color:var(--dsw-alias-label-secondary,#8e8e93);cursor:pointer;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.${PREFIX}-inline-del-active .${PREFIX}-inline-del-cancel{border-left-color:rgba(245,158,11,.3)}
.${PREFIX}-inline-del-bar{height:2px;width:100%;background:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#e5484d));transform-origin:left center;animation:${PREFIX}-countdown 4.5s linear forwards}
.${PREFIX}-inline-del-active .${PREFIX}-inline-del-bar{background:var(--dsw-alias-state-warn-primary,#f59e0b);animation-duration:6s}
.${PREFIX}-daily-batch-del{margin:0 0 6px}
.${PREFIX}-daily-batch-del-status{display:flex;align-items:center;justify-content:space-between;gap:8px;min-height:34px;padding:5px 8px 5px 10px;border-radius:8px;border:.5px solid var(--dsw-alias-border-l2,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));font-size:12px;color:var(--dsw-alias-label-secondary,#8e8e93)}
.${PREFIX}-daily-batch-del-err{border-color:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#e5484d));background:var(--dsw-alias-status-danger-bg,rgba(229,72,77,.12));color:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#e5484d))}
.${PREFIX}-daily-action-armed{background:var(--dsw-alias-status-danger-bg,rgba(229,72,77,.14));color:var(--dsw-alias-state-error-primary,var(--dsw-alias-status-danger-fg,#e5484d))}
@media (hover: hover){
.${PREFIX}-daily-master-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.${PREFIX}-daily-action-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.${PREFIX}-daily-action-danger:hover:not(:disabled){background:var(--dsw-alias-status-danger-bg,rgba(217,45,32,.14))}
.${PREFIX}-daily-text-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.${PREFIX}-daily-icon-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-daily-mode-chip:hover{opacity:.88}
.${PREFIX}-daily-sec-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.1));color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-daily-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.09))}
.${PREFIX}-daily-row-active:hover{background:var(--dsw-alias-interactive-bg-selected,rgba(18,102,171,.18))}
.${PREFIX}-daily-row-selected:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.18))}
.${PREFIX}-daily-more-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-sheet-choice:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
.${PREFIX}-sheet-commit:hover:not(:disabled){opacity:.9}
.${PREFIX}-inline-del-confirm:hover:not([data-cooldown="true"]){background:rgba(229,72,77,.1)}
.${PREFIX}-inline-del-cancel:hover{color:var(--dsw-alias-label-primary,inherit);background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}
}
@media (pointer: coarse){
.${PREFIX}-daily-master-btn{min-height:32px;padding:0 5px}
.${PREFIX}-daily-action-btn{width:32px;height:32px}
.${PREFIX}-daily-text-btn{min-height:32px}
.${PREFIX}-daily-top-select .${PREFIX}-daily-text-btn{padding:0 6px}
.${PREFIX}-daily-search-input{height:36px;font-size:16px}
.${PREFIX}-daily-icon-btn{width:40px;height:36px}
.${PREFIX}-sheet-hdr .${PREFIX}-daily-icon-btn{width:32px;height:32px}
.${PREFIX}-daily-mode-chip{min-height:30px}
.${PREFIX}-daily-sec-btn{min-height:30px}
.${PREFIX}-daily-open{min-height:34px;padding:4px 6px 4px 10px}
.${PREFIX}-daily-more-btn{width:34px;height:34px}
.${PREFIX}-sheet-input,.${PREFIX}-sheet-textarea{font-size:16px}
.${PREFIX}-inline-del-cancel{width:34px}
}
`

    /** One pending workspace-level batch purge request or null. */
    let batchRequestStore = createStore(null)
    /** Persisted left-sidebar view mode: `'native' | 'daily'`. */
    let sidebarModeStore = createStore('daily')
    /** Live DSH session statuses (`Map<sessionId, SessionStatus>` or null when unavailable). */
    let sessionStatusStore = createStore(null)
    /** Live DSH session status service handle (for `mark(sessionId, unread)`). */
    let sessionStatusSvc = null
    /** Whether DSH session read/unread state is ready to accept mutations. */
    let readingReadyStore = createStore(true)
    /** Shared session metadata store (`{ [sessionId]: { pinned, tags, note, updatedAt? } }`). */
    let metaStore = createStore({})
    const META_CHANNEL_NAME = 'dsh-better-sessions:meta'
    let metaChannel = null

    /** Broadcast a metadata mutation to other open browser tabs (zero-dep BroadcastChannel). */
    function postMetaBroadcast(payload) {
      if (metaChannel === null) return
      try {
        metaChannel.postMessage(payload)
      } catch {
        // Channel closed or unsupported in this browsing context.
      }
    }

    /** Persist left-sidebar view mode optimistically with rollback on error. */
    async function saveSidebarMode(next) {
      if (next !== 'native' && next !== 'daily') return
      const previous = sidebarModeStore.getSnapshot()
      if (previous === next) return
      sidebarModeStore.set(next)
      try {
        const data = await call({ action: 'set-settings', sidebarMode: next })
        if (data?.sidebarMode === 'native' || data?.sidebarMode === 'daily') {
          sidebarModeStore.set(data.sidebarMode)
        }
      } catch (err) {
        sidebarModeStore.set(previous)
        throw err
      }
    }

    /** Drop deleted session ids from the client metadata store. */
    function pruneLocalMeta(removedIds, options = {}) {
      if (!removedIds || removedIds.size === 0) return
      const current = metaStore.getSnapshot()
      let changed = false
      const next = { ...current }
      for (const id of removedIds) {
        if (Object.hasOwn(next, id)) {
          delete next[id]
          changed = true
        }
      }
      if (changed) {
        metaStore.set(next)
        if (options.broadcast !== false) {
          postMetaBroadcast({ type: 'meta-delete', ids: [...removedIds] })
        }
      }
    }

    /** Case-fold for search so Turkish dotted capital `İ` matches plain `i`. */
    function foldForSearch(text) {
      return String(text ?? '').toLowerCase().replace(/\u0307/g, '')
    }

    /**
     * Live notices and their dismissal timers, so unloading the plugin cannot
     * leave a toast pinned to the frame with a timer still holding it.
     * @type {Set<{element: HTMLElement, timer: ReturnType<typeof setTimeout>}>}
     */
    let toasts = new Set()

    /** Remove every visible notice; called from the plugin's disposer. */
    function clearToasts() {
      for (const toast of toasts) {
        clearTimeout(toast.timer)
        toast.element.remove()
      }
      toasts.clear()
    }

    /** Show a short-lived notice in the frame corner, optionally with a clickable action button. */
    function showToast(text, action = null) {
      if (typeof document === 'undefined') return
      const element = document.createElement('div')
      const hasAction = Boolean(action && typeof action.onClick === 'function' && action.label)
      element.className = hasAction ? `${PREFIX}-toast ${PREFIX}-toast-actionable` : `${PREFIX}-toast`
      element.setAttribute('role', 'status')
      let record = null
      const dismiss = () => {
        if (record !== null) {
          clearTimeout(record.timer)
          toasts.delete(record)
        }
        element.remove()
      }
      if (hasAction && typeof element.appendChild === 'function') {
        const msg = document.createElement('span')
        msg.textContent = text
        const btn = document.createElement('button')
        btn.type = 'button'
        btn.className = `${PREFIX}-toast-btn`
        btn.textContent = action.label
        btn.addEventListener?.('click', () => {
          dismiss()
          action.onClick()
        })
        element.appendChild(msg)
        element.appendChild(btn)
      } else {
        element.textContent = text
      }
      document.body.appendChild(element)
      record = { element, timer: setTimeout(dismiss, hasAction ? 6000 : 4000) }
      toasts.add(record)
    }

    /** One same-origin call to a host route. */
    async function post(path, body) {
      const response = await fetch(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      let payload
      try {
        payload = await response.json()
      } catch {
        payload = undefined
      }
      if (!response.ok || payload?.ok !== true) {
        const code = payload?.error?.code ?? `HTTP_${response.status}`
        const error = new Error(payload?.error?.message ?? `HTTP ${response.status}`)
        error.code = code
        if (payload?.error?.details !== undefined) error.details = payload.error.details
        throw error
      }
      return payload.data
    }

    /** One same-origin call to the better-sessions route. */
    function call(body) {
      return post(ROUTE, body)
    }

    const INLINE_COOLDOWN_MS = 350
    const INLINE_ACTIVE_COOLDOWN_MS = 700
    const INLINE_DISARM_MS = 4500
    const INLINE_ACTIVE_DISARM_MS = 6000

    /**
     * Unified two-tap inline permanent-delete state machine shared by the
     * Daily popover menu and DSH's native sidebar row menu.
     *
     * Tap 1 previews the session (`subagentWithParent` / `pending` refuse
     * immediately via toast; otherwise arms in place with a short anti-double-tap
     * cooldown and auto-disarm timer). Tap 2 deletes with `force: true` and,
     * when active work was detected, `stopActivity: true`.
     */
    function useInlineDelete({ sessionId, seat, sessions, clearIfOpen, onCloseMenu }) {
      const [state, setState] = React.useState({
        phase: 'idle',
        active: false,
        descendantsCount: 0,
        cooldown: false,
        armSeq: 0,
      })
      const timersRef = React.useRef({ cooldown: null, disarm: null })
      const reqSeqRef = React.useRef(0)
      const mountedRef = React.useRef(true)

      const clearTimers = () => {
        if (timersRef.current.cooldown !== null) {
          clearTimeout(timersRef.current.cooldown)
          timersRef.current.cooldown = null
        }
        if (timersRef.current.disarm !== null) {
          clearTimeout(timersRef.current.disarm)
          timersRef.current.disarm = null
        }
      }

      const reset = () => {
        clearTimers()
        reqSeqRef.current += 1
        setState({ phase: 'idle', active: false, descendantsCount: 0, cooldown: false, armSeq: 0 })
      }

      React.useEffect(() => {
        mountedRef.current = true
        return () => {
          mountedRef.current = false
          clearTimers()
        }
      }, [])

      React.useEffect(() => {
        reset()
      }, [sessionId])

      const armWith = (isActive, descendantsCount) => {
        clearTimers()
        const cooldownMs = isActive ? INLINE_ACTIVE_COOLDOWN_MS : INLINE_COOLDOWN_MS
        const disarmMs = isActive ? INLINE_ACTIVE_DISARM_MS : INLINE_DISARM_MS
        setState((prev) => ({
          phase: 'armed',
          active: isActive,
          descendantsCount,
          cooldown: true,
          armSeq: prev.armSeq + 1,
        }))
        timersRef.current.cooldown = setTimeout(() => {
          timersRef.current.cooldown = null
          if (!mountedRef.current) return
          setState((prev) => (prev.phase === 'armed' ? { ...prev, cooldown: false } : prev))
        }, cooldownMs)
        timersRef.current.disarm = setTimeout(() => {
          timersRef.current.disarm = null
          if (!mountedRef.current) return
          setState({ phase: 'idle', active: false, descendantsCount: 0, cooldown: false, armSeq: 0 })
        }, disarmMs)
      }

      const onArm = (event) => {
        event?.stopPropagation?.()
        if (!sessionId || state.phase !== 'idle') return
        const seq = ++reqSeqRef.current
        setState({ phase: 'checking', active: false, descendantsCount: 0, cooldown: false, armSeq: 0 })
        call({ action: 'preview', sessionId })
          .then((plan) => {
            if (!mountedRef.current || reqSeqRef.current !== seq) return
            if (plan?.subagentWithParent) {
              reset()
              onCloseMenu?.()
              showToast(translate(seat, 'error.SUBAGENT_DELETE_FORBIDDEN'))
              return
            }
            if (plan?.pending === true) {
              reset()
              onCloseMenu?.()
              showToast(translate(seat, 'error.SESSION_PENDING'))
              return
            }
            const isActive = plan?.active === true || plan?.needsStop === true
            const descendantsCount = Array.isArray(plan?.descendants) ? plan.descendants.length : 0
            armWith(isActive, descendantsCount)
          })
          .catch((reason) => {
            if (!mountedRef.current || reqSeqRef.current !== seq) return
            reset()
            onCloseMenu?.()
            const code = reason?.code
            const known = typeof code === 'string' && MESSAGES.en[`error.${code}`] !== undefined
            showToast(known ? translate(seat, `error.${code}`) : (reason?.message ?? String(reason)))
          })
      }

      const onConfirm = (event) => {
        event?.stopPropagation?.()
        if (!sessionId || state.phase !== 'armed' || state.cooldown) return
        clearTimers()
        const seq = ++reqSeqRef.current
        const wasActive = state.active
        const prevDescendants = state.descendantsCount
        setState((prev) => ({ ...prev, phase: 'deleting' }))
        call({ action: 'delete', sessionId, confirm: true, force: true, stopActivity: wasActive })
          .then((report) => {
            if (!mountedRef.current || reqSeqRef.current !== seq) return
            reset()
            onCloseMenu?.()
            const removedIds = new Set([
              ...(Array.isArray(report?.deleted) ? report.deleted : []),
              ...(Array.isArray(report?.cleaned) ? report.cleaned : []),
            ])
            if (removedIds.size > 0) {
              clearIfOpen?.(removedIds)
              pruneLocalMeta(removedIds)
            }
            try {
              sessions?.refresh?.()
            } catch {
              // The Host already committed; a failed refresh is not a failed delete.
            }
            const partial = report?.partial === true
            const cleanedOnly = Array.isArray(report?.deleted) && report.deleted.length === 0
            showToast(translate(seat, partial ? 'toast.partial' : cleanedOnly ? 'toast.cleaned' : 'toast.deleted'))
          })
          .catch((reason) => {
            if (!mountedRef.current || reqSeqRef.current !== seq) return
            const code = reason?.code
            if (code === 'SESSION_ACTIVE') {
              // A turn started between preview and confirm: re-arm inline as active.
              armWith(true, prevDescendants)
              showToast(translate(seat, 'error.SESSION_ACTIVE'))
              return
            }
            reset()
            onCloseMenu?.()
            const known = typeof code === 'string' && MESSAGES.en[`error.${code}`] !== undefined
            showToast(known ? translate(seat, `error.${code}`) : (reason?.message ?? String(reason)))
          })
      }

      const onCancel = (event) => {
        event?.stopPropagation?.()
        reset()
      }

      return { state, onArm, onConfirm, onCancel, reset }
    }

    /** Pure renderer for the unified two-tap inline delete row. */
    function renderInlineDeleteRow({ state, seat, variant = 'daily', icon, onArm, onConfirm, onCancel }) {
      const idleClass = variant === 'native'
        ? `${PREFIX}-item`
        : `${PREFIX}-sheet-choice ${PREFIX}-sheet-choice-danger`
      const trashNode = icon ?? h(TrashIcon, { size: variant === 'native' ? 14 : 16 })

      if (state.phase === 'checking') {
        return h('button', {
          type: 'button',
          role: 'menuitem',
          className: idleClass,
          disabled: true,
        },
          trashNode,
          h('span', { className: variant === 'native' ? `${PREFIX}-item-label` : undefined }, translate(seat, 'inline.checking')))
      }

      if (state.phase === 'deleting') {
        return h('button', {
          type: 'button',
          role: 'menuitem',
          className: idleClass,
          disabled: true,
        },
          trashNode,
          h('span', { className: variant === 'native' ? `${PREFIX}-item-label` : undefined }, translate(seat, 'inline.deleting')))
      }

      if (state.phase === 'armed') {
        const mainText = state.active
          ? translate(seat, 'inline.stopAndDelete')
          : translate(seat, 'inline.tapAgain')
        let subText = null
        if (state.active && state.descendantsCount > 0) {
          subText = translate(seat, 'inline.stopsActiveAndDescendants', { count: state.descendantsCount })
        } else if (state.active) {
          subText = translate(seat, 'inline.stopsActive')
        } else if (state.descendantsCount > 0) {
          subText = translate(seat, 'inline.includesDescendants', { count: state.descendantsCount })
        }
        return h('div', {
          className: `${PREFIX}-inline-del-armed${state.active ? ` ${PREFIX}-inline-del-active` : ''}`,
          role: 'group',
          'aria-label': mainText,
        },
          h('div', { className: `${PREFIX}-inline-del-row` },
            h('button', {
              type: 'button',
              role: 'menuitem',
              className: `${PREFIX}-inline-del-confirm`,
              'data-cooldown': state.cooldown ? 'true' : 'false',
              'aria-disabled': state.cooldown ? 'true' : undefined,
              onClick: onConfirm,
            },
              state.active ? h(WarnIcon, { size: 15 }) : trashNode,
              h('span', { className: `${PREFIX}-inline-del-text` },
                h('span', { className: `${PREFIX}-inline-del-main` }, mainText),
                subText !== null ? h('span', { className: `${PREFIX}-inline-del-sub` }, subText) : null)),
            h('button', {
              type: 'button',
              className: `${PREFIX}-inline-del-cancel`,
              'aria-label': translate(seat, 'dialog.cancel'),
              title: translate(seat, 'dialog.cancel'),
              onClick: onCancel,
            }, h(CloseMiniIcon, { size: 13 }))),
          h('div', {
            key: `bar-${state.armSeq}`,
            className: `${PREFIX}-inline-del-bar`,
            'aria-hidden': true,
          }))
      }

      return h('button', {
        type: 'button',
        role: 'menuitem',
        className: idleClass,
        onClick: onArm,
      },
        trashNode,
        h('span', { className: variant === 'native' ? `${PREFIX}-item-label` : undefined }, translate(seat, 'menu.delete')))
    }

    /**
     * Native sidebar row action using the same two-tap inline delete flow.
     * @param {{sessionId: string, useMenuOpenState: Function, sessions?: object, clearIfOpen?: Function, t?: Function}} props
     */
    function PurgeMenuItem(props) {
      React.useSyncExternalStore(
        (notify) => languageStore.subscribe(notify),
        () => languageStore.getSnapshot(),
      )
      const [, setMenuOpen] = props.useMenuOpenState()
      const inline = useInlineDelete({
        sessionId: props.sessionId,
        seat: props.t,
        sessions: props.sessions,
        clearIfOpen: props.clearIfOpen,
        onCloseMenu: () => setMenuOpen(false),
      })
      return renderInlineDeleteRow({
        state: inline.state,
        seat: props.t,
        variant: 'native',
        onArm: inline.onArm,
        onConfirm: inline.onConfirm,
        onCancel: inline.onCancel,
      })
    }

    /**
     * Shared sequential batch delete used by both Workspace batch purge and the Sessions panel.
     * Treats HTTP 200 reports with `partial: true` or non-empty `failed` as failures rather than clean successes.
     */
    async function deleteSessionsBatch({ ids, stopActivity = false, stopActivityIds = null, clearIfOpen, sessions, onProgress }) {
      const uniqueIds = [...new Set((ids ?? []).filter((id) => typeof id === 'string' && id !== ''))]
      const total = uniqueIds.length
      const removedIds = new Set()
      const failedIds = []
      let done = 0
      let failed = 0
      let lastError = null
      for (const id of uniqueIds) {
        const shouldStop = stopActivityIds instanceof Set ? stopActivityIds.has(id) : Boolean(stopActivity)
        try {
          const report = await call({
            action: 'delete',
            sessionId: id,
            confirm: true,
            force: true,
            stopActivity: shouldStop,
          })
          const failedList = Array.isArray(report?.failed) ? report.failed : []
          const isPartial = report?.partial === true || failedList.length > 0
          const deletedList = Array.isArray(report?.deleted) ? report.deleted : []
          const cleanedList = Array.isArray(report?.cleaned) ? report.cleaned : []
          for (const d of deletedList) removedIds.add(d)
          for (const c of cleanedList) removedIds.add(c)
          if (!isPartial) {
            removedIds.add(id)
            done += 1
          } else {
            failed += 1
            failedIds.push(id)
            const firstFail = failedList[0]
            lastError = firstFail?.message ?? firstFail?.code ?? 'Partial delete failure'
          }
        } catch (reason) {
          failed += 1
          failedIds.push(id)
          lastError = reason?.message ?? String(reason)
        }
        onProgress?.({ done, failed, total })
      }
      if (removedIds.size > 0) {
        clearIfOpen?.(removedIds)
        pruneLocalMeta(removedIds)
        try {
          await sessions?.refresh?.()
        } catch {
          // Best-effort refresh after host commit.
        }
      }
      return { done, failed, total, removedIds, failedIds, lastError }
    }

    /** Frame-wide batch confirmation dialog for deleting all sessions in a workspace. */
    function BatchPurgeDialog(props) {
      React.useSyncExternalStore(
        (notify) => languageStore.subscribe(notify),
        () => languageStore.getSnapshot(),
      )
      const request = React.useSyncExternalStore(
        (notify) => batchRequestStore.subscribe(notify),
        () => batchRequestStore.getSnapshot(),
      )
      const [acknowledged, setAcknowledged] = React.useState(false)
      const [stop, setStop] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [progress, setProgress] = React.useState({ done: 0, total: 0 })
      const [error, setError] = React.useState(null)

      const seq = request?.seq ?? null

      React.useEffect(() => {
        if (seq === null) return undefined
        setAcknowledged(false)
        setStop(false)
        setBusy(false)
        setProgress({ done: 0, total: request.sessionIds.length })
        setError(null)
        return undefined
      }, [seq])

      React.useEffect(() => {
        if (seq === null || typeof window === 'undefined') return undefined
        const onKey = (event) => {
          if (event.key !== 'Escape' || busy) return
          batchRequestStore.set(null)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [seq, busy])

      if (request === null) return null

      const t = props.t
      const total = request.sessionIds.length
      const close = () => {
        if (busy) return
        batchRequestStore.set(null)
      }

      const confirm = async () => {
        if (busy || !acknowledged || total === 0) return
        setBusy(true)
        setError(null)
        const result = await deleteSessionsBatch({
          ids: request.sessionIds,
          stopActivity: stop,
          clearIfOpen: props.clearIfOpen,
          sessions: props.sessions,
          onProgress: ({ done, total: count }) => setProgress({ done, total: count }),
        })
        if (result.failed === 0) {
          batchRequestStore.set(null)
          showToast(translate(t, 'batch.toastDeleted', { count: result.done }))
        } else if (result.done > 0) {
          batchRequestStore.set(null)
          showToast(translate(t, 'batch.toastPartial', { done: result.done, total: result.total, failed: result.failed }))
        } else {
          setBusy(false)
          setError(result.lastError)
        }
      }

      return h('div', { className: `${PREFIX}-root` },
        h('div', { className: `${PREFIX}-mask`, onClick: close, 'aria-hidden': true }),
        h('div', {
          className: `${PREFIX}-dialog`,
          role: 'alertdialog',
          'aria-modal': 'true',
          'aria-label': translate(t, 'batch.title'),
        },
          h('h2', { className: `${PREFIX}-title` }, translate(t, 'batch.title')),
          h('p', { className: `${PREFIX}-lede` }, translate(t, 'batch.count', { count: total, name: request.workspaceTitle })),
          h('p', { className: `${PREFIX}-note` }, translate(t, 'dialog.removes')),

          h('label', { className: `${PREFIX}-check` },
            h('input', {
              type: 'checkbox',
              checked: acknowledged,
              disabled: busy,
              onChange: (event) => setAcknowledged(event.target.checked),
            }),
            h('span', null, translate(t, 'dialog.ack'))),

          h('label', { className: `${PREFIX}-check` },
            h('input', {
              type: 'checkbox',
              checked: stop,
              disabled: busy,
              onChange: (event) => setStop(event.target.checked),
            }),
            h('span', null, translate(t, 'dialog.stop'))),

          busy
            ? h('p', { className: `${PREFIX}-status`, role: 'status' }, translate(t, 'batch.busy', { done: progress.done, total: progress.total }))
            : null,
          error !== null ? h('p', { className: `${PREFIX}-error`, role: 'alert' }, error) : null,

          h('div', { className: `${PREFIX}-footer` },
            h('button', {
              type: 'button',
              className: `${PREFIX}-btn ${PREFIX}-btn-ghost`,
              disabled: busy,
              onClick: close,
            }, translate(t, 'dialog.cancel')),
            h('button', {
              type: 'button',
              className: `${PREFIX}-btn ${PREFIX}-btn-danger`,
              disabled: busy || !acknowledged || total === 0,
              onClick: () => { void confirm() },
            }, translate(t, 'batch.confirm', { count: total })))))
    }

    /** Plugin settings shown on this plugin's page under Plugins. */
    function SettingsPanel(props) {
      const language = React.useSyncExternalStore(
        (notify) => languageStore.subscribe(notify),
        () => languageStore.getSnapshot(),
      )
      const sidebarMode = React.useSyncExternalStore(
        (notify) => sidebarModeStore.subscribe(notify),
        () => sidebarModeStore.getSnapshot(),
      )
      const [saving, setSaving] = React.useState(false)
      const [status, setStatus] = React.useState(null)
      const [error, setError] = React.useState(null)
      const [savingSidebar, setSavingSidebar] = React.useState(false)
      const [sidebarStatus, setSidebarStatus] = React.useState(null)
      const [sidebarError, setSidebarError] = React.useState(null)
      const mountedRef = React.useRef(true)
      const t = props.t

      React.useEffect(() => {
        mountedRef.current = true
        return () => { mountedRef.current = false }
      }, [])

      const options = [
        ['auto', translate(t, 'settings.auto')],
        ['tr', 'Türkçe'],
      ]

      const sidebarOptions = [
        ['native', translate(t, 'settings.sidebarNative')],
        ['daily', translate(t, 'settings.sidebarDaily')],
      ]

      const choose = (next) => {
        if (saving || next === language) return
        const previous = language
        languageStore.set(next)
        setSaving(true)
        setStatus(null)
        setError(null)
        call({ action: 'set-settings', language: next })
          .then((data) => {
            if (typeof data?.language === 'string') languageStore.set(data.language)
            setStatus(translate(t, 'settings.saved'))
          })
          .catch((reason) => {
            languageStore.set(previous)
            setError(translate(t, 'settings.saveFailed', { message: reason?.message ?? String(reason) }))
          })
          .finally(() => {
            setSaving(false)
          })
      }

      const chooseSidebar = (next) => {
        if (savingSidebar || next === sidebarMode) return
        setSavingSidebar(true)
        setSidebarStatus(null)
        setSidebarError(null)
        saveSidebarMode(next)
          .then(() => {
            if (!mountedRef.current) return
            setSidebarStatus(translate(t, 'settings.sidebarSaved'))
          })
          .catch((reason) => {
            if (!mountedRef.current) return
            setSidebarError(translate(t, 'settings.sidebarSaveFailed', { message: reason?.message ?? String(reason) }))
          })
          .finally(() => {
            if (mountedRef.current) setSavingSidebar(false)
          })
      }

      return h('div', { className: `${PREFIX}-settings` },
        h('h4', { className: `${PREFIX}-settings-title` }, translate(t, 'settings.title')),
        h('p', { className: `${PREFIX}-settings-desc` }, translate(t, 'settings.desc')),
        h('div', { className: `${PREFIX}-lang-row`, role: 'group', 'aria-label': translate(t, 'settings.title') },
          options.map(([value, label]) => h('button', {
            key: value,
            type: 'button',
            className: `${PREFIX}-lang-btn`,
            'aria-pressed': language === value ? 'true' : 'false',
            disabled: saving,
            onClick: () => choose(value),
          }, label))),
        status !== null ? h('p', { className: `${PREFIX}-status`, role: 'status' }, status) : null,
        error !== null ? h('p', { className: `${PREFIX}-error`, role: 'alert' }, error) : null,

        h('div', { className: `${PREFIX}-settings-sec` },
          h('h4', { className: `${PREFIX}-settings-title` }, translate(t, 'settings.sidebarTitle')),
          h('p', { className: `${PREFIX}-settings-desc` }, translate(t, 'settings.sidebarDesc')),
          h('div', { className: `${PREFIX}-lang-row`, role: 'group', 'aria-label': translate(t, 'settings.sidebarTitle') },
            sidebarOptions.map(([value, label]) => h('button', {
              key: value,
              type: 'button',
              className: `${PREFIX}-lang-btn`,
              'aria-pressed': sidebarMode === value ? 'true' : 'false',
              disabled: savingSidebar,
              onClick: () => chooseSidebar(value),
            }, label))),
          sidebarStatus !== null ? h('p', { className: `${PREFIX}-status`, role: 'status' }, sidebarStatus) : null,
          sidebarError !== null ? h('p', { className: `${PREFIX}-error`, role: 'alert' }, sidebarError) : null),

        h('div', { className: `${PREFIX}-about` },
          h('h4', { className: `${PREFIX}-settings-title` }, translate(t, 'settings.aboutTitle')),
          h('p', { className: `${PREFIX}-about-row` }, h('b', null, `${translate(t, 'settings.useLabel')}: `), translate(t, 'settings.use')),
          h('p', { className: `${PREFIX}-about-row` }, h('b', null, `${translate(t, 'settings.removesLabel')}: `), translate(t, 'settings.removes')),
          h('p', { className: `${PREFIX}-about-row` }, h('b', null, `${translate(t, 'settings.keepsLabel')}: `), translate(t, 'settings.keeps')),
          h('p', { className: `${PREFIX}-about-row` }, h('b', null, `${translate(t, 'settings.noteLabel')}: `), translate(t, 'settings.note'))))
    }

    /**
     * @param {object} ctx - client plugin context.
     */
    function apply(ctx) {
      batchRequestStore = createStore(null)
      languageStore = createStore('auto')
      sidebarModeStore = createStore('daily')
      sessionStatusStore = createStore(null)
      sessionStatusSvc = null
      readingReadyStore = createStore(true)
      metaStore = createStore({})
      metaChannel = null
      let active = true

      // Cross-tab sync for tags, notes, pins, and deleted session metadata.
      ctx.effect(() => {
        if (typeof BroadcastChannel !== 'function') return () => {}
        let ch = null
        try {
          ch = new BroadcastChannel(META_CHANNEL_NAME)
        } catch {
          return () => {}
        }
        metaChannel = ch
        const onMessage = (event) => {
          const msg = event?.data
          if (!msg || typeof msg !== 'object') return
          if (msg.type === 'meta-update' && typeof msg.sessionId === 'string') {
            const next = { ...metaStore.getSnapshot() }
            if (msg.meta === null || msg.meta === undefined) delete next[msg.sessionId]
            else next[msg.sessionId] = msg.meta
            metaStore.set(next)
          } else if (msg.type === 'meta-delete' && Array.isArray(msg.ids)) {
            pruneLocalMeta(new Set(msg.ids), { broadcast: false })
          }
        }
        if (typeof ch.addEventListener === 'function') {
          ch.addEventListener('message', onMessage)
        } else {
          ch.onmessage = onMessage
        }
        return () => {
          if (metaChannel === ch) metaChannel = null
          try { ch.removeEventListener?.('message', onMessage) } catch { /* ignore */ }
          try { ch.close?.() } catch { /* ignore */ }
        }
      }, `${NS}: meta-broadcast`)

      // Load persisted display settings once on startup.
      call({ action: 'get-settings' })
        .then((data) => {
          if (!active) return
          if (typeof data?.language === 'string') languageStore.set(data.language)
          if (data?.sidebarMode === 'daily' || data?.sidebarMode === 'native') {
            sidebarModeStore.set(data.sidebarMode)
          }
        })
        .catch(() => {
          // Keep defaults if the host route is not reachable yet.
        })

      try {
        const locale = ctx.get?.('locale')
        if (locale !== undefined && typeof locale.register === 'function') {
          ctx.effect(() => locale.register(NS, MESSAGES), `${NS}: dictionaries`)
          // The active language is not fixed: DSH ships a language row that can
          // switch at runtime, and the built-in table must follow it. Reading it
          // once at activation would leave the dialog in the language that was
          // active when the page loaded.
          const adopt = (activeTag) => {
            if (typeof activeTag !== 'string') return
            const tag = activeTag.toLowerCase()
            if (tag.startsWith('tr')) fallbackLocale = 'tr'
            else if (tag.startsWith('zh')) fallbackLocale = 'zh'
            else fallbackLocale = 'en'
          }
          adopt(locale.getSnapshot?.()?.active)
          if (typeof locale.subscribe === 'function') {
            ctx.effect(() => locale.subscribe(() => {
              adopt(locale.getSnapshot?.()?.active)
              // `fallbackLocale` is a closure variable, not a store, so the
              // components that read it must be told to re-render.
              languageStore.touch()
            }), `${NS}: active locale`)
          }
        }
      } catch {
        // A composition without the locale service keeps the built-in table.
      }

      ctx.effect(() => {
        if (typeof document === 'undefined') return () => {}
        const style = document.createElement('style')
        style.id = `${PREFIX}-styles`
        style.dataset.plugin = NS
        style.textContent = CSS
        document.head.appendChild(style)
        return () => { style.remove() }
      }, `${NS}: styles`)

      // A toast lives on `document.body`, outside every slot, so its cleanup
      // cannot ride a component unmount. Unloading the plugin must still remove
      // it and its pending timer.
      ctx.effect(() => clearToasts, `${NS}: toasts`)

      // `sessions` is declared in `inject`, so the fiber activates only once the
      // catalog exists; the dialog needs it to drop the row after a delete.
      const sessions = ctx.sessions

      // Clear the main conversation view if the deleted session (or one of its
      // deleted sub-sessions) is currently open or persisted as the active
      // selection. `UiWorkspaceService.watchNavigation()` only auto-clears
      // archived sessions, not removed ones, so without this the deleted
      // session stays on screen until the user navigates away.
      const clearIfOpen = (removedIds) => {
        try {
          const uiWorkspace = ctx.get?.('uiWorkspace')
          if (uiWorkspace === undefined || typeof uiWorkspace.clearMain !== 'function') return
          const activeId = uiWorkspace.mainReference?.sessionId
          const selectedId = uiWorkspace.selection?.getSnapshot?.()?.sessionId
          if ((typeof activeId === 'string' && removedIds.has(activeId))
            || (typeof selectedId === 'string' && removedIds.has(selectedId))) {
            uiWorkspace.clearMain()
          }
        } catch {
          // The Host already committed; a failed view clear is not a failed delete.
        }
      }

      // Optional live DSH session status subscription (pending approvals, running, unread completion).
      ctx.inject?.(['uiSession', 'uiSession:sessionStatus'], (inner) => {
        let svc = null
        try {
          svc = inner.uiSession?.sessionStatus ?? inner.get?.('uiSession')?.sessionStatus ?? inner.get?.('uiSession:sessionStatus') ?? inner['uiSession:sessionStatus'] ?? null
        } catch {
          svc = null
        }
        sessionStatusSvc = svc
        const obs = typeof svc?.getSnapshot === 'function'
          ? svc
          : typeof svc?.observable?.getSnapshot === 'function'
            ? svc.observable
            : typeof svc?.statuses?.getSnapshot === 'function'
              ? svc.statuses
              : null
        const readyObs = typeof svc?.readingReady?.getSnapshot === 'function' ? svc.readingReady : null
        const syncReady = () => {
          try {
            readingReadyStore.set(readyObs === null ? true : readyObs.getSnapshot() !== false)
          } catch {
            readingReadyStore.set(true)
          }
        }
        syncReady()
        if (readyObs !== null && typeof readyObs.subscribe === 'function') {
          inner.effect(() => {
            const unsubReady = readyObs.subscribe(syncReady)
            return () => {
              try { unsubReady?.() } catch { /* ignore */ }
              readingReadyStore.set(true)
            }
          }, `${NS}: session-reading-ready`)
        }
        if (obs === null) {
          inner.effect(() => () => {
            if (sessionStatusSvc === svc) sessionStatusSvc = null
          }, `${NS}: session-status-svc`)
          return
        }
        const syncStatus = () => {
          try {
            const snap = obs.getSnapshot()
            if (snap instanceof Map) {
              sessionStatusStore.set(snap)
            } else if (snap !== null && typeof snap === 'object') {
              sessionStatusStore.set(new Map(Object.entries(snap)))
            } else {
              sessionStatusStore.set(null)
            }
          } catch {
            sessionStatusStore.set(null)
          }
        }
        syncStatus()
        if (typeof obs.subscribe === 'function') {
          inner.effect(() => {
            const unsub = obs.subscribe(syncStatus)
            return () => {
              try { unsub?.() } catch { /* ignore */ }
              if (sessionStatusSvc === svc) sessionStatusSvc = null
              sessionStatusStore.set(null)
            }
          }, `${NS}: session-status`)
        } else {
          inner.effect(() => () => {
            if (sessionStatusSvc === svc) sessionStatusSvc = null
          }, `${NS}: session-status-svc`)
        }
      })

      // Optional left-sidebar replacement: only registered while sidebarMode === 'daily'.
      let disposeLeftSidebar = null
      const mountLeftSidebar = () => {
        if (!active || disposeLeftSidebar !== null) return
        try {
          disposeLeftSidebar = ctx.slots.inject('sidebar.workspaces', () => ctx.slots.register(
            {
              name: 'sidebar.workspaces',
              id: 'better-sessions-daily-sidebar',
              priority: -1,
              locale: NS,
            },
            () => h(DailySessionsPanel, {
              ctx,
              sessions,
              clearIfOpen,
              inLeftSidebar: true,
            }),
          ))
        } catch {
          disposeLeftSidebar = null
        }
      }
      const unmountLeftSidebar = () => {
        const dispose = disposeLeftSidebar
        disposeLeftSidebar = null
        if (typeof dispose === 'function') {
          try { dispose() } catch { /* ignore */ }
        }
      }
      ctx.effect(() => {
        const syncMode = () => {
          if (sidebarModeStore.getSnapshot() === 'daily') mountLeftSidebar()
          else unmountLeftSidebar()
        }
        syncMode()
        const unsub = sidebarModeStore.subscribe(syncMode)
        return () => {
          active = false
          unsub()
          unmountLeftSidebar()
        }
      }, `${NS}: left-sidebar-mode`)

      ctx.slots.inject('sidebar.workspaces.session.menu.item', () => ctx.slots.register(
        {
          name: 'sidebar.workspaces.session.menu.item',
          id: 'better-sessions-delete',
          order: 500,
          locale: NS,
          inject: () => ({ sessions, clearIfOpen }),
        },
        PurgeMenuItem,
      ))

      ctx.slots.inject('shell.overlay', () => ctx.slots.register(
        {
          name: 'shell.overlay',
          id: 'better-sessions-batch-confirm',
          order: 41,
          locale: NS,
          inject: () => ({ sessions, clearIfOpen }),
        },
        BatchPurgeDialog,
      ))

      ctx.inject(['contextMenus', 'workspaces'], (inner) => {
        inner.effect(() => inner.contextMenus.register({
          id: 'better-sessions.deleteAllSessions',
          target: 'workspace',
          order: 260,
          resolve: ({ workspaceId, displayTitle }) => {
            const snapshot = inner.workspaces?.list?.getSnapshot?.()
            const row = snapshot?.items?.find((item) => item.workspaceId === workspaceId)
            const members = Array.isArray(row?.sessionIds) ? row.sessionIds : []
            const localeSeat = inner.get?.('locale')?.bind?.(NS)
            const workspaceTitle = displayTitle || row?.title || workspaceId
            return [{
              id: 'deleteAllSessions',
              label: translate(localeSeat, 'menu.deleteAll'),
              icon: { key: 'workspace.delete' },
              danger: true,
              disabled: members.length === 0,
              run: () => {
                if (members.length === 0) return
                batchRequestStore.set({
                  workspaceId,
                  workspaceTitle,
                  sessionIds: [...members],
                  seq: Date.now(),
                })
              },
            }]
          },
        }), `${NS}: workspace delete-all menu action`)
      })

      ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register(
        {
          name: 'plugins.bundle.config',
          key: 'dsh-better-sessions',
          locale: NS,
        },
        SettingsPanel,
      ))

      ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register(
        {
          name: 'sidebar.session.row.trailing',
          id: 'better-sessions-row-date',
          order: 10,
        },
        ({ sessionId }) => h(SessionRowDate, { sessionId, sessions, locale: ctx.get?.('locale') }),
      ))

      ctx.inject(['betterSidebar'], (inner) => {
        inner.effect(() => inner.betterSidebar.registerTab({
          id: 'daily-sessions',
          title: () => translate(inner.get?.('locale')?.bind?.(NS), 'daily.nav'),
          description: () => translate(inner.get?.('locale')?.bind?.(NS), 'daily.desc'),
          icon: (size) => h(CalendarIcon, { size: size ?? 14 }),
          order: 25,
          single: true,
          component: ({ scope }) => h(DailySessionsPanel, {
            ctx: inner,
            sessions,
            activeSessionId: scope?.sessionId,
            clearIfOpen,
          }),
        }), `${NS}: daily-sessions right-sidebar tab`)
      })
    }

    /** Compact calendar SVG icon for the Daily right-sidebar tab. */
    function CalendarIcon(props) {
      const size = props?.size ?? 14
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.4,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
      },
        h('rect', { x: 2, y: 3, width: 12, height: 11, rx: 1.8 }),
        h('path', { d: 'M5 1.8v2.4M11 1.8v2.4M2 6.5h12' }))
    }

    /** Smart compact timestamp for left-sidebar session rows on touch devices. */
    function formatSessionRowDate(updatedAt, now, localeTag) {
      if (!Number.isFinite(updatedAt) || updatedAt <= 0) return ''
      const date = new Date(updatedAt)
      if (Number.isNaN(date.getTime())) return ''
      const ref = new Date(now)
      const sameYear = date.getFullYear() === ref.getFullYear()
      const sameDay = sameYear && date.getMonth() === ref.getMonth() && date.getDate() === ref.getDate()
      if (sameDay) {
        return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
      }
      try {
        return new Intl.DateTimeFormat(localeTag || undefined, sameYear
          ? { day: 'numeric', month: 'short' }
          : { day: 'numeric', month: 'short', year: '2-digit' }).format(date)
      } catch {
        const dd = String(date.getDate()).padStart(2, '0')
        const mm = String(date.getMonth() + 1).padStart(2, '0')
        return sameYear ? `${dd}.${mm}` : `${dd}.${mm}.${String(date.getFullYear()).slice(-2)}`
      }
    }

    function SessionRowDate({ sessionId, sessions, locale }) {
      const langOverride = React.useSyncExternalStore(
        (notify) => languageStore.subscribe(notify),
        () => languageStore.getSnapshot(),
      )
      const subscribeList = React.useCallback((listener) => sessions.list.subscribe(listener), [sessions])
      const getUpdatedAt = React.useCallback(() => sessions.list.getSnapshot()?.byId?.[sessionId]?.updatedAt, [sessions, sessionId])
      const updatedAt = React.useSyncExternalStore(subscribeList, getUpdatedAt, getUpdatedAt)
      const activeLocale = React.useSyncExternalStore(
        (listener) => (typeof locale?.subscribe === 'function' ? locale.subscribe(listener) : () => {}),
        () => locale?.getSnapshot?.()?.active ?? '',
        () => '',
      )
      if (updatedAt === undefined) return null
      const effectiveLocale = langOverride === 'tr' ? 'tr' : activeLocale
      const label = formatSessionRowDate(updatedAt, Date.now(), effectiveLocale)
      if (label === '') return null
      return h('span', { className: `${PREFIX}-row-date`, 'data-session-row-date': '' }, label)
    }

    function localDayKey(date) {
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
    }

    function formatClock(date) {
      return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
    }

    function formatShortDay(date, sameYear, localeTag) {
      try {
        return new Intl.DateTimeFormat(localeTag || undefined, sameYear
          ? { day: 'numeric', month: 'short' }
          : { day: 'numeric', month: 'short', year: '2-digit' }).format(date)
      } catch {
        const dd = String(date.getDate()).padStart(2, '0')
        const mm = String(date.getMonth() + 1).padStart(2, '0')
        return sameYear ? `${dd}.${mm}` : `${dd}.${mm}.${String(date.getFullYear()).slice(-2)}`
      }
    }

    function groupSessionsByDay(items, now, localeTag, labels) {
      const ref = new Date(now)
      const todayKey = localDayKey(ref)
      const yesterdayKey = localDayKey(new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - 1))
      const refYear = ref.getFullYear()
      const groups = new Map()
      for (const s of items) {
        const date = new Date(s.updatedAt)
        const key = localDayKey(date)
        let bucket = groups.get(key)
        if (bucket === undefined) {
          const isToday = key === todayKey
          const label = isToday
            ? labels.today
            : key === yesterdayKey
              ? labels.yesterday
              : formatShortDay(date, date.getFullYear() === refYear, localeTag)
          bucket = { dayKey: key, label, isToday, items: [] }
          groups.set(key, bucket)
        }
        bucket.items.push(s)
      }
      return [...groups.values()]
    }

    function markdownFilename(title, sessionId) {
      const slug = String(title ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9\u00c0-\u024f\u4e00-\u9fff]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48)
      const shortId = String(sessionId ?? 'session').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 12) || 'session'
      return `${slug || 'session'}-${shortId}.md`
    }

    async function triggerMarkdownDownload(filename, markdown) {
      const safeName = filename || 'session.md'
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      // iPhone/iPad standalone PWA: Web Share opens the native Save to Files / AirDrop sheet
      // instead of navigating the PWA into an unclosable text viewer.
      const isIosStandalone = typeof navigator !== 'undefined'
        && (navigator.standalone === true
          || (typeof window !== 'undefined' && window.matchMedia?.('(display-mode: standalone)')?.matches === true))
        && /iPad|iPhone|iPod/i.test(navigator.userAgent ?? '')
      if (isIosStandalone && typeof File === 'function' && typeof navigator.share === 'function') {
        try {
          const file = new File([blob], safeName, { type: 'text/markdown;charset=utf-8' })
          if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
            await navigator.share({ files: [file], title: safeName })
            return 'shared'
          }
        } catch (err) {
          if (err?.name === 'AbortError') return 'cancelled'
          // Fall through to standard anchor download if Web Share rejects.
        }
      }
      if (typeof document === 'undefined' || typeof URL === 'undefined') return 'skipped'
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = safeName
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
      return 'downloaded'
    }

    async function copyTextToClipboard(text) {
      const value = String(text ?? '')
      if (typeof navigator !== 'undefined' && typeof navigator.clipboard?.writeText === 'function') {
        try {
          await navigator.clipboard.writeText(value)
          return true
        } catch {
          // Fall through to execCommand fallback (non-secure context or iOS Safari quirk).
        }
      }
      if (typeof document === 'undefined' || typeof document.execCommand !== 'function') return false
      try {
        const ta = document.createElement('textarea')
        ta.value = value
        ta.setAttribute('readonly', '')
        ta.style.position = 'fixed'
        ta.style.top = '-9999px'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select?.()
        ta.setSelectionRange?.(0, value.length)
        const ok = document.execCommand('copy') === true
        ta.remove()
        return ok
      } catch {
        return false
      }
    }

    /** Extract DSH pending interaction kind (`approval` | `question` | `plan-review`). */
    function pendingInteractionKind(raw) {
      if (!raw) return null
      const kind = typeof raw === 'string' ? raw : raw?.kind
      if (kind === 'approval' || kind === 'question' || kind === 'plan-review') return kind
      return 'approval'
    }

    /** Minimal 1.75px stroke SVG icon set for DailySessionsPanel (zero external icon deps). */
    function DailyIcon({ name, size = 18, className }) {
      const props = { viewBox: '0 0 24 24', width: size, height: size, className, 'aria-hidden': true }
      switch (name) {
        case 'search':
          return h('svg', props,
            h('circle', { cx: '10.7', cy: '10.7', r: '7' }),
            h('path', { d: 'm16 16 5 5' }))
        case 'sliders':
          return h('svg', props,
            h('path', { d: 'M3 7h4m4 0h10M3 17h10m4 0h4' }),
            h('circle', { cx: '9', cy: '7', r: '2' }),
            h('circle', { cx: '15', cy: '17', r: '2' }))
        case 'check':
          return h('svg', props, h('path', { d: 'm5 12 4 4L19 6' }))
        case 'minus':
          return h('svg', props, h('path', { d: 'M6 12h12' }))
        case 'select':
          return h('svg', props,
            h('rect', { x: '3', y: '3', width: '18', height: '18', rx: '5' }),
            h('path', { d: 'm7 12 3 3 7-7' }))
        case 'star':
          return h('svg', props, h('path', { d: 'm12 2 3.1 6.4 7 1-5.1 5 1.2 7-6.2-3.3-6.2 3.3 1.2-7-5.1-5 7-1Z' }))
        case 'down':
          return h('svg', props, h('path', { d: 'm6 9 6 6 6-6' }))
        case 'x':
          return h('svg', props, h('path', { d: 'm6 6 12 12M18 6 6 18' }))
        case 'dots':
          return h('svg', props, h('path', { d: 'M5 12h.1M12 12h.1M19 12h.1', strokeWidth: '3.3' }))
        case 'trash':
          return h('svg', props, h('path', { d: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7' }))
        case 'edit':
          return h('svg', props, h('path', { d: 'M3 21l5-1L21 7l-4-4L4 16zM14 6l4 4' }))
        case 'tag':
          return h('svg', props,
            h('path', { d: 'M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8Z' }),
            h('circle', { cx: '7', cy: '7', r: '1.2' }))
        case 'mail':
          return h('svg', props,
            h('rect', { x: '3', y: '5', width: '18', height: '14', rx: '2' }),
            h('path', { d: 'm3 7 9 6 9-6' }))
        case 'mailOpen':
          return h('svg', props,
            h('path', { d: 'M3 10.5V19a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8.5' }),
            h('path', { d: 'm3 10.5 9-6.5 9 6.5-9 5.5-9-5.5Z' }))
        case 'fork':
          return h('svg', props,
            h('circle', { cx: '6', cy: '6', r: '2.5' }),
            h('circle', { cx: '18', cy: '6', r: '2.5' }),
            h('circle', { cx: '12', cy: '18', r: '2.5' }),
            h('path', { d: 'M6 8.5V11a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V8.5M12 14v1.5' }))
        case 'copy':
          return h('svg', props,
            h('rect', { x: '9', y: '9', width: '11', height: '11', rx: '2' }),
            h('path', { d: 'M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1' }))
        case 'archive':
          return h('svg', props,
            h('rect', { x: '3', y: '4', width: '18', height: '4', rx: '1' }),
            h('path', { d: 'M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 13h4' }))
        case 'unarchive':
          return h('svg', props,
            h('rect', { x: '3', y: '4', width: '18', height: '4', rx: '1' }),
            h('path', { d: 'M5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M12 17v-6m-3 3 3-3 3 3' }))
        case 'activity':
          return h('svg', props, h('path', { d: 'M3 12h4l2.5-6 5 12 2.5-6H21' }))
        case 'save':
          return h('svg', props, h('path', { d: 'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5' }))
        case 'list':
          return h('svg', props, h('path', { d: 'M8 6h13M8 12h13M8 18h13M3 6h.2M3 12h.2M3 18h.2' }))
        default:
          return null
      }
    }

    /** Native top-layer modal sheet so narrow/transformed sidebars never clip menus or dialogs. */
    function DailySheet({ title, closeLabel, disabled = false, onClose, children }) {
      const ref = React.useRef(null)
      React.useEffect(() => {
        const el = ref.current
        if (!el) return undefined
        if (!el.open && typeof el.showModal === 'function') {
          try { el.showModal() } catch { /* ignore if already open or unsupported */ }
        }
        return () => {
          if (el.open && typeof el.close === 'function') {
            try { el.close() } catch { /* ignore */ }
          }
        }
      }, [])

      const requestClose = () => {
        if (!disabled) onClose()
      }

      return h('dialog', {
        ref,
        className: `${PREFIX}-sheet`,
        onCancel: (e) => {
          e.preventDefault()
          requestClose()
        },
        onClick: (e) => {
          if (e.target === e.currentTarget) requestClose()
        },
      },
        h('div', { className: `${PREFIX}-sheet-inner` },
          h('div', { className: `${PREFIX}-sheet-hdr` },
            h('h2', { className: `${PREFIX}-sheet-title` }, title),
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-icon-btn`,
              'aria-label': closeLabel,
              title: closeLabel,
              disabled,
              onClick: requestClose,
            }, h(DailyIcon, { name: 'x', size: 18 }))),
          children))
    }

    function readAnchorRect(e) {
      const rect = e?.currentTarget?.getBoundingClientRect?.()
      if (!rect || (rect.width === 0 && rect.height === 0)) return null
      return {
        top: rect.top,
        bottom: rect.bottom,
        left: rect.left,
        right: rect.right,
        width: rect.width,
        height: rect.height,
      }
    }

    function computePopoverPosition(anchor, menuWidth, menuHeight, viewportWidth, viewportHeight, margin = 8, gap = 4) {
      if (!anchor) return null
      const vw = Math.max(viewportWidth || 0, menuWidth + margin * 2)
      const vh = Math.max(viewportHeight || 0, menuHeight + margin * 2)
      let left = Math.round(anchor.left)
      if (left + menuWidth > vw - margin) {
        left = Math.round(anchor.right - menuWidth)
      }
      left = Math.max(margin, Math.min(left, vw - menuWidth - margin))

      let top = Math.round(anchor.bottom + gap)
      if (top + menuHeight > vh - margin) {
        const above = Math.round(anchor.top - menuHeight - gap)
        top = above >= margin ? above : Math.max(margin, vh - menuHeight - margin)
      }
      return { top, left }
    }

    function DailyPopover({ anchor, wide = false, ariaLabel, disabled = false, onClose, children }) {
      const ref = React.useRef(null)
      const estWidth = wide ? 248 : 220
      const estHeight = wide ? 260 : 180
      const [pos, setPos] = React.useState(() => {
        if (!anchor) return null
        const vw = typeof window !== 'undefined' ? window.innerWidth : 1024
        const vh = typeof window !== 'undefined' ? window.innerHeight : 768
        return computePopoverPosition(anchor, estWidth, estHeight, vw, vh)
      })

      React.useEffect(() => {
        const el = ref.current
        if (!el) return undefined
        if (!el.open && typeof el.showModal === 'function') {
          try { el.showModal() } catch { /* ignore if already open or unsupported */ }
        }
        if (anchor && typeof el.getBoundingClientRect === 'function' && typeof window !== 'undefined') {
          const rect = el.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) {
            const next = computePopoverPosition(anchor, rect.width, rect.height, window.innerWidth, window.innerHeight)
            if (next) setPos(next)
          }
        }
        const onResize = () => {
          if (!disabled) onClose()
        }
        if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
          window.addEventListener('resize', onResize)
        }
        return () => {
          if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
            window.removeEventListener('resize', onResize)
          }
          if (el.open && typeof el.close === 'function') {
            try { el.close() } catch { /* ignore */ }
          }
        }
      }, [anchor, disabled])

      const requestClose = () => {
        if (!disabled) onClose()
      }

      const style = pos
        ? { top: `${pos.top}px`, left: `${pos.left}px` }
        : { margin: 'auto' }

      return h('dialog', {
        ref,
        className: `${PREFIX}-popover${wide ? ` ${PREFIX}-popover-wide` : ''}`,
        style,
        'aria-label': ariaLabel,
        onCancel: (e) => {
          e.preventDefault()
          requestClose()
        },
        onClick: (e) => {
          if (e.target === e.currentTarget) requestClose()
        },
      },
        h('div', { className: `${PREFIX}-popover-inner`, role: 'menu' }, children))
    }

    /** Clean mobile-first Sessions panel with live statuses, search & filter sheet, deduplicated pins, and multi-select delete preview. */
    function DailySessionsPanel({ ctx, sessions, activeSessionId, clearIfOpen, inLeftSidebar = false }) {
      const langOverride = React.useSyncExternalStore(
        (notify) => languageStore.subscribe(notify),
        () => languageStore.getSnapshot(),
      )
      const metaMap = React.useSyncExternalStore(
        (notify) => metaStore.subscribe(notify),
        () => metaStore.getSnapshot(),
      )
      const statusMap = React.useSyncExternalStore(
        (notify) => sessionStatusStore.subscribe(notify),
        () => sessionStatusStore.getSnapshot(),
      )
      const readingReady = React.useSyncExternalStore(
        (notify) => readingReadyStore.subscribe(notify),
        () => readingReadyStore.getSnapshot(),
      )
      const listSnap = React.useSyncExternalStore(
        (notify) => sessions.list.subscribe(notify),
        () => sessions.list.getSnapshot(),
      )
      const workspaces = ctx.get?.('workspaces')
      const wsSnap = React.useSyncExternalStore(
        (notify) => (typeof workspaces?.list?.subscribe === 'function' ? workspaces.list.subscribe(notify) : () => {}),
        () => workspaces?.list?.getSnapshot?.() ?? null,
        () => null,
      )
      const archivedSet = React.useMemo(
        () => new Set(Array.isArray(wsSnap?.archivedSessionIds) ? wsSnap.archivedSessionIds : []),
        [wsSnap],
      )
      const pinnedSet = React.useMemo(
        () => (Array.isArray(wsSnap?.pinnedSessionIds) ? new Set(wsSnap.pinnedSessionIds) : null),
        [wsSnap],
      )
      const uiWorkspace = ctx.get?.('uiWorkspace')
      const workspaceActiveId = React.useSyncExternalStore(
        (notify) => (typeof uiWorkspace?.selection?.subscribe === 'function' ? uiWorkspace.selection.subscribe(notify) : () => {}),
        () => uiWorkspace?.selection?.getSnapshot?.()?.sessionId ?? uiWorkspace?.mainReference?.sessionId ?? null,
        () => null,
      )
      const currentActiveId = activeSessionId ?? workspaceActiveId
      const localeSvc = ctx.get?.('locale')
      const localeSeat = localeSvc?.bind?.(NS)
      const activeLocale = React.useSyncExternalStore(
        (notify) => (typeof localeSvc?.subscribe === 'function' ? localeSvc.subscribe(notify) : () => {}),
        () => localeSvc?.getSnapshot?.()?.active ?? '',
        () => '',
      )
      const effectiveLocale = langOverride === 'tr' ? 'tr' : activeLocale
      const t = (key, params) => translate(localeSeat, key, params)

      const [query, setQuery] = React.useState('')
      const [searchScope, setSearchScope] = React.useState('quick') // 'quick' | 'all' | 'messages'
      const [contentSearch, setContentSearch] = React.useState({
        query: '',
        scope: 'quick',
        matches: null,
        error: null,
        available: true,
        ready: true,
        hasMore: false,
        incomplete: false,
      })
      const [searchingContent, setSearchingContent] = React.useState(false)
      const [filterMode, setFilterMode] = React.useState('all') // 'all' | 'pinned' | 'active' | 'archived' | 'tag:<name>'
      const [toggledDays, setToggledDays] = React.useState({})
      const [pinnedOpen, setPinnedOpen] = React.useState(true)
      const [selectMode, setSelectMode] = React.useState(false)
      const [selectedIds, setSelectedIds] = React.useState(() => new Set())
      const lastSelectedIdRef = React.useRef(null)
      // Active modal/popover: null | { type: 'filters' | 'more' | 'edit' | 'rename' | 'confirm-archive', ... }
      const [sheet, setSheet] = React.useState(null)
      const [batchDel, setBatchDel] = React.useState({
        phase: 'idle', // 'idle' | 'checking' | 'armed' | 'error' | 'deleting'
        ids: [],
        descendantsCount: 0,
        hostActiveIds: [],
        cooldown: false,
        armSeq: 0,
        error: null,
      })
      const batchDelTimersRef = React.useRef({ cooldown: null, disarm: null })
      const batchDelSeqRef = React.useRef(0)
      const batchMountedRef = React.useRef(true)
      const [todayKey, setTodayKey] = React.useState(() => localDayKey(new Date()))
      const [deleting, setDeleting] = React.useState(false)
      const [errorMsg, setErrorMsg] = React.useState(null)
      const [editTags, setEditTags] = React.useState('')
      const [editNote, setEditNote] = React.useState('')
      const [editBaseUpdatedAt, setEditBaseUpdatedAt] = React.useState(null)
      const [editConflict, setEditConflict] = React.useState(null)
      const [savingMeta, setSavingMeta] = React.useState(false)
      const [exportingId, setExportingId] = React.useState(null)
      const [renameDraft, setRenameDraft] = React.useState('')
      const [renaming, setRenaming] = React.useState(false)
      const [renameError, setRenameError] = React.useState(null)
      const [archiving, setArchiving] = React.useState(false)
      const moreSessionId = sheet?.type === 'more' ? sheet.sessionId : null
      const inlineDelete = useInlineDelete({
        sessionId: moreSessionId,
        seat: localeSeat,
        sessions,
        clearIfOpen,
        onCloseMenu: () => setSheet(null),
      })

      const clearBatchDelTimers = () => {
        if (batchDelTimersRef.current.cooldown !== null) {
          clearTimeout(batchDelTimersRef.current.cooldown)
          batchDelTimersRef.current.cooldown = null
        }
        if (batchDelTimersRef.current.disarm !== null) {
          clearTimeout(batchDelTimersRef.current.disarm)
          batchDelTimersRef.current.disarm = null
        }
      }

      const resetBatchDelete = () => {
        clearBatchDelTimers()
        batchDelSeqRef.current += 1
        setBatchDel((prev) => (prev.phase === 'idle' ? prev : {
          phase: 'idle',
          ids: [],
          descendantsCount: 0,
          hostActiveIds: [],
          cooldown: false,
          armSeq: 0,
          error: null,
        }))
      }

      React.useEffect(() => {
        batchMountedRef.current = true
        return () => {
          batchMountedRef.current = false
          clearBatchDelTimers()
        }
      }, [])

      // Auto-disarm inline batch delete whenever selection or Select mode changes.
      const selectedIdsKey = selectMode ? [...selectedIds].sort().join('\n') : ''
      React.useEffect(() => {
        resetBatchDelete()
      }, [selectedIdsKey])

      // Keep Today/Yesterday groupings fresh if the app stays open across midnight.
      React.useEffect(() => {
        if (typeof window === 'undefined' || typeof document === 'undefined') return undefined
        let midnightTimer = null
        const scheduleMidnight = () => {
          if (midnightTimer !== null) clearTimeout(midnightTimer)
          const now = new Date()
          const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 1)
          const delay = Math.max(1000, next.getTime() - now.getTime())
          midnightTimer = setTimeout(() => {
            setTodayKey(localDayKey(new Date()))
            scheduleMidnight()
          }, delay)
        }
        const syncDay = () => {
          const current = localDayKey(new Date())
          setTodayKey((prev) => (prev === current ? prev : current))
        }
        scheduleMidnight()
        window.addEventListener('focus', syncDay)
        document.addEventListener('visibilitychange', syncDay)
        return () => {
          if (midnightTimer !== null) clearTimeout(midnightTimer)
          window.removeEventListener('focus', syncDay)
          document.removeEventListener('visibilitychange', syncDay)
        }
      }, [])

      // Refresh persistent metadata + DSH native pins on mount.
      React.useEffect(() => {
        let cancelled = false
        call({ action: 'get-meta' })
          .then((data) => {
            if (cancelled) return
            if (data?.sessions && typeof data.sessions === 'object') {
              metaStore.set(data.sessions)
            }
          })
          .catch((err) => {
            if (cancelled) return
            if (err?.code === 'META_READ_FAILED') {
              setErrorMsg(t('error.META_READ_FAILED'))
            }
          })
        return () => { cancelled = true }
      }, [])

      const contentEnabled = searchScope !== 'quick'

      // Debounced native DSH full-text search when scope includes messages.
      React.useEffect(() => {
        const trimmed = query.trim()
        if (!contentEnabled || trimmed === '') {
          setContentSearch({ query: '', scope: searchScope, matches: null, error: null, available: true, ready: true, hasMore: false, incomplete: false })
          setSearchingContent(false)
          return undefined
        }
        let cancelled = false
        let timer = 0
        let attempt = 0
        setSearchingContent(true)
        const runPass = () => {
          const continuation = attempt > 0
          attempt += 1
          call({ action: 'search', query: trimmed, scope: searchScope, continuation })
            .then((data) => {
              if (cancelled) return
              const available = data?.available !== false
              const map = new Map()
              for (const m of data?.matches ?? []) map.set(m.sessionId, m)
              const complete = !available || data?.ready !== false
              const exhausted = !complete && attempt >= 8
              const done = complete || exhausted
              setContentSearch({
                query: trimmed,
                scope: searchScope,
                matches: map,
                error: null,
                available,
                ready: complete,
                hasMore: data?.hasMore === true,
                incomplete: exhausted,
              })
              if (done) {
                setSearchingContent(false)
              } else {
                timer = setTimeout(runPass, 550)
              }
            })
            .catch((err) => {
              if (cancelled) return
              setContentSearch({
                query: trimmed,
                scope: searchScope,
                matches: new Map(),
                error: err?.message ?? String(err),
                available: true,
                ready: true,
                hasMore: false,
                incomplete: false,
              })
              setSearchingContent(false)
            })
        }
        timer = setTimeout(runPass, 220)
        return () => {
          cancelled = true
          clearTimeout(timer)
        }
      }, [contentEnabled, searchScope, query])

      const trimmedQuery = query.trim()
      const matchesCurrentQuery = contentEnabled && contentSearch.query === trimmedQuery && contentSearch.scope === searchScope
      const activeContentMatches = matchesCurrentQuery ? contentSearch.matches : null
      const activeSearchError = matchesCurrentQuery && contentSearch.error !== null
        ? t('daily.searchFailed', { message: contentSearch.error })
        : null
      const activeSearchUnavailable = matchesCurrentQuery && contentSearch.available === false
        ? t('daily.searchUnavailable')
        : null
      const activeSearchIncomplete = matchesCurrentQuery && contentSearch.incomplete === true
        ? t('daily.searchIncomplete')
        : null
      const activeSearchMore = matchesCurrentQuery && contentSearch.hasMore === true
        ? t('daily.searchMore')
        : null
      const indexingNative = matchesCurrentQuery && !contentSearch.ready && !contentSearch.incomplete

      // Eligible top-level sessions (including independent fork/rewind sessions, excluding subagent/side).
      const allItems = React.useMemo(() => {
        const raw = Array.isArray(listSnap?.items)
          ? listSnap.items
          : Object.values(listSnap?.byId ?? {})
        const runningSubagents = new Map()
        for (const entry of raw) {
          if (!entry) continue
          if (entry.origin !== 'subagent' && entry.origin !== 'side') continue
          const parentId = typeof entry.parentSession === 'string' && entry.parentSession !== ''
            ? entry.parentSession
            : typeof entry.parentId === 'string' && entry.parentId !== ''
              ? entry.parentId
              : null
          if (parentId === null) continue
          const subStatus = statusMap instanceof Map ? statusMap.get(entry.id) : undefined
          if (subStatus?.running === true || entry.running === true) {
            runningSubagents.set(parentId, (runningSubagents.get(parentId) ?? 0) + 1)
          }
        }
        const untitled = t('daily.untitled')
        return raw
          .filter((s) =>
            s
            && s.origin !== 'subagent'
            && s.origin !== 'side'
            && s.blank !== true
            && typeof s.updatedAt === 'number'
            && Number.isFinite(s.updatedAt)
            && s.updatedAt > 0)
          .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || String(a.id).localeCompare(String(b.id)))
          .map((s) => {
            const timeLabel = formatClock(new Date(s.updatedAt))
            const durableTitle = typeof s.title === 'string' ? s.title.trim() : ''
            const rawDisplay = typeof s.displayTitle === 'string' ? s.displayTitle.trim() : ''
            const cwdBase = typeof s.cwd === 'string' && s.cwd.trim() !== ''
              ? s.cwd.trim().replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
              : ''
            const isFallbackDisplay = rawDisplay === ''
              || rawDisplay === s.id
              || (cwdBase !== '' && rawDisplay === cwdBase)
            const rawTitle = durableTitle !== ''
              ? durableTitle
              : !isFallbackDisplay
                ? rawDisplay
                : ''
            const resolvedTitle = rawTitle !== '' ? rawTitle : `${untitled} · ${timeLabel}`
            const meta = metaMap[s.id]
            const st = statusMap instanceof Map ? statusMap.get(s.id) : undefined
            const subagents = runningSubagents.get(s.id) ?? 0
            const pendingKind = pendingInteractionKind(st?.pendingInteraction)
            let liveStatus = null
            if (pendingKind !== null) {
              liveStatus = { state: 'pending', kind: pendingKind, subagents }
            } else if (st?.running === true || s.running === true || subagents > 0) {
              liveStatus = { state: 'running', kind: 'running', subagents }
            } else if (st?.completionUnread === true) {
              liveStatus = { state: 'completed', kind: 'completed', subagents: 0 }
            }
            return {
              id: s.id,
              title: resolvedTitle,
              rawTitle,
              updatedAt: s.updatedAt,
              timeLabel,
              running: liveStatus?.state === 'running',
              unread: st?.completionUnread === true,
              archived: archivedSet.has(s.id),
              liveStatus,
              pinned: pinnedSet !== null ? pinnedSet.has(s.id) : meta?.pinned === true,
              tags: Array.isArray(meta?.tags) ? meta.tags : [],
              note: typeof meta?.note === 'string' ? meta.note : '',
            }
          })
      }, [listSnap, metaMap, statusMap, archivedSet, pinnedSet, effectiveLocale, langOverride])

      const archivedCount = React.useMemo(
        () => allItems.reduce((acc, item) => acc + (item.archived ? 1 : 0), 0),
        [allItems],
      )

      const activeCount = React.useMemo(
        () => allItems.reduce((acc, item) => acc + (!item.archived && item.liveStatus !== null ? 1 : 0), 0),
        [allItems],
      )

      // Collect all unique tags for the filter sheet and quick tag picker.
      const allTags = React.useMemo(() => {
        const counts = new Map()
        for (const item of allItems) {
          if (item.archived) continue
          for (const tag of item.tags) {
            counts.set(tag, (counts.get(tag) ?? 0) + 1)
          }
        }
        return [...counts.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([tag]) => tag)
      }, [allItems])

      // Apply search + active filter.
      const filteredItems = React.useMemo(() => {
        const needle = foldForSearch(trimmedQuery)
        return allItems.filter((item) => {
          if (filterMode === 'archived') {
            if (!item.archived) return false
          } else {
            if (item.archived) return false
            if (filterMode === 'pinned' && !item.pinned) return false
            if (filterMode === 'active' && item.liveStatus === null) return false
            if (filterMode.startsWith('tag:')) {
              const wantTag = foldForSearch(filterMode.slice(4))
              if (!item.tags.some((tg) => foldForSearch(tg) === wantTag)) return false
            }
          }
          if (needle === '') return true
          const matchedContent = activeContentMatches !== null && activeContentMatches.has(item.id)
          if (searchScope === 'messages') {
            return matchedContent
          }
          if (matchedContent) {
            return true
          }
          return foldForSearch(item.title).includes(needle)
            || foldForSearch(item.id).includes(needle)
            || foldForSearch(item.note).includes(needle)
            || item.tags.some((tg) => foldForSearch(tg).includes(needle))
        })
      }, [allItems, filterMode, trimmedQuery, searchScope, activeContentMatches])

      // Deduplicate pinned items: show them ONLY in the top Pinned section, never again in date groups.
      const pinnedItems = React.useMemo(
        () => (filterMode === 'archived' ? [] : filteredItems.filter((i) => i.pinned)),
        [filteredItems, filterMode],
      )

      const dayLabels = React.useMemo(() => ({
        today: t('daily.today'),
        yesterday: t('daily.yesterday'),
        untitled: t('daily.untitled'),
      }), [effectiveLocale, langOverride])

      const dayGroups = React.useMemo(() => {
        const unpinned = filterMode === 'archived' ? filteredItems : filteredItems.filter((i) => !i.pinned)
        return groupSessionsByDay(unpinned, Date.now(), effectiveLocale, dayLabels)
      }, [filteredItems, filterMode, effectiveLocale, dayLabels, todayKey])

      const allVisibleIds = React.useMemo(
        () => [...pinnedItems.map((i) => i.id), ...dayGroups.flatMap((g) => g.items.map((i) => i.id))],
        [pinnedItems, dayGroups],
      )

      const updateQuery = (next) => {
        if (next === query) return
        setQuery(next)
        setSelectedIds(new Set())
        lastSelectedIdRef.current = null
      }

      const updateSearchScope = (next) => {
        if (next === searchScope) return
        setSearchScope(next)
        setSelectedIds(new Set())
        lastSelectedIdRef.current = null
      }

      const updateFilterMode = (next) => {
        if (next === filterMode) return
        setFilterMode(next)
        setSelectedIds(new Set())
        lastSelectedIdRef.current = null
      }

      const clearAllFilters = () => {
        setQuery('')
        setSearchScope('quick')
        setFilterMode('all')
        setSelectedIds(new Set())
        lastSelectedIdRef.current = null
      }

      const closeSheet = () => {
        if (deleting || renaming || archiving) return
        setSheet(null)
        setEditConflict(null)
        setRenameError(null)
      }

      const openSession = (item) => {
        if (item.archived) {
          showToast(t('daily.archivedNotOpenable'))
          return
        }
        const sessionId = item.id
        if (typeof uiWorkspace?.openSession === 'function') {
          uiWorkspace.openSession(sessionId)
        } else {
          sessions.open?.(sessionId)
        }
        if (!inLeftSidebar) {
          const betterSidebar = ctx.get?.('betterSidebar')
          betterSidebar?.openTab?.({ type: 'daily-sessions' }, { sessionId })
        }
      }

      const toggleSelect = (id, event) => {
        resetBatchDelete()
        if (event?.shiftKey === true && lastSelectedIdRef.current !== null) {
          const fromIdx = allVisibleIds.indexOf(lastSelectedIdRef.current)
          const toIdx = allVisibleIds.indexOf(id)
          if (fromIdx >= 0 && toIdx >= 0) {
            const lo = Math.min(fromIdx, toIdx)
            const hi = Math.max(fromIdx, toIdx)
            setSelectedIds((prev) => {
              const next = new Set(prev)
              const selectRange = !prev.has(id)
              for (let i = lo; i <= hi; i += 1) {
                if (selectRange) next.add(allVisibleIds[i])
                else next.delete(allVisibleIds[i])
              }
              return next
            })
            lastSelectedIdRef.current = id
            return
          }
        }
        lastSelectedIdRef.current = id
        setSelectedIds((prev) => {
          const next = new Set(prev)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }

      const toggleGroupSelect = (groupIds) => {
        resetBatchDelete()
        lastSelectedIdRef.current = null
        setSelectedIds((prev) => {
          const next = new Set(prev)
          const allIn = groupIds.every((id) => next.has(id))
          for (const id of groupIds) {
            if (allIn) next.delete(id)
            else next.add(id)
          }
          return next
        })
      }

      const togglePin = async (item) => {
        setSheet(null)
        try {
          const res = await call({ action: 'set-meta', sessionId: item.id, pinned: !item.pinned })
          const next = { ...metaStore.getSnapshot() }
          if (res.meta === null) delete next[item.id]
          else next[item.id] = res.meta
          metaStore.set(next)
          postMetaBroadcast({ type: 'meta-update', sessionId: item.id, meta: res.meta ?? null })
          if (!item.pinned) setPinnedOpen(true)
          try { workspaces?.refresh?.() } catch { /* ignore */ }
          try { sessions.refresh?.() } catch { /* ignore */ }
        } catch (err) {
          const code = err?.code
          const known = typeof code === 'string' && MESSAGES.en[`error.${code}`] !== undefined
          setErrorMsg(known ? t(`error.${code}`) : (err?.message ?? String(err)))
        }
      }

      const startRename = (item) => {
        setRenameDraft(item.rawTitle)
        setRenameError(null)
        setSheet({ type: 'rename', sessionId: item.id })
      }

      const submitRename = async (sessionId) => {
        const trimmed = renameDraft.trim()
        if (trimmed === '' || renaming || typeof sessions?.using !== 'function') return
        setRenaming(true)
        setRenameError(null)
        try {
          const result = await sessions.using(
            sessionId,
            { source: 'workspaceOperation' },
            (reference) => reference.binding.session.rename(trimmed),
          )
          if (result && result.ok === false) {
            throw new Error(result.error?.message || 'Rename failed')
          }
          setSheet(null)
          showToast(t('daily.renamed'))
        } catch (err) {
          setRenameError(err?.message ?? String(err))
        } finally {
          setRenaming(false)
        }
      }

      const toggleUnread = async (item) => {
        setSheet(null)
        if (typeof sessionStatusSvc?.mark !== 'function') return
        try {
          await sessionStatusSvc.mark(item.id, !item.unread)
        } catch {
          showToast(t('daily.markFailed'))
        }
      }

      const forkSession = async (item) => {
        setSheet(null)
        try {
          if (typeof uiWorkspace?.forkSession === 'function') {
            await uiWorkspace.forkSession(item.id, undefined, { allowMigration: false })
          } else if (typeof sessions?.fork === 'function') {
            await sessions.fork({ sessionId: item.id, increaseTitle: true, allowMigration: false })
          } else {
            return
          }
          showToast(t('daily.forked'))
        } catch (err) {
          const code = err?.rpcError?.code ?? err?.code
          if (code === 'session/migration-required') {
            showToast(t('daily.forkRequiresOpen'))
          } else if (code === 'session/fork-unavailable') {
            showToast(t('daily.forkUnavailable'))
          } else {
            showToast(t('daily.forkFailed', { message: err?.message ?? String(err) }))
          }
        }
      }

      const copySessionId = async (item) => {
        setSheet(null)
        const ok = await copyTextToClipboard(item.id)
        showToast(ok ? t('daily.idCopied') : t('daily.idCopyFailed'))
      }

      const syncDiskPin = async (id, pinned) => {
        try {
          const res = await call({ action: 'set-meta', sessionId: id, pinned })
          const next = { ...metaStore.getSnapshot() }
          if (res?.meta === null || res?.meta === undefined) delete next[id]
          else next[id] = res.meta
          metaStore.set(next)
          postMetaBroadcast({ type: 'meta-update', sessionId: id, meta: res?.meta ?? null })
        } catch {
          // Best-effort disk metadata pin sync after native archive/unarchive.
        }
      }

      const restorePins = async (pinIds) => {
        if (!pinIds.length) return
        const pinRunner = typeof uiWorkspace?.pinSession === 'function'
          ? (id) => uiWorkspace.pinSession(id)
          : typeof workspaces?.pinSession === 'function'
            ? (id) => workspaces.pinSession(id)
            : null
        for (const id of pinIds) {
          try {
            if (pinRunner !== null) await pinRunner(id)
            await syncDiskPin(id, true)
          } catch {
            // Best-effort pin restoration after unarchive.
          }
        }
      }

      const archiveSession = async (item, stopActivity = false) => {
        const runner = typeof uiWorkspace?.archiveSession === 'function'
          ? (id, opts) => uiWorkspace.archiveSession(id, opts)
          : typeof workspaces?.archiveSession === 'function'
            ? (id, opts) => workspaces.archiveSession(id, opts)
            : null
        if (runner === null) return
        const wasPinned = item.pinned === true
        if (stopActivity) setArchiving(true)
        else setSheet(null)
        try {
          await runner(item.id, stopActivity ? { stopActivity: true } : undefined)
          if (wasPinned) await syncDiskPin(item.id, false)
          if (stopActivity) setSheet(null)
          const canUndo = typeof uiWorkspace?.unarchiveSession === 'function' || typeof workspaces?.unarchiveSession === 'function'
          showToast(
            t('daily.archived'),
            canUndo ? { label: t('daily.undo'), onClick: () => { void unarchiveSession(item, wasPinned) } } : null,
          )
        } catch (err) {
          const code = err?.rpcError?.code ?? err?.code
          if (!stopActivity && code === 'workspace/session-active') {
            setSheet({ type: 'confirm-archive', sessionId: item.id, title: item.title })
          } else {
            if (stopActivity) setSheet(null)
            showToast(t('daily.archiveFailed', { message: err?.message ?? String(err) }))
          }
        } finally {
          if (stopActivity) setArchiving(false)
        }
      }

      const unarchiveSession = async (item, restorePin = false) => {
        setSheet(null)
        const runner = typeof uiWorkspace?.unarchiveSession === 'function'
          ? (id) => uiWorkspace.unarchiveSession(id)
          : typeof workspaces?.unarchiveSession === 'function'
            ? (id) => workspaces.unarchiveSession(id)
            : null
        if (runner === null) return
        try {
          await runner(item.id)
          if (restorePin) await restorePins([item.id])
          showToast(t('daily.unarchived'))
        } catch (err) {
          showToast(t('daily.archiveFailed', { message: err?.message ?? String(err) }))
        }
      }

      const runBatchUnarchive = async (ids, restorePinIds = []) => {
        const runner = typeof uiWorkspace?.unarchiveSession === 'function'
          ? (id) => uiWorkspace.unarchiveSession(id)
          : typeof workspaces?.unarchiveSession === 'function'
            ? (id) => workspaces.unarchiveSession(id)
            : null
        if (runner === null || !ids.length) return
        setArchiving(true)
        setErrorMsg(null)
        const doneIds = []
        const failedIds = []
        for (const id of ids) {
          try {
            await runner(id)
            doneIds.push(id)
          } catch {
            failedIds.push(id)
          }
        }
        if (restorePinIds.length > 0 && doneIds.length > 0) {
          const doneSet = new Set(doneIds)
          await restorePins(restorePinIds.filter((id) => doneSet.has(id)))
        }
        setArchiving(false)
        lastSelectedIdRef.current = null
        if (failedIds.length > 0) {
          setSelectedIds(new Set(failedIds))
          showToast(t('daily.batchUnarchivePartial', { done: doneIds.length, total: ids.length, failed: failedIds.length }))
        } else {
          setSelectedIds(new Set())
          setSelectMode(false)
          showToast(t('daily.batchUnarchived', { count: doneIds.length }))
        }
      }

      const runBatchArchive = async (ids) => {
        const runner = typeof uiWorkspace?.archiveSession === 'function'
          ? (id, opts) => uiWorkspace.archiveSession(id, opts)
          : typeof workspaces?.archiveSession === 'function'
            ? (id, opts) => workspaces.archiveSession(id, opts)
            : null
        if (runner === null || !ids.length) return
        const pinnedBefore = new Set(allItems.filter((i) => i.pinned).map((i) => i.id))
        setArchiving(true)
        setErrorMsg(null)
        const doneIds = []
        const failedIds = []
        for (const id of ids) {
          try {
            await runner(id)
            doneIds.push(id)
          } catch {
            failedIds.push(id)
          }
        }
        const pinnedDoneIds = doneIds.filter((id) => pinnedBefore.has(id))
        for (const id of pinnedDoneIds) {
          await syncDiskPin(id, false)
        }
        setArchiving(false)
        lastSelectedIdRef.current = null
        const canUndo = typeof uiWorkspace?.unarchiveSession === 'function' || typeof workspaces?.unarchiveSession === 'function'
        const undoAction = doneIds.length > 0 && canUndo
          ? { label: t('daily.undo'), onClick: () => { void runBatchUnarchive(doneIds, pinnedDoneIds) } }
          : null
        if (failedIds.length > 0) {
          setSelectedIds(new Set(failedIds))
          showToast(
            t('daily.batchArchivePartial', { done: doneIds.length, total: ids.length, failed: failedIds.length }),
            undoAction,
          )
        } else {
          setSelectedIds(new Set())
          setSelectMode(false)
          showToast(t('daily.batchArchived', { count: doneIds.length }), undoAction)
        }
      }

      const startEditMeta = (item) => {
        const currentMeta = metaStore.getSnapshot()[item.id]
        setEditTags(item.tags.join(', '))
        setEditNote(item.note)
        setEditBaseUpdatedAt(typeof currentMeta?.updatedAt === 'string' ? currentMeta.updatedAt : null)
        setEditConflict(null)
        setSheet({ type: 'edit', sessionId: item.id })
      }

      const toggleEditTag = (tag) => {
        const current = editTags.split(',').map((s) => s.trim()).filter(Boolean)
        const targetKey = foldForSearch(tag)
        const exists = current.some((tItem) => foldForSearch(tItem) === targetKey)
        const next = exists
          ? current.filter((tItem) => foldForSearch(tItem) !== targetKey)
          : [...current, tag]
        setEditTags(next.join(', '))
      }

      const reloadEditMeta = async (sessionId) => {
        try {
          let latest = editConflict?.current
          if (latest === undefined) {
            const fresh = await call({ action: 'get-meta' })
            if (fresh?.sessions && typeof fresh.sessions === 'object') {
              metaStore.set(fresh.sessions)
              latest = fresh.sessions[sessionId] ?? null
            } else {
              latest = null
            }
          } else {
            const next = { ...metaStore.getSnapshot() }
            if (latest === null) delete next[sessionId]
            else next[sessionId] = latest
            metaStore.set(next)
          }
          setEditTags(Array.isArray(latest?.tags) ? latest.tags.join(', ') : '')
          setEditNote(typeof latest?.note === 'string' ? latest.note : '')
          setEditBaseUpdatedAt(typeof latest?.updatedAt === 'string' ? latest.updatedAt : null)
          setEditConflict(null)
        } catch (err) {
          setErrorMsg(err?.message ?? String(err))
        }
      }

      const saveEditMeta = async (sessionId) => {
        setSavingMeta(true)
        setEditConflict(null)
        try {
          const tags = editTags.split(',').map((s) => s.trim()).filter(Boolean)
          const res = await call({
            action: 'set-meta',
            sessionId,
            tags,
            note: editNote,
            expectedUpdatedAt: editBaseUpdatedAt,
          })
          const next = { ...metaStore.getSnapshot() }
          if (res.meta === null) delete next[sessionId]
          else next[sessionId] = res.meta
          metaStore.set(next)
          postMetaBroadcast({ type: 'meta-update', sessionId, meta: res.meta ?? null })
          setSheet(null)
          setEditConflict(null)
          showToast(t('daily.metaSaved'))
        } catch (err) {
          if (err?.code === 'META_CONFLICT') {
            setEditConflict({ current: err.details?.current ?? undefined })
          } else {
            setErrorMsg(err?.message ?? String(err))
          }
        } finally {
          setSavingMeta(false)
        }
      }

      const exportMarkdown = async (item) => {
        setSheet(null)
        setExportingId(item.id)
        try {
          const response = await fetch(`/api/session.markdown?sessionId=${encodeURIComponent(item.id)}`, {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'text/markdown, text/plain;q=0.9, */*;q=0.1' },
          })
          if (!response.ok) {
            const detail = (await response.text().catch(() => '')).trim()
            throw new Error(detail || `HTTP ${response.status}`)
          }
          const markdown = await response.text()
          const outcome = await triggerMarkdownDownload(markdownFilename(item.title, item.id), markdown)
          if (outcome !== 'cancelled') showToast(t('daily.exportDone'))
        } catch (err) {
          showToast(t('daily.exportFailed', { message: err?.message ?? String(err) }))
        } finally {
          setExportingId(null)
        }
      }

      const armBatchDelete = (ids) => {
        const list = Array.isArray(ids) ? ids.filter(Boolean) : []
        if (!list.length || deleting || archiving) return
        clearBatchDelTimers()
        const seq = ++batchDelSeqRef.current
        setBatchDel({
          phase: 'checking',
          ids: list,
          descendantsCount: 0,
          hostActiveIds: [],
          cooldown: false,
          armSeq: 0,
          error: null,
        })
        const loadPreview = async () => {
          const descendants = new Set()
          const hostActive = new Set()
          let fallbackDescCount = 0
          for (let i = 0; i < list.length; i += 500) {
            const data = await call({ action: 'preview-batch', sessionIds: list.slice(i, i + 500) })
            if (!batchMountedRef.current || batchDelSeqRef.current !== seq) return
            if (Array.isArray(data?.descendants)) {
              for (const d of data.descendants) descendants.add(d)
            } else if (typeof data?.descendantsCount === 'number') {
              fallbackDescCount += data.descendantsCount
            }
            for (const a of Array.isArray(data?.activeIds) ? data.activeIds : []) hostActive.add(a)
          }
          if (!batchMountedRef.current || batchDelSeqRef.current !== seq) return
          const idSet = new Set(list)
          const hasActive = hostActive.size > 0 || allItems.some((i) => idSet.has(i.id) && (i.running || i.liveStatus?.state === 'pending'))
          const cooldownMs = hasActive ? INLINE_ACTIVE_COOLDOWN_MS : INLINE_COOLDOWN_MS
          const disarmMs = hasActive ? INLINE_ACTIVE_DISARM_MS : INLINE_DISARM_MS
          setBatchDel((prev) => ({
            phase: 'armed',
            ids: list,
            descendantsCount: descendants.size + fallbackDescCount,
            hostActiveIds: [...hostActive],
            cooldown: true,
            armSeq: prev.armSeq + 1,
            error: null,
          }))
          batchDelTimersRef.current.cooldown = setTimeout(() => {
            batchDelTimersRef.current.cooldown = null
            if (!batchMountedRef.current || batchDelSeqRef.current !== seq) return
            setBatchDel((prev) => (prev.phase === 'armed' ? { ...prev, cooldown: false } : prev))
          }, cooldownMs)
          batchDelTimersRef.current.disarm = setTimeout(() => {
            batchDelTimersRef.current.disarm = null
            if (!batchMountedRef.current || batchDelSeqRef.current !== seq) return
            resetBatchDelete()
          }, disarmMs)
        }
        loadPreview().catch((err) => {
          if (!batchMountedRef.current || batchDelSeqRef.current !== seq) return
          setBatchDel({
            phase: 'error',
            ids: list,
            descendantsCount: 0,
            hostActiveIds: [],
            cooldown: false,
            armSeq: 0,
            error: err?.message ?? String(err),
          })
        })
      }

      const runBatchDelete = async (ids, stopActivityIds = null) => {
        if (!ids.length) return
        clearBatchDelTimers()
        batchDelSeqRef.current += 1
        setDeleting(true)
        setBatchDel((prev) => ({ ...prev, phase: 'deleting' }))
        setErrorMsg(null)
        const result = await deleteSessionsBatch({
          ids,
          stopActivity: false,
          stopActivityIds,
          clearIfOpen,
          sessions,
        })
        setDeleting(false)
        setSheet(null)
        resetBatchDelete()
        lastSelectedIdRef.current = null
        if (result.failed > 0) {
          const retryIds = Array.isArray(result.failedIds) ? result.failedIds : []
          setSelectedIds(new Set(retryIds))
          if (retryIds.length === 0) setSelectMode(false)
          showToast(t('batch.toastPartial', { done: result.done, total: result.total, failed: result.failed }))
        } else {
          setSelectedIds(new Set())
          setSelectMode(false)
          showToast(t('batch.toastDeleted', { count: result.done }))
        }
      }

      const renderTick = (state) => {
        const mode = state === true ? 'all' : state === false ? 'none' : state
        const cls = mode === 'all'
          ? `${PREFIX}-daily-tick ${PREFIX}-daily-tick-on`
          : mode === 'some'
            ? `${PREFIX}-daily-tick ${PREFIX}-daily-tick-mixed`
            : `${PREFIX}-daily-tick`
        return h('span', {
          className: cls,
          'aria-hidden': true,
        }, mode === 'all'
          ? h(DailyIcon, { name: 'check', size: 12 })
          : mode === 'some'
            ? h(DailyIcon, { name: 'minus', size: 12 })
            : null)
      }

      const renderLiveIndicator = (liveStatus) => {
        if (liveStatus === null) return null
        if (liveStatus.state === 'pending') {
          const labelKey = liveStatus.kind === 'question'
            ? 'daily.status.question'
            : liveStatus.kind === 'plan-review'
              ? 'daily.status.planReview'
              : 'daily.status.approval'
          const label = t(labelKey)
          return [
            h('span', { key: 'dot', className: `${PREFIX}-daily-dot ${PREFIX}-daily-dot-pending`, title: label }),
            h('span', { key: 'badge', className: `${PREFIX}-daily-badge ${PREFIX}-daily-badge-pending` }, label),
          ]
        }
        if (liveStatus.state === 'running') {
          const title = liveStatus.subagents > 0
            ? `${t('daily.status.running')} (${t('daily.status.subagents', { count: liveStatus.subagents })})`
            : t('daily.status.running')
          return [
            h('span', { key: 'dot', className: `${PREFIX}-daily-dot ${PREFIX}-daily-dot-running`, title }),
            liveStatus.subagents > 0
              ? h('span', { key: 'sub', className: `${PREFIX}-daily-badge ${PREFIX}-daily-badge-running`, title },
                  t('daily.status.subagents', { count: liveStatus.subagents }))
              : null,
          ]
        }
        if (liveStatus.state === 'completed') {
          return h('span', {
            className: `${PREFIX}-daily-dot ${PREFIX}-daily-dot-completed`,
            title: t('daily.status.completed'),
          })
        }
        return null
      }

      const renderRow = (item, keyPrefix) => {
        const isCurrent = item.id === currentActiveId
        const isSelected = selectedIds.has(item.id)
        const isSearchResult = trimmedQuery !== ''
        const match = activeContentMatches !== null ? activeContentMatches.get(item.id) : null
        const snippet = match?.snippet ?? null
        const hasSub = item.tags.length > 0 || item.note !== ''

        return h('div', {
          key: `${keyPrefix}:${item.id}`,
          className: `${PREFIX}-daily-row${selectMode ? (isSelected ? ` ${PREFIX}-daily-row-selected` : '') : (isCurrent ? ` ${PREFIX}-daily-row-active` : '')}${isSearchResult ? ` ${PREFIX}-daily-row-result` : ''}`,
        },
          h('button', {
            type: 'button',
            className: `${PREFIX}-daily-open`,
            'aria-pressed': selectMode ? (isSelected ? 'true' : 'false') : undefined,
            'aria-current': !selectMode && isCurrent ? 'true' : undefined,
            title: item.title,
            onClick: (e) => {
              if (selectMode) toggleSelect(item.id, e)
              else openSession(item)
            },
          },
            selectMode && renderTick(isSelected),
            h('div', { className: `${PREFIX}-daily-row-main` },
              h('div', { className: `${PREFIX}-daily-row-top` },
                renderLiveIndicator(item.liveStatus),
                h('span', { className: `${PREFIX}-daily-title` }, item.title),
                h('time', { className: `${PREFIX}-daily-time` }, item.timeLabel)),
              snippet
                ? h('div', { className: `${PREFIX}-daily-snip`, title: snippet },
                    match && match.matchCount > 1 && h('span', { className: `${PREFIX}-daily-match-cnt` }, `${match.matchCount}×`),
                    snippet)
                : hasSub && h('div', { className: `${PREFIX}-daily-sub` },
                    ...item.tags.slice(0, 3).map((tag) => h('span', { key: tag, className: `${PREFIX}-daily-tag` }, `#${tag}`)),
                    item.note !== '' && h('span', { className: `${PREFIX}-daily-note`, title: item.note }, item.note)))),
          !selectMode && h('button', {
            type: 'button',
            className: `${PREFIX}-daily-more-btn`,
            'aria-label': `${item.title} ${t('daily.more')}`,
            'aria-haspopup': 'menu',
            'aria-expanded': sheet?.type === 'more' && sheet.sessionId === item.id ? 'true' : 'false',
            title: t('daily.more'),
            onClick: (e) => {
              e?.stopPropagation?.()
              setSheet({ type: 'more', sessionId: item.id, anchor: readAnchorRect(e) })
            },
          }, h(DailyIcon, { name: 'dots', size: 14 })))
      }

      const forcedOpen = trimmedQuery !== '' || filterMode !== 'all' || selectMode
      const hasActiveFilter = searchScope !== 'quick' || filterMode !== 'all'
      const hasAnyFilterOrQuery = hasActiveFilter || trimmedQuery !== ''
      const selectedCount = selectedIds.size
      const allSelected = allVisibleIds.length > 0 && allVisibleIds.every((id) => selectedIds.has(id))
      const masterTickState = allSelected ? 'all' : selectedCount > 0 ? 'some' : 'none'
      const scopeLabel = searchScope === 'all'
        ? t('daily.scope.all')
        : searchScope === 'messages'
          ? t('daily.scope.messages')
          : t('daily.scope.quick')

      const renderActiveSheet = () => {
        if (sheet === null) return null

        if (sheet.type === 'filters') {
          const scopeOptions = [
            ['quick', t('daily.scope.quick')],
            ['all', t('daily.scope.all')],
            ['messages', t('daily.scope.messages')],
          ]
          const filterOptions = [
            ['all', t('daily.filterAll'), 'list'],
            ['pinned', t('daily.pinned'), 'star'],
            ...(activeCount > 0 || filterMode === 'active'
              ? [['active', activeCount > 0 ? `${t('daily.activeFilter')} (${activeCount})` : t('daily.activeFilter'), 'activity']]
              : []),
            ...(archivedCount > 0 || filterMode === 'archived'
              ? [['archived', archivedCount > 0 ? `${t('daily.archivedFilter')} (${archivedCount})` : t('daily.archivedFilter'), 'archive']]
              : []),
            ...allTags.map((tag) => [`tag:${tag}`, `#${tag}`, 'tag']),
          ]
          return h(DailyPopover, {
            anchor: sheet.anchor,
            wide: true,
            ariaLabel: t('daily.filtersTitle'),
            onClose: closeSheet,
          },
            h('h3', { className: `${PREFIX}-sheet-sec` }, t('daily.scopeHeading')),
            ...scopeOptions.map(([key, label]) => {
              const active = searchScope === key
              return h('button', {
                key,
                type: 'button',
                role: 'menuitemradio',
                className: `${PREFIX}-sheet-choice${active ? ` ${PREFIX}-sheet-choice-active` : ''}`,
                'aria-pressed': active ? 'true' : 'false',
                'aria-checked': active ? 'true' : 'false',
                onClick: () => updateSearchScope(key),
              },
                h(DailyIcon, { name: 'search', size: 16 }),
                h('span', null, label),
                active && h(DailyIcon, { name: 'check', size: 16, className: `${PREFIX}-sheet-check-ico` }))
            }),
            h('hr', { className: `${PREFIX}-popover-sep` }),
            h('h3', { className: `${PREFIX}-sheet-sec` }, t('daily.filterHeading')),
            ...filterOptions.map(([key, label, iconName]) => {
              const active = filterMode === key
              return h('button', {
                key,
                type: 'button',
                role: 'menuitemradio',
                className: `${PREFIX}-sheet-choice${active ? ` ${PREFIX}-sheet-choice-active` : ''}`,
                'aria-pressed': active ? 'true' : 'false',
                'aria-checked': active ? 'true' : 'false',
                onClick: () => updateFilterMode(key),
              },
                h(DailyIcon, { name: iconName, size: 16, className: iconName === 'star' ? `${PREFIX}-daily-star` : undefined }),
                h('span', null, label),
                active && h(DailyIcon, { name: 'check', size: 16, className: `${PREFIX}-sheet-check-ico` }))
            }),
            h('button', {
              type: 'button',
              className: `${PREFIX}-sheet-commit`,
              onClick: closeSheet,
            }, t('daily.close')))
        }

        if (sheet.type === 'more') {
          const item = allItems.find((i) => i.id === sheet.sessionId)
          if (!item) return null
          const canRename = typeof sessions?.using === 'function'
          const canMarkUnread = typeof sessionStatusSvc?.mark === 'function'
          const canFork = typeof uiWorkspace?.forkSession === 'function' || typeof sessions?.fork === 'function'
          const canArchive = typeof uiWorkspace?.archiveSession === 'function' || typeof workspaces?.archiveSession === 'function'
          const canUnarchive = typeof uiWorkspace?.unarchiveSession === 'function' || typeof workspaces?.unarchiveSession === 'function'

          return h(DailyPopover, {
            anchor: sheet.anchor,
            ariaLabel: item.title,
            disabled: inlineDelete.state.phase === 'deleting',
            onClose: closeSheet,
          },
            !item.archived && h('button', {
              type: 'button',
              role: 'menuitem',
              className: `${PREFIX}-sheet-choice`,
              onClick: () => togglePin(item),
            },
              h(DailyIcon, { name: 'star', size: 16, className: item.pinned ? `${PREFIX}-daily-star` : undefined }),
              h('span', null, item.pinned ? t('daily.unpin') : t('daily.pin'))),
            !item.archived && canRename && h('button', {
              type: 'button',
              role: 'menuitem',
              className: `${PREFIX}-sheet-choice`,
              onClick: () => startRename(item),
            },
              h(DailyIcon, { name: 'edit', size: 16 }),
              h('span', null, t('daily.rename'))),
            !item.archived && canMarkUnread && h('button', {
              type: 'button',
              role: 'menuitem',
              className: `${PREFIX}-sheet-choice`,
              disabled: !readingReady,
              onClick: () => { void toggleUnread(item) },
            },
              h(DailyIcon, { name: item.unread ? 'mailOpen' : 'mail', size: 16 }),
              h('span', null, item.unread ? t('daily.markRead') : t('daily.markUnread'))),
            !item.archived && canFork && h('button', {
              type: 'button',
              role: 'menuitem',
              className: `${PREFIX}-sheet-choice`,
              onClick: () => { void forkSession(item) },
            },
              h(DailyIcon, { name: 'fork', size: 16 }),
              h('span', null, t('daily.fork'))),
            !item.archived && h('hr', { className: `${PREFIX}-popover-sep` }),
            !item.archived && h('button', {
              type: 'button',
              role: 'menuitem',
              className: `${PREFIX}-sheet-choice`,
              onClick: () => startEditMeta(item),
            },
              h(DailyIcon, { name: 'tag', size: 16 }),
              h('span', null, t('daily.editMeta'))),
            h('button', {
              type: 'button',
              role: 'menuitem',
              className: `${PREFIX}-sheet-choice`,
              disabled: exportingId === item.id,
              onClick: () => exportMarkdown(item),
            },
              h(DailyIcon, { name: 'save', size: 16 }),
              h('span', null, t('daily.exportMd'))),
            h('button', {
              type: 'button',
              role: 'menuitem',
              className: `${PREFIX}-sheet-choice`,
              onClick: () => { void copySessionId(item) },
            },
              h(DailyIcon, { name: 'copy', size: 16 }),
              h('span', null, t('daily.copyId'))),
            h('hr', { className: `${PREFIX}-popover-sep` }),
            item.archived
              ? canUnarchive && h('button', {
                type: 'button',
                role: 'menuitem',
                className: `${PREFIX}-sheet-choice`,
                onClick: () => { void unarchiveSession(item) },
              },
                h(DailyIcon, { name: 'unarchive', size: 16 }),
                h('span', null, t('daily.unarchive')))
              : canArchive && h('button', {
                type: 'button',
                role: 'menuitem',
                className: `${PREFIX}-sheet-choice`,
                onClick: () => { void archiveSession(item, false) },
              },
                h(DailyIcon, { name: 'archive', size: 16 }),
                h('span', null, t('daily.archive'))),
            renderInlineDeleteRow({
              state: inlineDelete.state,
              seat: localeSeat,
              variant: 'daily',
              icon: h(DailyIcon, { name: 'trash', size: 16 }),
              onArm: inlineDelete.onArm,
              onConfirm: inlineDelete.onConfirm,
              onCancel: inlineDelete.onCancel,
            }))
        }

        if (sheet.type === 'rename') {
          const sessionId = sheet.sessionId
          return h(DailySheet, {
            title: t('daily.renameTitle'),
            closeLabel: t('daily.close'),
            disabled: renaming,
            onClose: closeSheet,
          },
            renameError !== null && h('div', { className: `${PREFIX}-daily-err`, role: 'alert' }, renameError),
            h('label', { className: `${PREFIX}-sheet-field` },
              h('input', {
                type: 'text',
                className: `${PREFIX}-sheet-input`,
                value: renameDraft,
                placeholder: t('daily.renamePlaceholder'),
                disabled: renaming,
                onChange: (e) => setRenameDraft(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' && !renaming && renameDraft.trim() !== '') {
                    e.preventDefault()
                    void submitRename(sessionId)
                  }
                },
              })),
            h('button', {
              type: 'button',
              className: `${PREFIX}-sheet-commit`,
              disabled: renaming || renameDraft.trim() === '',
              onClick: () => { void submitRename(sessionId) },
            }, t('daily.save')))
        }

        if (sheet.type === 'confirm-archive') {
          const targetItem = allItems.find((i) => i.id === sheet.sessionId) ?? { id: sheet.sessionId, title: sheet.title }
          return h(DailySheet, {
            title: t('daily.confirmArchiveTitle'),
            closeLabel: t('daily.close'),
            disabled: archiving,
            onClose: closeSheet,
          },
            h('p', { className: `${PREFIX}-sheet-p` }, t('daily.confirmArchiveNote', { title: sheet.title })),
            h('button', {
              type: 'button',
              className: `${PREFIX}-sheet-choice`,
              disabled: archiving,
              onClick: closeSheet,
            }, t('daily.cancel')),
            h('button', {
              type: 'button',
              className: `${PREFIX}-sheet-commit`,
              disabled: archiving,
              onClick: () => { void archiveSession(targetItem, true) },
            }, t('daily.confirmArchiveAction')))
        }

        if (sheet.type === 'edit') {
          const sessionId = sheet.sessionId
          return h(DailySheet, {
            title: t('daily.editMeta'),
            closeLabel: t('daily.close'),
            disabled: savingMeta,
            onClose: closeSheet,
          },
            editConflict !== null && h('div', { className: `${PREFIX}-daily-conflict`, role: 'alert' },
              h('span', null, t('daily.metaConflict')),
              h('button', {
                type: 'button',
                className: `${PREFIX}-daily-text-btn`,
                disabled: savingMeta,
                onClick: () => { void reloadEditMeta(sessionId) },
              }, t('daily.reloadLatest'))),
            h('label', { className: `${PREFIX}-sheet-field` },
              h('span', null, t('daily.tagsLabel')),
              h('input', {
                type: 'text',
                className: `${PREFIX}-sheet-input`,
                value: editTags,
                placeholder: t('daily.tagsPlaceholder'),
                onChange: (e) => setEditTags(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' && !savingMeta) {
                    e.preventDefault()
                    void saveEditMeta(sessionId)
                  }
                },
              })),
            allTags.length > 0 && h('div', { className: `${PREFIX}-sheet-tags` },
              ...allTags.map((tag) => {
                const picked = editTags.split(',').map((s) => foldForSearch(s.trim())).includes(foldForSearch(tag))
                return h('button', {
                  key: tag,
                  type: 'button',
                  className: `${PREFIX}-sheet-tag-btn`,
                  'aria-pressed': picked ? 'true' : 'false',
                  onClick: () => toggleEditTag(tag),
                }, `#${tag}`)
              })),
            h('label', { className: `${PREFIX}-sheet-field` },
              h('span', null, t('daily.noteLabel')),
              h('textarea', {
                className: `${PREFIX}-sheet-textarea`,
                rows: 3,
                maxLength: 1000,
                value: editNote,
                placeholder: t('daily.notePlaceholder'),
                onChange: (e) => setEditNote(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !savingMeta) {
                    e.preventDefault()
                    void saveEditMeta(sessionId)
                  }
                },
              })),
            h('button', {
              type: 'button',
              className: `${PREFIX}-sheet-commit`,
              disabled: savingMeta,
              onClick: () => saveEditMeta(sessionId),
            }, t('daily.save')))
        }

        return null
      }

      const renderBatchDeleteStrip = () => {
        if (!selectMode || batchDel.phase === 'idle') return null
        if (batchDel.phase === 'checking') {
          return h('div', { className: `${PREFIX}-daily-batch-del` },
            h('div', { className: `${PREFIX}-daily-batch-del-status`, role: 'status' },
              h('span', null, t('inline.checking')),
              h('button', {
                type: 'button',
                className: `${PREFIX}-inline-del-cancel`,
                'aria-label': t('daily.cancel'),
                title: t('daily.cancel'),
                onClick: resetBatchDelete,
              }, h(CloseMiniIcon, { size: 13 }))))
        }
        if (batchDel.phase === 'deleting') {
          return h('div', { className: `${PREFIX}-daily-batch-del` },
            h('div', { className: `${PREFIX}-daily-batch-del-status`, role: 'status' },
              h('span', null, t('inline.deleting'))))
        }
        if (batchDel.phase === 'error') {
          return h('div', { className: `${PREFIX}-daily-batch-del` },
            h('div', { className: `${PREFIX}-daily-batch-del-status ${PREFIX}-daily-batch-del-err`, role: 'alert' },
              h('span', null, t('daily.previewFailed', { message: batchDel.error })),
              h('button', {
                type: 'button',
                className: `${PREFIX}-daily-text-btn`,
                disabled: deleting,
                onClick: () => armBatchDelete(batchDel.ids),
              }, t('daily.retry')),
              h('button', {
                type: 'button',
                className: `${PREFIX}-inline-del-cancel`,
                'aria-label': t('daily.cancel'),
                title: t('daily.cancel'),
                onClick: resetBatchDelete,
              }, h(CloseMiniIcon, { size: 13 }))))
        }
        if (batchDel.phase === 'armed') {
          const idSet = new Set(batchDel.ids)
          const targetItems = allItems.filter((i) => idSet.has(i.id))
          const confirmedIds = targetItems.map((i) => i.id)
          const count = confirmedIds.length
          if (count === 0) return null
          const hostActiveSet = new Set(batchDel.hostActiveIds)
          const activeTargetIds = targetItems
            .filter((i) => i.running || i.liveStatus?.state === 'pending' || hostActiveSet.has(i.id))
            .map((i) => i.id)
          const hasActive = activeTargetIds.length > 0
          const mainText = hasActive
            ? t('inline.batchStopAndDelete', { count })
            : t('inline.batchTapAgain', { count })
          let subText = null
          if (hasActive && batchDel.descendantsCount > 0) {
            subText = t('inline.batchStopsActiveAndDescendants', { active: activeTargetIds.length, descendants: batchDel.descendantsCount })
          } else if (hasActive) {
            subText = t('inline.batchStopsActive', { count: activeTargetIds.length })
          } else if (batchDel.descendantsCount > 0) {
            subText = t('inline.includesDescendants', { count: batchDel.descendantsCount })
          }
          return h('div', { className: `${PREFIX}-daily-batch-del` },
            h('div', {
              className: `${PREFIX}-inline-del-armed${hasActive ? ` ${PREFIX}-inline-del-active` : ''}`,
              role: 'group',
              'aria-label': mainText,
            },
              h('div', { className: `${PREFIX}-inline-del-row` },
                h('button', {
                  type: 'button',
                  className: `${PREFIX}-inline-del-confirm`,
                  'data-cooldown': batchDel.cooldown ? 'true' : 'false',
                  'aria-disabled': batchDel.cooldown ? 'true' : undefined,
                  onClick: () => {
                    if (batchDel.cooldown || deleting || count === 0) return
                    void runBatchDelete(confirmedIds, hasActive ? new Set(activeTargetIds) : null)
                  },
                },
                  hasActive ? h(WarnIcon, { size: 15 }) : h(TrashIcon, { size: 15 }),
                  h('span', { className: `${PREFIX}-inline-del-text` },
                    h('span', { className: `${PREFIX}-inline-del-main` }, mainText),
                    subText !== null ? h('span', { className: `${PREFIX}-inline-del-sub` }, subText) : null)),
                h('button', {
                  type: 'button',
                  className: `${PREFIX}-inline-del-cancel`,
                  'aria-label': t('daily.cancel'),
                  title: t('daily.cancel'),
                  onClick: resetBatchDelete,
                }, h(CloseMiniIcon, { size: 13 }))),
              h('div', {
                key: `batch-bar-${batchDel.armSeq}`,
                className: `${PREFIX}-inline-del-bar`,
                'aria-hidden': true,
              })))
        }
        return null
      }

      const isEmpty = pinnedItems.length === 0 && dayGroups.length === 0 && !searchingContent
      const canBatchArchive = typeof uiWorkspace?.archiveSession === 'function' || typeof workspaces?.archiveSession === 'function'
      const canBatchUnarchive = typeof uiWorkspace?.unarchiveSession === 'function' || typeof workspaces?.unarchiveSession === 'function'
      const batchDeleteActive = batchDel.phase === 'armed' || batchDel.phase === 'checking'

      return h('div', { className: `${PREFIX}-daily` },
        // Clean header: Sessions + Select, or [tick] N selected + icon actions | Cancel in Select mode
        h('div', { className: `${PREFIX}-daily-top${selectMode ? ` ${PREFIX}-daily-top-select` : ''}` },
          selectMode
            ? [
                h('button', {
                  key: 'master',
                  type: 'button',
                  role: 'checkbox',
                  className: `${PREFIX}-daily-master-btn`,
                  'aria-checked': masterTickState === 'all' ? 'true' : masterTickState === 'some' ? 'mixed' : 'false',
                  'aria-label': selectedCount > 0 ? t('daily.deselectAll') : t('daily.selectAll'),
                  title: selectedCount > 0 ? t('daily.deselectAll') : t('daily.selectAll'),
                  disabled: (allVisibleIds.length === 0 && selectedCount === 0) || deleting || archiving,
                  onClick: () => {
                    resetBatchDelete()
                    lastSelectedIdRef.current = null
                    setSelectedIds(selectedCount > 0 ? new Set() : new Set(allVisibleIds))
                  },
                },
                  renderTick(masterTickState),
                  h('span', { className: `${PREFIX}-daily-master-label` }, t('daily.selectedCount', { count: selectedCount }))),
                h('div', { key: 'actions', className: `${PREFIX}-daily-top-actions` },
                  filterMode === 'archived'
                    ? canBatchUnarchive && h('button', {
                      type: 'button',
                      className: `${PREFIX}-daily-action-btn`,
                      'aria-label': selectedCount > 0 ? `${t('daily.unarchiveShort')} (${selectedCount})` : t('daily.unarchiveShort'),
                      title: selectedCount > 0 ? `${t('daily.unarchiveShort')} (${selectedCount})` : t('daily.unarchiveShort'),
                      disabled: selectedCount === 0 || deleting || archiving,
                      onClick: () => { void runBatchUnarchive([...selectedIds]) },
                    }, h(DailyIcon, { name: 'unarchive', size: 16 }))
                    : canBatchArchive && h('button', {
                      type: 'button',
                      className: `${PREFIX}-daily-action-btn`,
                      'aria-label': selectedCount > 0 ? `${t('daily.archiveShort')} (${selectedCount})` : t('daily.archiveShort'),
                      title: selectedCount > 0 ? `${t('daily.archiveShort')} (${selectedCount})` : t('daily.archiveShort'),
                      disabled: selectedCount === 0 || deleting || archiving,
                      onClick: () => { void runBatchArchive([...selectedIds]) },
                    }, h(DailyIcon, { name: 'archive', size: 16 })),
                  h('button', {
                    type: 'button',
                    className: `${PREFIX}-daily-action-btn ${PREFIX}-daily-action-danger${batchDeleteActive ? ` ${PREFIX}-daily-action-armed` : ''}`,
                    'aria-label': selectedCount > 0 ? `${t('daily.delete')} (${selectedCount})` : t('daily.delete'),
                    'aria-pressed': batchDeleteActive ? 'true' : undefined,
                    title: selectedCount > 0 ? `${t('daily.delete')} (${selectedCount})` : t('daily.delete'),
                    disabled: selectedCount === 0 || deleting || archiving,
                    onClick: () => {
                      if (batchDeleteActive) resetBatchDelete()
                      else armBatchDelete([...selectedIds])
                    },
                  }, h(DailyIcon, { name: 'trash', size: 16 })),
                  h('span', { className: `${PREFIX}-daily-divider`, 'aria-hidden': true }),
                  h('button', {
                    type: 'button',
                    className: `${PREFIX}-daily-text-btn ${PREFIX}-daily-text-neutral`,
                    disabled: deleting || archiving,
                    onClick: () => {
                      resetBatchDelete()
                      setSelectMode(false)
                      setSelectedIds(new Set())
                      lastSelectedIdRef.current = null
                      setSheet(null)
                      setEditConflict(null)
                    },
                  }, t('daily.cancel'))),
              ]
            : [
                h('h2', { key: 'title', className: `${PREFIX}-daily-heading` }, t('daily.title')),
                h('button', {
                  key: 'select',
                  type: 'button',
                  className: `${PREFIX}-daily-text-btn`,
                  onClick: () => {
                    setSelectMode(true)
                    setSelectedIds(new Set())
                    lastSelectedIdRef.current = null
                    setSheet(null)
                    setEditConflict(null)
                  },
                }, h(DailyIcon, { name: 'select', size: 14 }), t('daily.select')),
              ]),

        renderBatchDeleteStrip(),

        // Search input + filter sliders icon button
        h('div', { className: `${PREFIX}-daily-search` },
          h('span', { className: `${PREFIX}-daily-search-icon` }, h(DailyIcon, { name: 'search', size: 14 })),
          h('input', {
            type: 'search',
            className: `${PREFIX}-daily-search-input`,
            value: query,
            autoComplete: 'off',
            placeholder: t('daily.search'),
            'aria-label': t('daily.search'),
            onChange: (e) => updateQuery(e.target.value),
          }),
          h('button', {
            type: 'button',
            className: `${PREFIX}-daily-icon-btn${hasActiveFilter ? ` ${PREFIX}-daily-icon-active` : ''}`,
            'aria-label': t('daily.filtersTitle'),
            'aria-haspopup': 'menu',
            'aria-expanded': sheet?.type === 'filters' ? 'true' : 'false',
            title: t('daily.filtersTitle'),
            onClick: (e) => setSheet({ type: 'filters', anchor: readAnchorRect(e) }),
          }, h(DailyIcon, { name: 'sliders', size: 15 }))),

        // Removable active scope / filter chips (only shown when non-default)
        hasActiveFilter && h('div', { className: `${PREFIX}-daily-mode` },
          searchScope !== 'quick' && h('button', {
            type: 'button',
            className: `${PREFIX}-daily-mode-chip`,
            onClick: () => updateSearchScope('quick'),
          }, scopeLabel, h(DailyIcon, { name: 'x', size: 12 })),
          filterMode !== 'all' && h('button', {
            type: 'button',
            className: `${PREFIX}-daily-mode-chip`,
            onClick: () => updateFilterMode('all'),
          },
            filterMode === 'pinned'
              ? t('daily.pinned')
              : filterMode === 'active'
                ? t('daily.activeFilter')
                : filterMode === 'archived'
                  ? t('daily.archivedFilter')
                  : `#${filterMode.slice(4)}`,
            h(DailyIcon, { name: 'x', size: 12 }))),

        // Scrollable single-column list
        h('div', { className: `${PREFIX}-daily-body` },
          errorMsg && h('div', { className: `${PREFIX}-daily-err`, role: 'alert' }, errorMsg),
          activeSearchError && h('div', { className: `${PREFIX}-daily-err`, role: 'alert' }, activeSearchError),
          activeSearchUnavailable && h('div', { className: `${PREFIX}-daily-status`, role: 'status' }, activeSearchUnavailable),
          !searchingContent && activeSearchIncomplete && h('div', { className: `${PREFIX}-daily-status`, role: 'status' }, activeSearchIncomplete),
          !searchingContent && activeSearchMore && h('div', { className: `${PREFIX}-daily-status`, role: 'status' }, activeSearchMore),
          searchingContent && h('div', { className: `${PREFIX}-daily-status`, role: 'status' },
            indexingNative
              ? t('daily.indexing')
              : t('daily.searching')),

          // Pinned section (deduplicated from day groups)
          pinnedItems.length > 0 && (() => {
            const isOpen = forcedOpen || pinnedOpen
            const pinIds = pinnedItems.map((i) => i.id)
            const pinSelectedCount = pinIds.reduce((acc, id) => acc + (selectedIds.has(id) ? 1 : 0), 0)
            const pinTickState = pinSelectedCount === 0 ? 'none' : pinSelectedCount === pinIds.length ? 'all' : 'some'
            return h('section', { className: `${PREFIX}-daily-sec` },
              h('button', {
                type: 'button',
                className: `${PREFIX}-daily-sec-btn`,
                disabled: !selectMode && forcedOpen,
                'aria-pressed': selectMode ? (pinTickState === 'all' ? 'true' : pinTickState === 'some' ? 'mixed' : 'false') : undefined,
                'aria-expanded': !selectMode && !forcedOpen ? (isOpen ? 'true' : 'false') : undefined,
                onClick: () => {
                  if (selectMode) toggleGroupSelect(pinIds)
                  else if (!forcedOpen) setPinnedOpen((v) => !v)
                },
              },
                selectMode ? renderTick(pinTickState) : h(DailyIcon, { name: 'star', size: 13, className: `${PREFIX}-daily-star` }),
                h('span', null, t('daily.pinned')),
                h('span', { className: `${PREFIX}-daily-sec-num` }, `(${pinnedItems.length})`),
                !selectMode && !forcedOpen && h(DailyIcon, { name: 'down', size: 13, className: `${PREFIX}-daily-arrow` })),
              isOpen && h('div', { className: `${PREFIX}-daily-list` },
                ...pinnedItems.map((item) => renderRow(item, 'pin'))))
          })(),

          // Date-grouped unpinned sessions (no per-day trash icon in normal mode)
          isEmpty
            ? h('div', { className: `${PREFIX}-daily-empty` },
                h('span', null, t('daily.empty')),
                hasAnyFilterOrQuery && h('button', {
                  type: 'button',
                  className: `${PREFIX}-daily-text-btn`,
                  onClick: clearAllFilters,
                }, t('daily.clearFilters')))
            : dayGroups.map((group) => {
              const isOpen = forcedOpen || (toggledDays[group.dayKey] ?? group.isToday)
              const groupIds = group.items.map((i) => i.id)
              const groupSelectedCount = groupIds.reduce((acc, id) => acc + (selectedIds.has(id) ? 1 : 0), 0)
              const groupTickState = groupIds.length > 0 && groupSelectedCount === groupIds.length
                ? 'all'
                : groupSelectedCount > 0
                  ? 'some'
                  : 'none'
              return h('section', { key: group.dayKey, className: `${PREFIX}-daily-sec` },
                h('button', {
                  type: 'button',
                  className: `${PREFIX}-daily-sec-btn`,
                  disabled: !selectMode && forcedOpen,
                  'aria-pressed': selectMode ? (groupTickState === 'all' ? 'true' : groupTickState === 'some' ? 'mixed' : 'false') : undefined,
                  'aria-expanded': !selectMode && !forcedOpen ? (isOpen ? 'true' : 'false') : undefined,
                  onClick: () => {
                    if (selectMode) toggleGroupSelect(groupIds)
                    else if (!forcedOpen) setToggledDays((prev) => ({ ...prev, [group.dayKey]: !isOpen }))
                  },
                },
                  selectMode && renderTick(groupTickState),
                  h('span', null, group.label),
                  h('span', { className: `${PREFIX}-daily-sec-num` }, `(${group.items.length})`),
                  !selectMode && !forcedOpen && h(DailyIcon, { name: 'down', size: 13, className: `${PREFIX}-daily-arrow` })),
                isOpen && h('div', { className: `${PREFIX}-daily-list` },
                  ...group.items.map((item) => renderRow(item, group.dayKey))))
            })),

        // Active modal sheet (filters / row actions / tags & note editor / delete confirmation)
        renderActiveSheet())
    }

    return { apply, inject: ['slots', 'sessions'] }
  },
})
