/**
 * dsh-session-wipe — browser half.
 *
 * One destructive row in every sidebar session "..." menu and the frame-wide
 * confirmation dialog that row requests.
 *
 * Design notes:
 *  - No `@deepseek-ai/dsh-client-ui-primitives` import. The whole surface is
 *    plain React plus one package-owned <style> element, so a renamed or
 *    removed primitive export cannot break this entry.
 *  - The menu row only raises a request; the dialog lives in `shell.overlay`,
 *    which survives the menu unmounting on select.
 *  - The dialog asks the host for a preview first, so the user sees exactly
 *    what will be removed (path, size, sub-sessions, running work) before
 *    anything is written.
 *
 * @module dsh-session-wipe/client
 */

window.__ModuleLoader__.load({
  id: 'dsh-session-wipe',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const NS = 'session-wipe'
    const ROUTE = '/api/session-wipe'
    const PREFIX = 'dspurge'

    const MESSAGES = {
      en: {
        'menu.delete': 'Delete permanently…',
        'dialog.title': 'Delete session permanently?',
        'dialog.loading': 'Inspecting the session…',
        'dialog.loadFailed': 'Could not inspect this session: {message}',
        'dialog.session': 'Session',
        'dialog.path': 'Log directory',
        'dialog.size': 'Size on disk',
        'dialog.subagents': 'Sub-sessions deleted with it',
        'dialog.noLog': 'No log directory on disk (leftover accounting only)',
        'dialog.activity': 'Running work',
        'dialog.resident': 'Still loaded in this DSH process',
        'dialog.removes': 'Removes: the conversation log, the projection cache, workspace membership, pin/archive state, scheduled reminders bound to this session, its spill files, and a search-index reconciliation. Files the session created in your workspace are kept; attachments shared with other sessions are kept.',
        'dialog.ack': 'I understand this cannot be undone',
        'dialog.force': 'Release it from memory first (needed while DSH still holds the session)',
        'dialog.stop': 'Stop its running work, then delete',
        'dialog.cancel': 'Cancel',
        'dialog.confirm': 'Delete permanently',
        'dialog.busy': 'Deleting…',
        'error.SESSION_LOADED': 'DSH still holds this session. Tick “Release it from memory first” and try again.',
        'error.SESSION_RELEASE_FAILED': 'The session could not be released. Close its tab and retry, or restart DSH.',
        'error.SESSION_ACTIVE': 'This session is still running work. Tick “Stop its running work” and try again.',
        'error.SESSION_STILL_ACTIVE': 'Work did not stop in time. Retry once it settles.',
        'error.SESSION_PENDING': 'This session still has unmaterialized content. Retry shortly.',
        'error.SESSION_NOT_FOUND': 'No session record was found; it may already be gone.',
        'error.DELETE_IN_PROGRESS': 'This session is already being deleted.',
        'error.SESSION_LIST_FAILED': 'The stored session list could not be read. Nothing was changed.',
        'error.ARTIFACT_BUSY': 'A session directory is busy. Close anything using it and retry.',
        'error.ARTIFACT_SYMLINK': 'Refused because the session directory is a symbolic link.',
        'error.ARTIFACT_NOT_RESOLVED': 'The session is listed, but its log directory could not be found. Nothing was changed.',
        'error.HTTP_404': 'The Session wipe host service is not loaded yet. Restart DSH once to finish activating this plugin.',
        'error.META_CONFLICT': 'Session metadata was updated on another device.',
        'toast.deleted': 'Session permanently deleted',
        'toast.cleaned': 'Leftover session records cleared',
        'toast.partial': 'Deleted, but some session data could not be removed. See the host log.',
        'settings.title': 'Display language',
        'settings.desc': 'Language for the plugin summary, delete menu, confirmation dialog, and notifications.',
        'settings.auto': 'Auto (DSH)',
        'settings.saved': 'Language saved',
        'settings.saveFailed': 'Could not save language: {message}',
        'settings.sidebarTitle': 'Left sidebar view',
        'settings.sidebarDesc': 'Optionally replace the default left sidebar with the Daily view. You can switch back at any time.',
        'settings.sidebarNative': 'Native (DSH default)',
        'settings.sidebarDaily': 'Daily view',
        'settings.sidebarSaved': 'Left sidebar updated',
        'settings.sidebarSaveFailed': 'Could not update sidebar: {message}',
        'settings.indexTitle': 'Search index',
        'settings.indexDesc': 'Conversations are indexed on demand when searching message content. Rebuild or clear the cache here if needed.',
        'settings.indexSessions': 'Indexed sessions',
        'settings.indexSize': 'Cache size',
        'settings.indexStatus': 'Status',
        'settings.indexLoading': 'Checking index…',
        'settings.indexReady': 'Up to date',
        'settings.indexPending': '{count} not indexed yet',
        'settings.indexRebuilding': 'Rebuilding {indexed}/{total}…',
        'settings.indexRebuild': 'Rebuild',
        'settings.indexClear': 'Clear cache',
        'settings.indexRebuilt': 'Search index rebuilt',
        'settings.indexCleared': 'Search index cleared',
        'settings.indexFailed': 'Index action failed: {message}',
        'settings.aboutTitle': 'About this plugin',
        'settings.useLabel': 'How to use',
        'settings.use': 'Open any session’s “…” menu in the sidebar and choose “Delete permanently…”. Review the preview, confirm, and delete.',
        'settings.removesLabel': 'Removes',
        'settings.removes': 'Conversation log directory, projection cache, workspace membership, pin/archive state, scheduled reminders bound to the session, spill files, subagent descendants, and search-index rows.',
        'settings.keepsLabel': 'Keeps',
        'settings.keeps': 'Files created in your workspace, shared attachments, and independent forked sessions.',
        'settings.noteLabel': 'Safety',
        'settings.note': 'No undo. A loaded session requires ticking “Release it from memory first”; running work requires ticking “Stop its running work”.',
        'menu.deleteAll': 'Delete all sessions…',
        'batch.title': 'Delete all sessions permanently?',
        'batch.count': '{count} sessions in “{name}”',
        'batch.confirm': 'Delete all ({count})',
        'batch.busy': 'Deleting {done} / {total}…',
        'batch.toastDeleted': '{count} sessions permanently deleted',
        'batch.toastPartial': 'Deleted {done} / {total} sessions ({failed} failed)',
        'daily.nav': 'Daily',
        'daily.desc': 'Browse sessions by day, search inside conversations, pin, tag, and export Markdown.',
        'daily.title': 'Daily sessions',
        'daily.search': 'Search sessions…',
        'daily.scope.quick': 'Quick',
        'daily.scope.all': 'All',
        'daily.scope.messages': 'Messages',
        'daily.scopeTitle': 'Switch search scope: Quick (titles, tags, notes) → All (+ messages) → Messages only',
        'daily.searching': 'Searching content…',
        'daily.indexing': 'Indexing conversations {indexed}/{total}…',
        'daily.searchFailed': 'Content search failed: {message}',
        'daily.all': 'All',
        'daily.pinned': 'Pinned',
        'daily.today': 'Today',
        'daily.yesterday': 'Yesterday',
        'daily.empty': 'No sessions found',
        'daily.untitled': 'Untitled',
        'daily.select': 'Select',
        'daily.selectAll': 'All',
        'daily.cancel': 'Cancel',
        'daily.delete': 'Delete',
        'daily.confirmDelete': 'Delete permanently?',
        'daily.deleting': 'Deleting…',
        'daily.more': 'Actions',
        'daily.pin': 'Pin',
        'daily.unpin': 'Unpin',
        'daily.editMeta': 'Tags & note',
        'daily.tagsLabel': 'Tags (comma-separated)',
        'daily.tagsPlaceholder': 'docker, bug, idea',
        'daily.noteLabel': 'Short note',
        'daily.notePlaceholder': 'Optional 1-line note…',
        'daily.save': 'Save',
        'daily.metaConflict': 'Updated on another device. Reload before saving.',
        'daily.reloadLatest': 'Reload',
        'daily.exportMd': 'Export .md',
        'daily.exportDone': 'Markdown exported',
        'daily.exportFailed': 'Export failed: {message}',
        'daily.metaSaved': 'Saved',
        'daily.status.approval': 'Approval',
        'daily.status.question': 'Input',
        'daily.status.planReview': 'Plan',
        'daily.status.running': 'Running',
        'daily.status.subagents': '+{count}',
        'daily.status.completed': 'Done',
        'daily.newSession': '+ New',
        'daily.newSessionTitle': 'Start a new session',
        'daily.switchNative': 'Native',
        'daily.switchNativeTitle': 'Switch back to DSH native sidebar',
      },
      zh: {
        'menu.delete': '彻底删除…',
        'dialog.title': '彻底删除会话？',
        'dialog.loading': '正在检查会话…',
        'dialog.loadFailed': '无法检查该会话：{message}',
        'dialog.session': '会话',
        'dialog.path': '日志目录',
        'dialog.size': '占用空间',
        'dialog.subagents': '同时删除的子会话',
        'dialog.noLog': '磁盘上没有日志目录（仅清理残留记账）',
        'dialog.activity': '正在运行的工作',
        'dialog.resident': '仍驻留在当前 DSH 进程中',
        'dialog.removes': '将删除：会话日志、投影缓存、工作区归属、置顶/归档状态、绑定到该会话的定时提醒、其溢出文件，并触发一次搜索索引对账。会话在工作区里生成的文件会保留；与其他会话共享的附件会保留。',
        'dialog.ack': '我已了解此操作不可恢复',
        'dialog.force': '先从内存中释放（DSH 仍持有该会话时需要）',
        'dialog.stop': '先停止其正在运行的工作，再删除',
        'dialog.cancel': '取消',
        'dialog.confirm': '彻底删除',
        'dialog.busy': '正在删除…',
        'error.SESSION_LOADED': 'DSH 仍持有该会话。请勾选「先从内存中释放」后重试。',
        'error.SESSION_RELEASE_FAILED': '无法释放该会话。请关闭其标签页后重试，或重启 DSH。',
        'error.SESSION_ACTIVE': '该会话仍有正在运行的工作。请勾选「先停止其正在运行的工作」后重试。',
        'error.SESSION_STILL_ACTIVE': '工作未在预期时间内停止，请稍后重试。',
        'error.SESSION_PENDING': '该会话还有未落盘的内容，请稍后重试。',
        'error.SESSION_NOT_FOUND': '未找到会话记录，可能已被删除。',
        'error.DELETE_IN_PROGRESS': '该会话正在被删除中。',
        'error.SESSION_LIST_FAILED': '无法读取已存储的会话列表，未做任何更改。',
        'error.ARTIFACT_BUSY': '会话目录被占用。请关闭占用它的程序后重试。',
        'error.ARTIFACT_SYMLINK': '会话目录是符号链接，已拒绝删除。',
        'error.ARTIFACT_NOT_RESOLVED': '已找到会话记录，但未能定位其日志目录。未做任何更改。',
        'error.HTTP_404': 'Session wipe 的宿主服务尚未加载。请重启一次 DSH 以完成启用。',
        'error.META_CONFLICT': '该会话的元数据已在其他设备上更新。',
        'toast.deleted': '已彻底删除会话',
        'toast.cleaned': '已清理残留的会话记录',
        'toast.partial': '已删除，但部分会话数据未能移除，详情见宿主日志。',
        'settings.title': '显示语言',
        'settings.desc': '用于插件说明、删除菜单、确认弹窗和通知的显示语言。',
        'settings.auto': '自动（跟随 DSH）',
        'settings.saved': '语言已保存',
        'settings.saveFailed': '无法保存语言：{message}',
        'settings.sidebarTitle': '左侧边栏视图',
        'settings.sidebarDesc': '可选将默认左侧边栏替换为按日视图，随时可以切回原生视图。',
        'settings.sidebarNative': '原生（DSH 默认）',
        'settings.sidebarDaily': '按日视图',
        'settings.sidebarSaved': '左侧边栏已更新',
        'settings.sidebarSaveFailed': '无法更新侧边栏：{message}',
        'settings.indexTitle': '搜索索引',
        'settings.indexDesc': '搜索对话正文时按需建立缓存。如有需要，可在此重建或清空缓存。',
        'settings.indexSessions': '已索引会话',
        'settings.indexSize': '缓存大小',
        'settings.indexStatus': '状态',
        'settings.indexLoading': '正在检查索引…',
        'settings.indexReady': '已是最新',
        'settings.indexPending': '{count} 个尚未索引',
        'settings.indexRebuilding': '正在重建 {indexed}/{total}…',
        'settings.indexRebuild': '重建索引',
        'settings.indexClear': '清空缓存',
        'settings.indexRebuilt': '搜索索引已重建',
        'settings.indexCleared': '搜索索引已清空',
        'settings.indexFailed': '索引操作失败：{message}',
        'settings.aboutTitle': '插件说明',
        'settings.useLabel': '使用方法',
        'settings.use': '在侧边栏中打开任意会话的「…」菜单并选择「彻底删除…」，查看预览并确认后删除。',
        'settings.removesLabel': '会删除',
        'settings.removes': '会话日志目录、投影缓存、工作区归属、置顶/归档状态、绑定的定时提醒、溢出文件、子会话以及搜索索引记录。',
        'settings.keepsLabel': '会保留',
        'settings.keeps': '会话在工作区里生成的文件、与其他会话共享的附件，以及独立的分支（fork）会话。',
        'settings.noteLabel': '安全提示',
        'settings.note': '操作不可撤销。仍驻留内存的会话需勾选「先从内存中释放」；正在运行的工作需勾选「先停止其正在运行的工作」。',
        'menu.deleteAll': '彻底删除所有会话…',
        'batch.title': '彻底删除所有会话？',
        'batch.count': '「{name}」中的 {count} 个会话',
        'batch.confirm': '全部彻底删除 ({count})',
        'batch.busy': '正在删除 {done} / {total}…',
        'batch.toastDeleted': '已彻底删除 {count} 个会话',
        'batch.toastPartial': '已删除 {done} / {total} 个会话（{failed} 个失败）',
        'daily.nav': '按日',
        'daily.desc': '按日期浏览会话、搜索对话正文、固定、打标签与导出 Markdown。',
        'daily.title': '按日会话',
        'daily.search': '搜索会话…',
        'daily.scope.quick': '快速',
        'daily.scope.all': '全部',
        'daily.scope.messages': '正文',
        'daily.scopeTitle': '切换搜索范围：快速（标题、标签、备注）→ 全部（含正文）→ 仅正文',
        'daily.searching': '正在搜索正文…',
        'daily.indexing': '正在建立正文索引 {indexed}/{total}…',
        'daily.searchFailed': '正文搜索失败：{message}',
        'daily.all': '全部',
        'daily.pinned': '已固定',
        'daily.today': '今天',
        'daily.yesterday': '昨天',
        'daily.empty': '未找到会话',
        'daily.untitled': '未命名',
        'daily.select': '选择',
        'daily.selectAll': '全选',
        'daily.cancel': '取消',
        'daily.delete': '删除',
        'daily.confirmDelete': '永久删除？',
        'daily.deleting': '正在删除…',
        'daily.more': '操作',
        'daily.pin': '固定',
        'daily.unpin': '取消固定',
        'daily.editMeta': '标签与备注',
        'daily.tagsLabel': '标签（逗号分隔）',
        'daily.tagsPlaceholder': 'docker, bug, 想法',
        'daily.noteLabel': '简短备注',
        'daily.notePlaceholder': '可选的一句话备注…',
        'daily.save': '保存',
        'daily.metaConflict': '已在其他设备上更新，请先重新加载再保存。',
        'daily.reloadLatest': '重新加载',
        'daily.exportMd': '导出 .md',
        'daily.exportDone': '已导出 Markdown',
        'daily.exportFailed': '导出失败：{message}',
        'daily.metaSaved': '已保存',
        'daily.status.approval': '待审批',
        'daily.status.question': '待回答',
        'daily.status.planReview': '待审核',
        'daily.status.running': '运行中',
        'daily.status.subagents': '+{count}',
        'daily.status.completed': '已完成',
        'daily.newSession': '+ 新建',
        'daily.newSessionTitle': '新建会话',
        'daily.switchNative': '原生',
        'daily.switchNativeTitle': '切换回 DSH 原生侧边栏',
      },
      tr: {
        'menu.delete': 'Kalıcı olarak sil…',
        'dialog.title': 'Oturum kalıcı olarak silinsin mi?',
        'dialog.loading': 'Oturum inceleniyor…',
        'dialog.loadFailed': 'Oturum incelenemedi: {message}',
        'dialog.session': 'Oturum',
        'dialog.path': 'Log dizini',
        'dialog.size': 'Diskteki boyut',
        'dialog.subagents': 'Birlikte silinecek alt oturum',
        'dialog.noLog': 'Diskte log dizini yok (yalnızca artık kayıtlar temizlenir)',
        'dialog.activity': 'Çalışan iş',
        'dialog.resident': 'Hâlâ bu DSH sürecinde yüklü',
        'dialog.removes': 'Silinecekler: konuşma logu, projeksiyon önbelleği, çalışma alanı üyeliği, sabitle/arşiv durumu, bu oturuma bağlı zamanlanmış hatırlatmalar, taşma dosyaları ve bir arama dizini uzlaştırması. Oturumun çalışma alanında oluşturduğu dosyalar korunur; diğer oturumlarla paylaşılan ekler korunur.',
        'dialog.ack': 'Bunun geri alınamayacağını anladım',
        'dialog.force': 'Önce bellekten serbest bırak (DSH oturumu hâlâ tutuyorsa gerekir)',
        'dialog.stop': 'Çalışan işini durdur, sonra sil',
        'dialog.cancel': 'Vazgeç',
        'dialog.confirm': 'Kalıcı olarak sil',
        'dialog.busy': 'Siliniyor…',
        'error.SESSION_LOADED': 'DSH bu oturumu hâlâ tutuyor. “Önce bellekten serbest bırak” seçeneğini işaretleyip tekrar dene.',
        'error.SESSION_RELEASE_FAILED': 'Oturum serbest bırakılamadı. Sekmesini kapatıp tekrar dene veya DSH’yi yeniden başlat.',
        'error.SESSION_ACTIVE': 'Bu oturumda hâlâ çalışan iş var. “Çalışan işini durdur” seçeneğini işaretleyip tekrar dene.',
        'error.SESSION_STILL_ACTIVE': 'İş zamanında durmadı. Oturduktan sonra tekrar dene.',
        'error.SESSION_PENDING': 'Bu oturumun henüz diske yazılmamış içeriği var. Kısa süre sonra tekrar dene.',
        'error.SESSION_NOT_FOUND': 'Oturum kaydı bulunamadı; zaten silinmiş olabilir.',
        'error.DELETE_IN_PROGRESS': 'Bu oturum zaten siliniyor.',
        'error.SESSION_LIST_FAILED': 'Saklanan oturum listesi okunamadı. Hiçbir şey değiştirilmedi.',
        'error.ARTIFACT_BUSY': 'Oturum dizini meşgul. Onu kullanan şeyi kapatıp tekrar dene.',
        'error.ARTIFACT_SYMLINK': 'Oturum dizini sembolik bağlantı olduğu için silme reddedildi.',
        'error.ARTIFACT_NOT_RESOLVED': 'Oturum kayıtlı ama log dizini bulunamadı. Hiçbir şey değiştirilmedi.',
        'error.HTTP_404': 'Session wipe eklentisinin host tarafı henüz yüklenmedi. Kurulumu tamamlamak için DSH’yi bir kez yeniden başlat.',
        'error.META_CONFLICT': 'Oturum bilgileri başka bir cihazda güncellendi.',
        'toast.deleted': 'Oturum kalıcı olarak silindi',
        'toast.cleaned': 'Kalan oturum kayıtları temizlendi',
        'toast.partial': 'Silindi, ancak bazı oturum verileri kaldırılamadı. Host log’una bak.',
        'settings.title': 'Görüntüleme dili',
        'settings.desc': 'Eklenti açıklaması, silme menüsü, onay penceresi ve bildirimler için kullanılacak dil.',
        'settings.auto': 'Otomatik (DSH)',
        'settings.saved': 'Dil kaydedildi',
        'settings.saveFailed': 'Dil kaydedilemedi: {message}',
        'settings.sidebarTitle': 'Sol kenar çubuğu görünümü',
        'settings.sidebarDesc': 'İsteğe bağlı olarak varsayılan sol kenar çubuğu yerine Günlük görünümü kullan. İstediğin zaman geri dönebilirsin.',
        'settings.sidebarNative': 'Yerel (DSH varsayılanı)',
        'settings.sidebarDaily': 'Günlük görünüm',
        'settings.sidebarSaved': 'Sol kenar çubuğu güncellendi',
        'settings.sidebarSaveFailed': 'Kenar çubuğu güncellenemedi: {message}',
        'settings.indexTitle': 'Arama indeksi',
        'settings.indexDesc': 'Mesaj içi arama yapılırken konuşmalar isteğe bağlı indekslenir. Gerekirse önbelleği buradan yeniden oluşturabilir veya temizleyebilirsin.',
        'settings.indexSessions': 'İndekslenen oturum',
        'settings.indexSize': 'Önbellek boyutu',
        'settings.indexStatus': 'Durum',
        'settings.indexLoading': 'İndeks kontrol ediliyor…',
        'settings.indexReady': 'Güncel',
        'settings.indexPending': '{count} oturum henüz indekslenmedi',
        'settings.indexRebuilding': 'Yeniden oluşturuluyor {indexed}/{total}…',
        'settings.indexRebuild': 'Yeniden oluştur',
        'settings.indexClear': 'Önbelleği temizle',
        'settings.indexRebuilt': 'Arama indeksi yeniden oluşturuldu',
        'settings.indexCleared': 'Arama indeksi temizlendi',
        'settings.indexFailed': 'İndeks işlemi başarısız: {message}',
        'settings.aboutTitle': 'Eklenti hakkında',
        'settings.useLabel': 'Nasıl kullanılır',
        'settings.use': 'Kenar çubuğunda herhangi bir oturumun “…” menüsünü açıp “Kalıcı olarak sil…” seçeneğini seç. Önizlemeyi kontrol edip onay kutusunu işaretleyerek sil.',
        'settings.removesLabel': 'Silinenler',
        'settings.removes': 'Konuşma log dizini, projeksiyon önbelleği, çalışma alanı üyeliği, sabitle/arşiv durumu, oturuma bağlı zamanlanmış hatırlatmalar, taşma dosyaları, alt oturumlar (subagent) ve arama dizini kayıtları.',
        'settings.keepsLabel': 'Korunanlar',
        'settings.keeps': 'Çalışma alanında oluşturulan proje dosyaları, diğer oturumlarla paylaşılan ekler ve bağımsız fork oturumları.',
        'settings.noteLabel': 'Güvenlik',
        'settings.note': 'Geri alınamaz. Bellekte açık olan oturum için “Önce bellekten serbest bırak”, çalışan işi varsa “Çalışan işini durdur” seçeneği gerekir.',
        'menu.deleteAll': 'Tüm oturumları kalıcı sil…',
        'batch.title': 'Tüm oturumlar kalıcı olarak silinsin mi?',
        'batch.count': '“{name}” içindeki {count} oturum',
        'batch.confirm': 'Tümünü kalıcı sil ({count})',
        'batch.busy': 'Siliniyor {done} / {total}…',
        'batch.toastDeleted': '{count} oturum kalıcı olarak silindi',
        'batch.toastPartial': '{done} / {total} oturum silindi ({failed} başarısız)',
        'daily.nav': 'Günlük',
        'daily.desc': 'Oturumları güne göre gör, mesaj içinde ara, sabitle, etiketle ve .md indir.',
        'daily.title': 'Günlük oturumlar',
        'daily.search': 'Oturumlarda ara…',
        'daily.scope.quick': 'Hızlı',
        'daily.scope.all': 'Tümü',
        'daily.scope.messages': 'Mesajlar',
        'daily.scopeTitle': 'Arama kapsamını değiştir: Hızlı (başlık, etiket, not) → Tümü (+ mesajlar) → Yalnızca mesajlar',
        'daily.searching': 'İçerik aranıyor…',
        'daily.indexing': 'Konuşmalar indeksleniyor {indexed}/{total}…',
        'daily.searchFailed': 'İçerik araması başarısız: {message}',
        'daily.all': 'Tümü',
        'daily.pinned': 'Sabitlenenler',
        'daily.today': 'Bugün',
        'daily.yesterday': 'Dün',
        'daily.empty': 'Oturum bulunamadı',
        'daily.untitled': 'Başlıksız',
        'daily.select': 'Seç',
        'daily.selectAll': 'Tümü',
        'daily.cancel': 'İptal',
        'daily.delete': 'Sil',
        'daily.confirmDelete': 'Kalıcı olarak silinsin mi?',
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
        'daily.exportMd': '.md indir',
        'daily.exportDone': 'Markdown indirildi',
        'daily.exportFailed': 'Dışa aktarma başarısız: {message}',
        'daily.metaSaved': 'Kaydedildi',
        'daily.status.approval': 'Onay',
        'daily.status.question': 'Soru',
        'daily.status.planReview': 'Plan',
        'daily.status.running': 'Çalışıyor',
        'daily.status.subagents': '+{count}',
        'daily.status.completed': 'Bitti',
        'daily.newSession': '+ Yeni',
        'daily.newSessionTitle': 'Yeni oturum başlat',
        'daily.switchNative': 'Yerel',
        'daily.switchNativeTitle': 'DSH yerel kenar çubuğuna dön',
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

    /** Human-readable byte size. */
    function formatSize(bytes) {
      if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes <= 0) return '0 KB'
      const kb = bytes / 1024
      if (kb < 1024) return `${kb.toFixed(1)} KB`
      return `${(kb / 1024).toFixed(1)} MB`
    }

    /** A path shown with the home directory abbreviated. */
    function abbreviate(path) {
      return String(path ?? '')
        .replace(/^(?:\/Users|\/home)\/[^/]+\//, '~/')
        .replace(/^\/root\//, '~/')
        .replace(/^([A-Za-z]:\\Users)\\[^\\]+\\/, '~\\')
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
.${PREFIX}-daily{display:flex;flex-direction:column;height:100%;min-height:0;overflow:hidden;color:var(--dsw-alias-label-primary,inherit);background:var(--dsw-alias-bg-page,transparent)}
.${PREFIX}-daily-left-bar{display:flex;align-items:center;gap:6px;padding:10px 10px 6px;flex:0 0 auto}
.${PREFIX}-daily-left-title{margin:0;margin-right:auto;font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-primary,inherit);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}-daily-hdr{display:flex;flex-direction:column;gap:6px;padding:10px 10px 8px;border-bottom:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.22));flex:0 0 auto}
.${PREFIX}-daily-hdr-compact{padding-top:4px}
.${PREFIX}-daily-search-row{display:flex;align-items:center;gap:6px;min-width:0}
.${PREFIX}-daily-input{flex:1 1 auto;min-width:0;height:32px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.3));border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-secondary,rgba(128,128,128,.08));color:inherit;font:inherit;font-size:13px;outline:none}
.${PREFIX}-daily-input:focus{border-color:var(--dsw-alias-interactive-bg-primary,#247bbf)}
.${PREFIX}-daily-pill{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;height:30px;padding:0 9px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.3));border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,#6b6b70);font:inherit;font-size:12px;white-space:nowrap;cursor:pointer}
.${PREFIX}-daily-pill:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12));color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-daily-pill[aria-pressed="true"]{border-color:transparent;background:var(--dsw-alias-interactive-bg-primary,#247bbf);color:var(--dsw-alias-label-on-primary,#fff)}
.${PREFIX}-daily-chips{display:flex;align-items:center;gap:6px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding-bottom:1px}
.${PREFIX}-daily-chips::-webkit-scrollbar{display:none}
.${PREFIX}-daily-chip{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.28));border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary,#6b6b70);font:inherit;font-size:11.5px;white-space:nowrap;cursor:pointer}
.${PREFIX}-daily-chip[aria-pressed="true"]{border-color:transparent;background:var(--dsw-alias-interactive-bg-primary,#247bbf);color:var(--dsw-alias-label-on-primary,#fff)}
.${PREFIX}-daily-body{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:6px 8px calc(16px + env(safe-area-inset-bottom,0px))}
.${PREFIX}-daily-status{padding:6px 8px;font-size:12px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-daily-err{margin:4px 0 8px;padding:7px 10px;border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-status-danger-bg,rgba(217,45,32,.12));color:var(--dsw-alias-status-danger-fg,#d92d20);font-size:12px;line-height:17px}
.${PREFIX}-daily-conflict{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:var(--dsw-radius-sm,6px);background:rgba(245,165,36,.14);color:var(--dsw-alias-state-warn-primary,#d97706);font-size:11.5px;line-height:16px}
.${PREFIX}-daily-conflict span{flex:1 1 auto;min-width:0}
.${PREFIX}-daily-empty{padding:28px 12px;text-align:center;font-size:13px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-daily-sec{margin-bottom:6px}
.${PREFIX}-daily-sec-hdr{display:flex;align-items:center;gap:4px;min-height:30px;padding:2px 4px}
.${PREFIX}-daily-sec-btn{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:6px;padding:4px 6px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,#6b6b70);font:inherit;font-size:11.5px;font-weight:600;text-align:left;cursor:pointer}
.${PREFIX}-daily-sec-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.1));color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-daily-cnt{margin-left:auto;font-size:11px;font-weight:500;opacity:.75;font-variant-numeric:tabular-nums}
.${PREFIX}-daily-list{display:flex;flex-direction:column;gap:2px}
.${PREFIX}-daily-row-wrap{display:flex;flex-direction:column;border-radius:var(--dsw-radius-md,8px)}
.${PREFIX}-daily-row{display:flex;align-items:center;gap:8px;min-height:40px;padding:6px 8px;border:0;border-radius:var(--dsw-radius-md,8px);background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer;width:100%;box-sizing:border-box}
.${PREFIX}-daily-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.11))}
.${PREFIX}-daily-row-active{background:var(--dsw-alias-interactive-bg-selected,rgba(36,123,191,.16))}
.${PREFIX}-daily-row-main{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:2px}
.${PREFIX}-daily-row-top{display:flex;align-items:center;gap:6px;min-width:0}
@keyframes ${PREFIX}-pulse{0%,100%{opacity:1}50%{opacity:.4}}
.${PREFIX}-daily-dot{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:var(--dsw-alias-status-success-fg,#4ade80)}
.${PREFIX}-daily-dot-pending{background:var(--dsw-alias-state-warn-primary,#f59e0b)}
.${PREFIX}-daily-dot-running{background:var(--dsw-alias-interactive-bg-primary,#3b82f6);animation:${PREFIX}-pulse 1.5s ease-in-out infinite}
.${PREFIX}-daily-dot-completed{background:var(--dsw-alias-status-success-fg,#22c55e)}
.${PREFIX}-daily-badge{flex:0 0 auto;padding:0 5px;border-radius:999px;font-size:10px;line-height:15px;font-weight:600;white-space:nowrap;font-variant-numeric:tabular-nums}
.${PREFIX}-daily-badge-pending{background:rgba(245,158,11,.16);color:var(--dsw-alias-state-warn-primary,#d97706)}
.${PREFIX}-daily-badge-running{background:rgba(59,130,246,.16);color:var(--dsw-alias-interactive-bg-primary,#247bbf)}
.${PREFIX}-daily-title{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;line-height:18px}
.${PREFIX}-daily-time{flex:0 0 auto;font-size:11px;color:var(--dsw-alias-label-tertiary,#8e8e93);font-variant-numeric:tabular-nums}
.${PREFIX}-daily-sub{display:flex;align-items:center;gap:4px;min-width:0;flex-wrap:nowrap;overflow:hidden}
.${PREFIX}-daily-tag{flex:0 0 auto;padding:0 6px;border-radius:999px;background:var(--dsw-alias-bg-tertiary,rgba(128,128,128,.16));color:var(--dsw-alias-label-secondary,#6b6b70);font-size:10.5px;line-height:16px;max-width:96px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${PREFIX}-daily-note{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-daily-snip{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary,#6b6b70);word-break:break-word}
.${PREFIX}-daily-match-cnt{margin-right:5px;font-weight:600;color:var(--dsw-alias-interactive-bg-primary,#247bbf)}
.${PREFIX}-daily-chk{flex:0 0 auto;width:15px;height:15px;margin:0 2px 0 4px;cursor:pointer}
.${PREFIX}-daily-icon-btn{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border:0;border-radius:var(--dsw-radius-sm,6px);background:transparent;color:var(--dsw-alias-label-secondary,#6b6b70);cursor:pointer;font-size:15px;line-height:1}
.${PREFIX}-daily-icon-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,inherit)}
.${PREFIX}-daily-icon-danger:hover{color:var(--dsw-alias-status-danger-fg,#d92d20)}
.${PREFIX}-daily-actions{display:flex;flex-wrap:wrap;gap:6px;padding:4px 8px 8px 16px}
.${PREFIX}-daily-act-btn{display:inline-flex;align-items:center;gap:4px;height:28px;padding:0 10px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.3));border-radius:var(--dsw-radius-sm,6px);background:var(--dsw-alias-bg-secondary,rgba(128,128,128,.08));color:inherit;font:inherit;font-size:12px;cursor:pointer}
.${PREFIX}-daily-act-btn:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.16))}
.${PREFIX}-daily-act-danger{color:var(--dsw-alias-status-danger-fg,#d92d20);border-color:var(--dsw-alias-status-danger-fg,rgba(217,45,32,.4))}
.${PREFIX}-daily-editor{display:flex;flex-direction:column;gap:6px;margin:2px 8px 8px 14px;padding:8px 10px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.3));border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-secondary,rgba(128,128,128,.07))}
.${PREFIX}-daily-field{display:flex;flex-direction:column;gap:3px;font-size:11px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-daily-textarea{width:100%;box-sizing:border-box;min-height:54px;max-height:140px;padding:6px 10px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.3));border-radius:var(--dsw-radius-md,8px);background:var(--dsw-alias-bg-secondary,rgba(128,128,128,.08));color:inherit;font:inherit;font-size:13px;line-height:18px;resize:vertical;outline:none}
.${PREFIX}-daily-textarea:focus{border-color:var(--dsw-alias-interactive-bg-primary,#247bbf)}
.${PREFIX}-daily-tag-picker{display:flex;flex-wrap:wrap;gap:4px;padding-top:2px}
.${PREFIX}-daily-ed-btns{display:flex;justify-content:flex-end;gap:6px;padding-top:2px}
.${PREFIX}-daily-bar{flex:0 0 auto;display:flex;align-items:center;gap:6px;padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px));border-top:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.22));background:var(--dsw-alias-bg-elevated,var(--dsw-alias-bg-page,inherit))}
.${PREFIX}-daily-bar-cnt{font-size:12px;font-weight:600;margin-right:auto}
`

    /** One pending purge request: `{sessionId, displayTitle, seq}` or null. */
    let requestStore = createStore(null)
    let batchRequestStore = createStore(null)
    /** Persisted left-sidebar view mode: `'native' | 'daily'`. */
    let sidebarModeStore = createStore('native')
    /** Live DSH session statuses (`Map<sessionId, SessionStatus>` or null when unavailable). */
    let sessionStatusStore = createStore(null)
    /** Shared session metadata store (`{ [sessionId]: { pinned, tags, note, updatedAt? } }`). */
    let metaStore = createStore({})
    let metaLoaded = false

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
    function pruneLocalMeta(removedIds) {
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
      if (changed) metaStore.set(next)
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

    /** Show a short-lived notice in the frame corner. */
    function showToast(text) {
      if (typeof document === 'undefined') return
      const element = document.createElement('div')
      element.className = `${PREFIX}-toast`
      element.setAttribute('role', 'status')
      element.textContent = text
      document.body.appendChild(element)
      const record = { element, timer: setTimeout(() => {
        toasts.delete(record)
        element.remove()
      }, 4000) }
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

    /** One same-origin call to the session-wipe route. */
    function call(body) {
      return post(ROUTE, body)
    }

    /**
     * Sidebar row action. Only raises the request; the overlay owns the dialog.
     * @param {{sessionId: string, displayTitle?: string, useMenuOpenState: Function, requestPurge: Function, t?: Function}} props
     */
    function PurgeMenuItem(props) {
      React.useSyncExternalStore(
        (notify) => languageStore.subscribe(notify),
        () => languageStore.getSnapshot(),
      )
      const [, setMenuOpen] = props.useMenuOpenState()
      const label = translate(props.t, 'menu.delete')
      return h('button', {
        type: 'button',
        role: 'menuitem',
        className: `${PREFIX}-item`,
        onClick: () => {
          setMenuOpen(false)
          props.requestPurge(props.sessionId, props.displayTitle ?? '')
        },
      },
        h(TrashIcon, { size: 14 }),
        h('span', { className: `${PREFIX}-item-label` }, label))
    }

    /** The frame-wide dialog; renders nothing while no request is pending. */
    function PurgeDialog(props) {
      React.useSyncExternalStore(
        (notify) => languageStore.subscribe(notify),
        () => languageStore.getSnapshot(),
      )
      const request = React.useSyncExternalStore(
        (notify) => requestStore.subscribe(notify),
        () => requestStore.getSnapshot(),
      )
      const [plan, setPlan] = React.useState(null)
      const [loading, setLoading] = React.useState(false)
      const [loadError, setLoadError] = React.useState(null)
      const [acknowledged, setAcknowledged] = React.useState(false)
      const [force, setForce] = React.useState(false)
      const [stop, setStop] = React.useState(false)
      const [busy, setBusy] = React.useState(false)
      const [error, setError] = React.useState(null)

      const sessionId = request?.sessionId ?? null

      React.useEffect(() => {
        if (sessionId === null) return undefined
        let cancelled = false
        setPlan(null)
        setLoadError(null)
        setError(null)
        setAcknowledged(false)
        setForce(false)
        setStop(false)
        setBusy(false)
        setLoading(true)
        call({ action: 'preview', sessionId })
          .then((value) => {
            if (cancelled) return
            setPlan(value)
            // Pre-arm the switches the host already knows it needs, so the
            // first confirm does not have to fail once to teach the dialog.
            setForce(value?.needsRelease === true)
            setStop(value?.needsStop === true)
          })
          .catch((reason) => {
            if (cancelled) return
            const code = reason?.code
            const known = typeof code === 'string' && MESSAGES.en[`error.${code}`] !== undefined
            setLoadError(known ? translate(props.t, `error.${code}`) : (reason?.message ?? String(reason)))
          })
          .finally(() => {
            if (!cancelled) setLoading(false)
          })
        return () => { cancelled = true }
      }, [sessionId])

      // Escape closes the dialog unless a delete is already in flight. The
      // overlay stays mounted with no request, so bail out before attaching
      // a listener that would swallow every Escape in the app.
      React.useEffect(() => {
        if (sessionId === null || typeof window === 'undefined') return undefined
        const onKey = (event) => {
          if (event.key !== 'Escape' || busy) return
          requestStore.set(null)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [sessionId, busy])

      if (sessionId === null) return null

      const t = props.t
      const title = request.displayTitle || plan?.sessionId || sessionId
      const close = () => {
        if (busy) return
        requestStore.set(null)
      }

      const confirm = () => {
        if (busy || !acknowledged) return
        setBusy(true)
        setError(null)
        call({ action: 'delete', sessionId, confirm: true, force, stopActivity: stop })
          .then((report) => {
            requestStore.set(null)
            const removedIds = new Set([
              sessionId,
              ...(Array.isArray(report?.deleted) ? report.deleted : []),
              ...(Array.isArray(report?.cleaned) ? report.cleaned : []),
            ])
            props.clearIfOpen?.(removedIds)
            pruneLocalMeta(removedIds)
            // The Host already emits `api-session/removed` for every id it
            // touched, and the session controller forwards that into
            // `sessions.handleSessionRemoved`; replaying it here would apply the
            // same removal twice. A baseline refresh is the only step left, and
            // it also covers a composition without the remote layer.
            try {
              props.sessions?.refresh?.()
            } catch {
              // The Host already committed; a failed refresh is not a failed delete.
            }
            const partial = report?.partial === true
            const cleanedOnly = Array.isArray(report?.deleted) && report.deleted.length === 0
            showToast(translate(t, partial ? 'toast.partial' : cleanedOnly ? 'toast.cleaned' : 'toast.deleted'))
          })
          .catch((reason) => {
            setBusy(false)
            const code = reason?.code
            const known = typeof code === 'string' ? MESSAGES.en[`error.${code}`] : undefined
            if (known !== undefined) {
              setError(translate(t, `error.${code}`))
              // The refusal itself is the moment the matching switch helps.
              if (code === 'SESSION_LOADED') setForce(true)
              if (code === 'SESSION_ACTIVE') setStop(true)
            } else {
              setError(reason?.message ?? String(reason))
            }
          })
      }

      const facts = []
      if (plan !== null) {
        facts.push([translate(t, 'dialog.session'), `${title} · ${sessionId}`])
        if (plan.targets?.[0]?.directory) {
          facts.push([translate(t, 'dialog.path'), abbreviate(plan.targets[0].directory)])
        } else {
          facts.push([translate(t, 'dialog.path'), translate(t, 'dialog.noLog')])
        }
        facts.push([translate(t, 'dialog.size'), formatSize(plan.sizeBytes)])
        if (Array.isArray(plan.descendants) && plan.descendants.length > 0) {
          facts.push([translate(t, 'dialog.subagents'), `${plan.descendants.length} · ${plan.descendants.join(', ')}`])
        }
        if (plan.active && Array.isArray(plan.activity) && plan.activity.length > 0) {
          facts.push([translate(t, 'dialog.activity'), plan.activity.map((family) => family.kind).join(', ')])
        }
      }

      const showForce = plan?.needsRelease === true || force
      const showStop = plan?.needsStop === true || stop
      const blocked = plan?.pending === true

      return h('div', { className: `${PREFIX}-root` },
        h('div', { className: `${PREFIX}-mask`, onClick: close, 'aria-hidden': true }),
        h('div', {
          className: `${PREFIX}-dialog`,
          role: 'alertdialog',
          'aria-modal': 'true',
          'aria-label': translate(t, 'dialog.title'),
        },
          h('h2', { className: `${PREFIX}-title` }, translate(t, 'dialog.title')),
          h('p', { className: `${PREFIX}-lede` }, `“${title}”`),

          loading ? h('p', { className: `${PREFIX}-status` }, translate(t, 'dialog.loading')) : null,
          loadError !== null
            ? h('p', { className: `${PREFIX}-error` }, translate(t, 'dialog.loadFailed', { message: loadError }))
            : null,

          facts.length > 0
            ? h('div', { className: `${PREFIX}-facts` },
                facts.map(([label, value]) => h('div', { key: label, className: `${PREFIX}-fact` },
                  h('b', null, label),
                  h('span', { title: value }, value))))
            : null,

          plan?.resident
            ? h('p', { className: `${PREFIX}-warn` }, translate(t, 'dialog.resident'))
            : null,

          blocked
            ? h('p', { className: `${PREFIX}-warn` }, translate(t, 'error.SESSION_PENDING'))
            : null,

          h('p', { className: `${PREFIX}-note` }, translate(t, 'dialog.removes')),

          h('label', { className: `${PREFIX}-check` },
            h('input', {
              type: 'checkbox',
              checked: acknowledged,
              disabled: busy,
              onChange: (event) => setAcknowledged(event.target.checked),
            }),
            h('span', null, translate(t, 'dialog.ack'))),

          showForce
            ? h('label', { className: `${PREFIX}-check` },
                h('input', {
                  type: 'checkbox',
                  checked: force,
                  disabled: busy,
                  onChange: (event) => setForce(event.target.checked),
                }),
                h('span', null, translate(t, 'dialog.force')))
            : null,

          showStop
            ? h('label', { className: `${PREFIX}-check` },
                h('input', {
                  type: 'checkbox',
                  checked: stop,
                  disabled: busy,
                  onChange: (event) => setStop(event.target.checked),
                }),
                h('span', null, translate(t, 'dialog.stop')))
            : null,

          busy ? h('p', { className: `${PREFIX}-status`, role: 'status' }, translate(t, 'dialog.busy')) : null,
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
              disabled: busy || !acknowledged || loading || loadError !== null || blocked,
              onClick: confirm,
            }, translate(t, 'dialog.confirm')))))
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
      const [stop, setStop] = React.useState(true)
      const [busy, setBusy] = React.useState(false)
      const [progress, setProgress] = React.useState({ done: 0, total: 0 })
      const [error, setError] = React.useState(null)

      const seq = request?.seq ?? null

      React.useEffect(() => {
        if (seq === null) return undefined
        setAcknowledged(false)
        setStop(true)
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
        const removedIds = new Set()
        let done = 0
        let failed = 0
        let lastError = null
        for (const id of request.sessionIds) {
          try {
            const report = await call({ action: 'delete', sessionId: id, confirm: true, force: true, stopActivity: stop })
            removedIds.add(id)
            if (Array.isArray(report?.deleted)) for (const d of report.deleted) removedIds.add(d)
            if (Array.isArray(report?.cleaned)) for (const c of report.cleaned) removedIds.add(c)
            done += 1
          } catch (reason) {
            failed += 1
            lastError = reason?.message ?? String(reason)
          }
          setProgress({ done, total })
        }
        if (removedIds.size > 0) {
          props.clearIfOpen?.(removedIds)
          pruneLocalMeta(removedIds)
          try {
            props.sessions?.refresh?.()
          } catch {
            // Best-effort refresh after host commit.
          }
        }
        if (failed === 0) {
          batchRequestStore.set(null)
          showToast(translate(t, 'batch.toastDeleted', { count: done }))
        } else if (done > 0) {
          batchRequestStore.set(null)
          showToast(translate(t, 'batch.toastPartial', { done, total, failed }))
        } else {
          setBusy(false)
          setError(lastError)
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
      const [indexInfo, setIndexInfo] = React.useState(null)
      const [indexLoading, setIndexLoading] = React.useState(true)
      const [indexBusy, setIndexBusy] = React.useState(false)
      const [indexRebuilding, setIndexRebuilding] = React.useState(false)
      const [indexStatusMsg, setIndexStatusMsg] = React.useState(null)
      const [indexError, setIndexError] = React.useState(null)
      const mountedRef = React.useRef(true)
      const t = props.t

      React.useEffect(() => {
        mountedRef.current = true
        setIndexLoading(true)
        call({ action: 'index-status' })
          .then((data) => {
            if (!mountedRef.current) return
            setIndexInfo(data)
            setIndexError(null)
          })
          .catch((reason) => {
            if (!mountedRef.current) return
            setIndexError(translate(t, 'settings.indexFailed', { message: reason?.message ?? String(reason) }))
          })
          .finally(() => {
            if (mountedRef.current) setIndexLoading(false)
          })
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

      const runIndexRebuild = async () => {
        if (indexBusy) return
        setIndexBusy(true)
        setIndexRebuilding(true)
        setIndexStatusMsg(null)
        setIndexError(null)
        try {
          let first = true
          for (let pass = 0; pass < 200; pass += 1) {
            if (!mountedRef.current) return
            const data = await call({ action: 'index-rebuild', reset: first, budgetMs: 400 })
            first = false
            if (!mountedRef.current) return
            setIndexInfo(data)
            if (data?.ready === true) break
          }
          if (mountedRef.current) {
            setIndexStatusMsg(translate(t, 'settings.indexRebuilt'))
          }
        } catch (reason) {
          if (mountedRef.current) {
            setIndexError(translate(t, 'settings.indexFailed', { message: reason?.message ?? String(reason) }))
          }
        } finally {
          if (mountedRef.current) {
            setIndexRebuilding(false)
            setIndexBusy(false)
          }
        }
      }

      const runIndexClear = async () => {
        if (indexBusy) return
        setIndexBusy(true)
        setIndexStatusMsg(null)
        setIndexError(null)
        try {
          const data = await call({ action: 'index-clear' })
          if (!mountedRef.current) return
          setIndexInfo(data)
          setIndexStatusMsg(translate(t, 'settings.indexCleared'))
        } catch (reason) {
          if (mountedRef.current) {
            setIndexError(translate(t, 'settings.indexFailed', { message: reason?.message ?? String(reason) }))
          }
        } finally {
          if (mountedRef.current) setIndexBusy(false)
        }
      }

      const indexStateLabel = indexRebuilding && indexInfo !== null
        ? translate(t, 'settings.indexRebuilding', { indexed: indexInfo.indexed ?? 0, total: indexInfo.total ?? 0 })
        : indexInfo === null
          ? translate(t, 'settings.indexLoading')
          : indexInfo.ready === true
            ? translate(t, 'settings.indexReady')
            : translate(t, 'settings.indexPending', { count: indexInfo.pending ?? 0 })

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

        h('div', { className: `${PREFIX}-settings-sec` },
          h('h4', { className: `${PREFIX}-settings-title` }, translate(t, 'settings.indexTitle')),
          h('p', { className: `${PREFIX}-settings-desc` }, translate(t, 'settings.indexDesc')),
          indexLoading && indexInfo === null
            ? h('p', { className: `${PREFIX}-status`, role: 'status' }, translate(t, 'settings.indexLoading'))
            : indexInfo !== null
              ? h('div', { className: `${PREFIX}-facts` },
                  h('div', { className: `${PREFIX}-fact` },
                    h('b', null, `${translate(t, 'settings.indexSessions')}:`),
                    h('span', null, `${indexInfo.indexed ?? 0} / ${indexInfo.total ?? 0}`)),
                  h('div', { className: `${PREFIX}-fact` },
                    h('b', null, `${translate(t, 'settings.indexSize')}:`),
                    h('span', null, formatSize(indexInfo.sizeBytes ?? 0))),
                  h('div', { className: `${PREFIX}-fact` },
                    h('b', null, `${translate(t, 'settings.indexStatus')}:`),
                    h('span', null, indexStateLabel)))
              : null,
          h('div', { className: `${PREFIX}-lang-row` },
            h('button', {
              type: 'button',
              className: `${PREFIX}-lang-btn`,
              disabled: indexBusy || indexLoading,
              onClick: () => { void runIndexRebuild() },
            }, translate(t, 'settings.indexRebuild')),
            h('button', {
              type: 'button',
              className: `${PREFIX}-lang-btn`,
              disabled: indexBusy || indexLoading || (indexInfo !== null && (indexInfo.indexed ?? 0) === 0 && (indexInfo.sizeBytes ?? 0) === 0),
              onClick: () => { void runIndexClear() },
            }, translate(t, 'settings.indexClear'))),
          indexStatusMsg !== null ? h('p', { className: `${PREFIX}-status`, role: 'status' }, indexStatusMsg) : null,
          indexError !== null ? h('p', { className: `${PREFIX}-error`, role: 'alert' }, indexError) : null),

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
      requestStore = createStore(null)
      batchRequestStore = createStore(null)
      languageStore = createStore('auto')
      sidebarModeStore = createStore('native')
      sessionStatusStore = createStore(null)
      metaStore = createStore({})
      metaLoaded = false
      let active = true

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
      ctx.inject?.(['uiSession', 'uiSession.sessionStatus'], (inner) => {
        let svc = null
        try {
          svc = inner.uiSession?.sessionStatus ?? inner.get?.('uiSession')?.sessionStatus ?? inner.get?.('uiSession.sessionStatus') ?? inner['uiSession.sessionStatus'] ?? null
        } catch {
          svc = null
        }
        const obs = typeof svc?.getSnapshot === 'function'
          ? svc
          : typeof svc?.observable?.getSnapshot === 'function'
            ? svc.observable
            : typeof svc?.statuses?.getSnapshot === 'function'
              ? svc.statuses
              : null
        if (obs === null) return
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
              sessionStatusStore.set(null)
            }
          }, `${NS}: session-status`)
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
              id: 'session-wipe-daily-sidebar',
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
          id: 'session-wipe',
          order: 500,
          locale: NS,
          inject: () => ({
            requestPurge: (sessionId, displayTitle) => {
              requestStore.set({ sessionId, displayTitle, seq: Date.now() })
            },
          }),
        },
        PurgeMenuItem,
      ))

      ctx.slots.inject('shell.overlay', () => ctx.slots.register(
        {
          name: 'shell.overlay',
          id: 'session-wipe-confirm',
          order: 40,
          locale: NS,
          inject: () => ({ sessions, clearIfOpen }),
        },
        PurgeDialog,
      ))

      ctx.slots.inject('shell.overlay', () => ctx.slots.register(
        {
          name: 'shell.overlay',
          id: 'session-wipe-batch-confirm',
          order: 41,
          locale: NS,
          inject: () => ({ sessions, clearIfOpen }),
        },
        BatchPurgeDialog,
      ))

      ctx.inject(['contextMenus', 'workspaces'], (inner) => {
        inner.effect(() => inner.contextMenus.register({
          id: 'session-wipe.deleteAllSessions',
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
          key: 'dsh-session-wipe',
          locale: NS,
        },
        SettingsPanel,
      ))

      ctx.slots.inject('sidebar.session.row.trailing', () => ctx.slots.register(
        {
          name: 'sidebar.session.row.trailing',
          id: 'session-wipe-row-date',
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
          const shortDate = formatShortDay(date, date.getFullYear() === refYear, localeTag)
          const isToday = key === todayKey
          const label = isToday
            ? `${labels.today} · ${shortDate}`
            : key === yesterdayKey
              ? `${labels.yesterday} · ${shortDate}`
              : shortDate
          bucket = { dayKey: key, label, isToday, items: [] }
          groups.set(key, bucket)
        }
        bucket.items.push(s)
      }
      return [...groups.values()]
    }

    function triggerMarkdownDownload(filename, markdown) {
      if (typeof document === 'undefined' || typeof URL === 'undefined') return
      const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename || 'session.md'
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }

    /** Extract DSH pending interaction kind (`approval` | `question` | `plan-review`). */
    function pendingInteractionKind(raw) {
      if (!raw) return null
      const kind = typeof raw === 'string' ? raw : raw?.kind
      if (kind === 'approval' || kind === 'question' || kind === 'plan-review') return kind
      return 'approval'
    }

    /** Mobile-first Daily Sessions panel with live statuses, 3-mode search, pins, tags/notes, .md export, and optional left-sidebar mode. */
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
      const listSnap = React.useSyncExternalStore(
        (notify) => sessions.list.subscribe(notify),
        () => sessions.list.getSnapshot(),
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
        matches: null,
        error: null,
        ready: true,
        indexed: 0,
        total: 0,
      })
      const [searchingContent, setSearchingContent] = React.useState(false)
      const [filterMode, setFilterMode] = React.useState('all') // 'all' | 'pinned' | 'tag:<name>'
      const [toggledDays, setToggledDays] = React.useState({})
      const [pinnedOpen, setPinnedOpen] = React.useState(true)
      const [selectMode, setSelectMode] = React.useState(false)
      const [selectedIds, setSelectedIds] = React.useState(() => new Set())
      const [confirmTarget, setConfirmTarget] = React.useState(null) // null | { ids: string[], label: string }
      const [deleting, setDeleting] = React.useState(false)
      const [errorMsg, setErrorMsg] = React.useState(null)
      const [menuRowId, setMenuRowId] = React.useState(null)
      const [editingId, setEditingId] = React.useState(null)
      const [editTags, setEditTags] = React.useState('')
      const [editNote, setEditNote] = React.useState('')
      const [editBaseUpdatedAt, setEditBaseUpdatedAt] = React.useState(null)
      const [editConflict, setEditConflict] = React.useState(null)
      const [savingMeta, setSavingMeta] = React.useState(false)
      const [exportingId, setExportingId] = React.useState(null)
      const [switchingSidebar, setSwitchingSidebar] = React.useState(false)

      // Refresh persistent metadata + DSH native pins on mount.
      React.useEffect(() => {
        let cancelled = false
        call({ action: 'get-meta' })
          .then((data) => {
            if (cancelled) return
            metaLoaded = true
            if (data?.sessions && typeof data.sessions === 'object') {
              metaStore.set(data.sessions)
            }
          })
          .catch(() => {
            if (!metaLoaded) metaLoaded = false
          })
        return () => { cancelled = true }
      }, [])

      const contentEnabled = searchScope !== 'quick'

      // Debounced full-text content search with budgeted incremental polling when scope includes messages.
      React.useEffect(() => {
        const trimmed = query.trim()
        if (!contentEnabled || trimmed === '') {
          setContentSearch({ query: '', matches: null, error: null, ready: true, indexed: 0, total: 0 })
          setSearchingContent(false)
          return undefined
        }
        let cancelled = false
        let timer = 0
        setSearchingContent(true)
        const runPass = () => {
          call({ action: 'search', query: trimmed })
            .then((data) => {
              if (cancelled) return
              const map = new Map()
              for (const m of data?.matches ?? []) map.set(m.sessionId, m)
              const ready = data?.ready !== false
              const indexed = typeof data?.indexed === 'number' ? data.indexed : 0
              const total = typeof data?.total === 'number' ? data.total : 0
              setContentSearch({ query: trimmed, matches: map, error: null, ready, indexed, total })
              if (ready) {
                setSearchingContent(false)
              } else {
                timer = setTimeout(runPass, 550)
              }
            })
            .catch((err) => {
              if (cancelled) return
              setContentSearch({
                query: trimmed,
                matches: new Map(),
                error: err?.message ?? String(err),
                ready: true,
                indexed: 0,
                total: 0,
              })
              setSearchingContent(false)
            })
        }
        timer = setTimeout(runPass, 220)
        return () => {
          cancelled = true
          clearTimeout(timer)
        }
      }, [contentEnabled, query])

      const trimmedQuery = query.trim()
      const activeContentMatches = contentEnabled && contentSearch.query === trimmedQuery
        ? contentSearch.matches
        : null
      const activeSearchError = contentEnabled && contentSearch.query === trimmedQuery && contentSearch.error !== null
        ? t('daily.searchFailed', { message: contentSearch.error })
        : null
      const indexingProgress = contentEnabled && contentSearch.query === trimmedQuery && !contentSearch.ready && contentSearch.total > 0
        ? { indexed: contentSearch.indexed, total: contentSearch.total }
        : null

      // Eligible top-level sessions sorted newest-first, enriched with live DSH status and subagent counts.
      const allItems = React.useMemo(() => {
        const raw = Array.isArray(listSnap?.items)
          ? listSnap.items
          : Object.values(listSnap?.byId ?? {})
        const runningSubagents = new Map()
        for (const entry of raw) {
          if (!entry) continue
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
            && s.origin === undefined
            && s.parentId === undefined
            && s.blank !== true
            && typeof s.updatedAt === 'number'
            && Number.isFinite(s.updatedAt)
            && s.updatedAt > 0)
          .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0) || String(a.id).localeCompare(String(b.id)))
          .map((s) => {
            const trimmed = typeof s.displayTitle === 'string' ? s.displayTitle.trim() : ''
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
              title: trimmed !== '' ? trimmed : untitled,
              updatedAt: s.updatedAt,
              timeLabel: formatClock(new Date(s.updatedAt)),
              running: liveStatus?.state === 'running',
              liveStatus,
              pinned: meta?.pinned === true,
              tags: Array.isArray(meta?.tags) ? meta.tags : [],
              note: typeof meta?.note === 'string' ? meta.note : '',
            }
          })
      }, [listSnap, metaMap, statusMap, effectiveLocale, langOverride])

      // Collect all unique tags for horizontal filter chips.
      const allTags = React.useMemo(() => {
        const counts = new Map()
        for (const item of allItems) {
          for (const tag of item.tags) {
            counts.set(tag, (counts.get(tag) ?? 0) + 1)
          }
        }
        return [...counts.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([tag]) => tag)
      }, [allItems])

      const pinnedCount = React.useMemo(() => allItems.filter((i) => i.pinned).length, [allItems])

      // Apply search + chip filters.
      const filteredItems = React.useMemo(() => {
        const needle = foldForSearch(trimmedQuery)
        return allItems.filter((item) => {
          if (filterMode === 'pinned' && !item.pinned) return false
          if (filterMode.startsWith('tag:')) {
            const wantTag = foldForSearch(filterMode.slice(4))
            if (!item.tags.some((tg) => foldForSearch(tg) === wantTag)) return false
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
            || foldForSearch(item.note).includes(needle)
            || item.tags.some((tg) => foldForSearch(tg).includes(needle))
        })
      }, [allItems, filterMode, trimmedQuery, searchScope, activeContentMatches])

      const pinnedItems = React.useMemo(
        () => (filterMode === 'all' && trimmedQuery === '' ? filteredItems.filter((i) => i.pinned) : []),
        [filteredItems, filterMode, trimmedQuery],
      )

      const dayGroups = React.useMemo(() => {
        const labels = {
          today: t('daily.today'),
          yesterday: t('daily.yesterday'),
          untitled: t('daily.untitled'),
        }
        return groupSessionsByDay(filteredItems, Date.now(), effectiveLocale, labels)
      }, [filteredItems, effectiveLocale, langOverride])

      const openSession = (sessionId) => {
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

      const startNewSession = () => {
        if (typeof uiWorkspace?.startNewSession === 'function') {
          try { uiWorkspace.startNewSession(); return } catch { /* fall through */ }
        }
        if (typeof uiWorkspace?.clearMain === 'function') {
          try { uiWorkspace.clearMain(); return } catch { /* fall through */ }
        }
        if (typeof uiWorkspace?.createSession === 'function') {
          try { uiWorkspace.createSession(); return } catch { /* fall through */ }
        }
        if (typeof sessions.create === 'function') {
          try { sessions.create() } catch { /* ignore */ }
        }
      }

      const switchBackToNative = () => {
        if (switchingSidebar) return
        setSwitchingSidebar(true)
        saveSidebarMode('native')
          .catch((err) => {
            showToast(t('settings.sidebarSaveFailed', { message: err?.message ?? String(err) }))
          })
          .finally(() => {
            setSwitchingSidebar(false)
          })
      }

      const cycleSearchScope = () => {
        setSearchScope((prev) => (prev === 'quick' ? 'all' : prev === 'all' ? 'messages' : 'quick'))
      }

      const toggleSelect = (id) => {
        setSelectedIds((prev) => {
          const next = new Set(prev)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }

      const toggleDaySelect = (groupIds) => {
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
        setMenuRowId(null)
        try {
          const res = await call({ action: 'set-meta', sessionId: item.id, pinned: !item.pinned })
          const next = { ...metaStore.getSnapshot() }
          if (res.meta === null) delete next[item.id]
          else next[item.id] = res.meta
          metaStore.set(next)
          try { ctx.get?.('workspaces')?.refresh?.() } catch { /* ignore */ }
          try { sessions.refresh?.() } catch { /* ignore */ }
        } catch (err) {
          setErrorMsg(err?.message ?? String(err))
        }
      }

      const startEditMeta = (item) => {
        const currentMeta = metaStore.getSnapshot()[item.id]
        setMenuRowId(null)
        setEditingId(item.id)
        setEditTags(item.tags.join(', '))
        setEditNote(item.note)
        setEditBaseUpdatedAt(typeof currentMeta?.updatedAt === 'string' ? currentMeta.updatedAt : null)
        setEditConflict(null)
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
          setEditingId(null)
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
        setMenuRowId(null)
        setExportingId(item.id)
        try {
          const res = await call({ action: 'export', sessionId: item.id, title: item.title })
          triggerMarkdownDownload(res.filename, res.markdown)
          showToast(t('daily.exportDone'))
        } catch (err) {
          showToast(t('daily.exportFailed', { message: err?.message ?? String(err) }))
        } finally {
          setExportingId(null)
        }
      }

      const runBatchDelete = async (ids) => {
        if (!ids.length) return
        setDeleting(true)
        setErrorMsg(null)
        const removed = new Set()
        let failed = 0
        for (const id of ids) {
          try {
            const report = await call({ action: 'delete', sessionId: id, confirm: true, force: true, stopActivity: true })
            removed.add(id)
            for (const d of report?.deleted ?? []) removed.add(d)
            for (const c of report?.cleaned ?? []) removed.add(c)
          } catch {
            failed += 1
          }
        }
        if (removed.size > 0) {
          clearIfOpen(removed)
          pruneLocalMeta(removed)
          try { await sessions.refresh?.() } catch { /* ignore */ }
        }
        setDeleting(false)
        setConfirmTarget(null)
        setSelectedIds(new Set())
        setSelectMode(false)
        if (failed > 0) {
          showToast(t('batch.toastPartial', { done: ids.length - failed, total: ids.length, failed }))
        } else {
          showToast(t('batch.toastDeleted', { count: ids.length }))
        }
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
        const isActive = item.id === currentActiveId
        const isSelected = selectedIds.has(item.id)
        const isMenuOpen = menuRowId === item.id
        const isEditing = editingId === item.id
        const match = activeContentMatches !== null ? activeContentMatches.get(item.id) : null
        const snippet = match?.snippet ?? null
        const hasSub = item.tags.length > 0 || item.note !== ''

        return h('div', { key: `${keyPrefix}:${item.id}`, className: `${PREFIX}-daily-row-wrap` },
          h('div', {
            role: 'button',
            tabIndex: 0,
            className: `${PREFIX}-daily-row${isActive ? ` ${PREFIX}-daily-row-active` : ''}`,
            onClick: () => {
              if (selectMode) toggleSelect(item.id)
              else openSession(item.id)
            },
            onKeyDown: (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                if (selectMode) toggleSelect(item.id)
                else openSession(item.id)
              }
            },
          },
            selectMode && h('input', {
              type: 'checkbox',
              className: `${PREFIX}-daily-chk`,
              checked: isSelected,
              onChange: () => toggleSelect(item.id),
              onClick: (e) => e.stopPropagation(),
              'aria-label': item.title,
            }),
            h('div', { className: `${PREFIX}-daily-row-main` },
              h('div', { className: `${PREFIX}-daily-row-top` },
                renderLiveIndicator(item.liveStatus),
                item.pinned && h('span', { style: { fontSize: '11px', flex: '0 0 auto' }, 'aria-hidden': 'true' }, '★'),
                h('span', { className: `${PREFIX}-daily-title`, title: item.title }, item.title),
                h('span', { className: `${PREFIX}-daily-time` }, item.timeLabel)),
              hasSub && h('div', { className: `${PREFIX}-daily-sub` },
                ...item.tags.slice(0, 3).map((tag) => h('span', { key: tag, className: `${PREFIX}-daily-tag` }, tag)),
                item.note !== '' && h('span', { className: `${PREFIX}-daily-note`, title: item.note }, item.note)),
              snippet && h('div', { className: `${PREFIX}-daily-snip`, title: snippet },
                match && match.matchCount > 1 && h('span', { className: `${PREFIX}-daily-match-cnt` }, `${match.matchCount}×`),
                snippet)),
            !selectMode && h('button', {
              type: 'button',
              className: `${PREFIX}-daily-icon-btn`,
              'aria-label': t('daily.more'),
              title: t('daily.more'),
              onClick: (e) => {
                e.stopPropagation()
                setEditingId(null)
                setEditConflict(null)
                setMenuRowId(isMenuOpen ? null : item.id)
              },
            }, '⋮')),

          isMenuOpen && !selectMode && h('div', { className: `${PREFIX}-daily-actions` },
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-act-btn`,
              onClick: () => togglePin(item),
            }, item.pinned ? `★ ${t('daily.unpin')}` : `☆ ${t('daily.pin')}`),
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-act-btn`,
              onClick: () => startEditMeta(item),
            }, t('daily.editMeta')),
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-act-btn`,
              disabled: exportingId === item.id,
              onClick: () => exportMarkdown(item),
            }, t('daily.exportMd')),
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-act-btn ${PREFIX}-daily-act-danger`,
              onClick: () => {
                setMenuRowId(null)
                requestStore.set({ sessionId: item.id, displayTitle: item.title, seq: Date.now() })
              },
            }, t('daily.delete'))),

          isEditing && !selectMode && h('div', { className: `${PREFIX}-daily-editor` },
            editConflict !== null && h('div', { className: `${PREFIX}-daily-conflict`, role: 'alert' },
              h('span', null, t('daily.metaConflict')),
              h('button', {
                type: 'button',
                className: `${PREFIX}-daily-act-btn`,
                disabled: savingMeta,
                onClick: () => { void reloadEditMeta(item.id) },
              }, t('daily.reloadLatest'))),
            h('label', { className: `${PREFIX}-daily-field` },
              h('span', null, t('daily.tagsLabel')),
              h('input', {
                type: 'text',
                className: `${PREFIX}-daily-input`,
                value: editTags,
                placeholder: t('daily.tagsPlaceholder'),
                onChange: (e) => setEditTags(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' && !savingMeta) {
                    e.preventDefault()
                    void saveEditMeta(item.id)
                  }
                },
              })),
            allTags.length > 0 && h('div', { className: `${PREFIX}-daily-tag-picker` },
              ...allTags.map((tag) => {
                const picked = editTags.split(',').map((s) => foldForSearch(s.trim())).includes(foldForSearch(tag))
                return h('button', {
                  key: tag,
                  type: 'button',
                  className: `${PREFIX}-daily-chip`,
                  'aria-pressed': picked ? 'true' : 'false',
                  onClick: () => toggleEditTag(tag),
                }, `#${tag}`)
              })),
            h('label', { className: `${PREFIX}-daily-field` },
              h('span', null, t('daily.noteLabel')),
              h('textarea', {
                className: `${PREFIX}-daily-textarea`,
                rows: 2,
                maxLength: 1000,
                value: editNote,
                placeholder: t('daily.notePlaceholder'),
                onChange: (e) => setEditNote(e.target.value),
                onKeyDown: (e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !savingMeta) {
                    e.preventDefault()
                    void saveEditMeta(item.id)
                  }
                },
              })),
            h('div', { className: `${PREFIX}-daily-ed-btns` },
              h('button', {
                type: 'button',
                className: `${PREFIX}-daily-act-btn`,
                disabled: savingMeta,
                onClick: () => {
                  setEditingId(null)
                  setEditConflict(null)
                },
              }, t('daily.cancel')),
              h('button', {
                type: 'button',
                className: `${PREFIX}-daily-pill`,
                'aria-pressed': 'true',
                disabled: savingMeta,
                onClick: () => saveEditMeta(item.id),
              }, t('daily.save')))))
      }

      const allVisibleIds = filteredItems.map((i) => i.id)
      const allSelected = allVisibleIds.length > 0 && allVisibleIds.every((id) => selectedIds.has(id))
      const scopeLabel = searchScope === 'all'
        ? t('daily.scope.all')
        : searchScope === 'messages'
          ? t('daily.scope.messages')
          : t('daily.scope.quick')

      return h('div', { className: `${PREFIX}-daily` },
        // Compact header strip when mounted inside the left sidebar
        inLeftSidebar && h('div', { className: `${PREFIX}-daily-left-bar` },
          h('span', { className: `${PREFIX}-daily-left-title` }, t('daily.title')),
          h('button', {
            type: 'button',
            className: `${PREFIX}-daily-pill`,
            title: t('daily.newSessionTitle'),
            onClick: startNewSession,
          }, t('daily.newSession')),
          h('button', {
            type: 'button',
            className: `${PREFIX}-daily-pill`,
            title: t('daily.switchNativeTitle'),
            disabled: switchingSidebar,
            onClick: switchBackToNative,
          }, t('daily.switchNative'))),

        // Top search + 3-mode scope toggle + select button
        h('div', { className: `${PREFIX}-daily-hdr${inLeftSidebar ? ` ${PREFIX}-daily-hdr-compact` : ''}` },
          h('div', { className: `${PREFIX}-daily-search-row` },
            h('input', {
              type: 'search',
              className: `${PREFIX}-daily-input`,
              value: query,
              placeholder: t('daily.search'),
              'aria-label': t('daily.search'),
              onChange: (e) => setQuery(e.target.value),
            }),
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-pill`,
              'aria-pressed': contentEnabled ? 'true' : 'false',
              title: t('daily.scopeTitle'),
              onClick: cycleSearchScope,
            }, scopeLabel),
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-pill`,
              'aria-pressed': selectMode ? 'true' : 'false',
              onClick: () => {
                setSelectMode((prev) => !prev)
                setSelectedIds(new Set())
                setConfirmTarget(null)
                setMenuRowId(null)
                setEditingId(null)
                setEditConflict(null)
              },
            }, selectMode ? t('daily.cancel') : t('daily.select'))),
          // Horizontal filter chips: All, Pinned, dynamic tags
          h('div', { className: `${PREFIX}-daily-chips` },
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-chip`,
              'aria-pressed': filterMode === 'all' ? 'true' : 'false',
              onClick: () => setFilterMode('all'),
            }, t('daily.all')),
            h('button', {
              type: 'button',
              className: `${PREFIX}-daily-chip`,
              'aria-pressed': filterMode === 'pinned' ? 'true' : 'false',
              onClick: () => setFilterMode('pinned'),
            }, pinnedCount > 0 ? `★ ${t('daily.pinned')} (${pinnedCount})` : `★ ${t('daily.pinned')}`),
            ...allTags.map((tag) => h('button', {
              key: tag,
              type: 'button',
              className: `${PREFIX}-daily-chip`,
              'aria-pressed': filterMode === `tag:${tag}` ? 'true' : 'false',
              onClick: () => setFilterMode(filterMode === `tag:${tag}` ? 'all' : `tag:${tag}`),
            }, `#${tag}`)))),

        // Scrollable single-column body
        h('div', { className: `${PREFIX}-daily-body` },
          errorMsg && h('div', { className: `${PREFIX}-daily-err`, role: 'alert' }, errorMsg),
          activeSearchError && h('div', { className: `${PREFIX}-daily-err`, role: 'alert' }, activeSearchError),
          searchingContent && h('div', { className: `${PREFIX}-daily-status`, role: 'status' },
            indexingProgress !== null
              ? t('daily.indexing', indexingProgress)
              : t('daily.searching')),

          // Pinned group at top (only in default unfiltered view when pins exist)
          pinnedItems.length > 0 && h('div', { className: `${PREFIX}-daily-sec` },
            h('div', { className: `${PREFIX}-daily-sec-hdr` },
              h('button', {
                type: 'button',
                className: `${PREFIX}-daily-sec-btn`,
                'aria-expanded': pinnedOpen ? 'true' : 'false',
                onClick: () => setPinnedOpen((v) => !v),
              },
                h('span', null, pinnedOpen ? '▾' : '▸'),
                h('span', null, `★ ${t('daily.pinned')}`),
                h('span', { className: `${PREFIX}-daily-cnt` }, String(pinnedItems.length)))),
            pinnedOpen && h('div', { className: `${PREFIX}-daily-list` },
              ...pinnedItems.map((item) => renderRow(item, 'pin')))),

          dayGroups.length === 0 && !searchingContent
            ? h('div', { className: `${PREFIX}-daily-empty` }, t('daily.empty'))
            : dayGroups.map((group) => {
              const forceOpen = trimmedQuery !== '' || filterMode !== 'all'
              const isOpen = forceOpen ? true : (toggledDays[group.dayKey] ?? group.isToday)
              const groupIds = group.items.map((i) => i.id)
              const allGroupSelected = groupIds.length > 0 && groupIds.every((id) => selectedIds.has(id))
              return h('div', { key: group.dayKey, className: `${PREFIX}-daily-sec` },
                h('div', { className: `${PREFIX}-daily-sec-hdr` },
                  selectMode && h('input', {
                    type: 'checkbox',
                    className: `${PREFIX}-daily-chk`,
                    checked: allGroupSelected,
                    'aria-label': group.label,
                    onChange: () => toggleDaySelect(groupIds),
                  }),
                  h('button', {
                    type: 'button',
                    className: `${PREFIX}-daily-sec-btn`,
                    'aria-expanded': isOpen ? 'true' : 'false',
                    onClick: () => {
                      if (forceOpen) return
                      setToggledDays((prev) => ({ ...prev, [group.dayKey]: !isOpen }))
                    },
                  },
                    h('span', null, isOpen ? '▾' : '▸'),
                    h('span', null, group.label),
                    h('span', { className: `${PREFIX}-daily-cnt` }, String(group.items.length))),
                  !selectMode && h('button', {
                    type: 'button',
                    className: `${PREFIX}-daily-icon-btn ${PREFIX}-daily-icon-danger`,
                    title: t('daily.delete'),
                    'aria-label': t('daily.delete'),
                    onClick: () => setConfirmTarget({ ids: groupIds, label: group.label }),
                  }, h(TrashIcon, { size: 13 }))),
                isOpen && h('div', { className: `${PREFIX}-daily-list` },
                  ...group.items.map((item) => renderRow(item, group.dayKey))))
            })),

        // Sticky bottom bar for Select mode OR group delete confirmation
        (selectMode || confirmTarget !== null) && h('div', { className: `${PREFIX}-daily-bar` },
          confirmTarget !== null
            ? [
                h('span', { key: 'lbl', className: `${PREFIX}-daily-bar-cnt` },
                  deleting ? t('daily.deleting') : `${t('daily.confirmDelete')} (${confirmTarget.ids.length})`),
                h('button', {
                  key: 'no',
                  type: 'button',
                  className: `${PREFIX}-daily-act-btn`,
                  disabled: deleting,
                  onClick: () => setConfirmTarget(null),
                }, t('daily.cancel')),
                h('button', {
                  key: 'yes',
                  type: 'button',
                  className: `${PREFIX}-daily-act-btn ${PREFIX}-daily-act-danger`,
                  disabled: deleting,
                  onClick: () => runBatchDelete(confirmTarget.ids),
                }, t('daily.delete')),
              ]
            : [
                h('button', {
                  key: 'all',
                  type: 'button',
                  className: `${PREFIX}-daily-act-btn`,
                  onClick: () => setSelectedIds(allSelected ? new Set() : new Set(allVisibleIds)),
                }, t('daily.selectAll')),
                h('span', { key: 'cnt', className: `${PREFIX}-daily-bar-cnt` }, String(selectedIds.size)),
                h('button', {
                  key: 'del',
                  type: 'button',
                  className: `${PREFIX}-daily-act-btn ${PREFIX}-daily-act-danger`,
                  disabled: selectedIds.size === 0 || deleting,
                  onClick: () => setConfirmTarget({ ids: [...selectedIds], label: '' }),
                }, `${t('daily.delete')} (${selectedIds.size})`),
              ]))
    }

    return { apply, inject: ['slots', 'sessions'] }
  },
})
