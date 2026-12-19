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
        'toast.deleted': 'Session permanently deleted',
        'toast.cleaned': 'Leftover session records cleared',
        'toast.partial': 'Deleted, but some session data could not be removed. See the host log.',
        'settings.title': 'Display language',
        'settings.desc': 'Language for the plugin summary, delete menu, confirmation dialog, and notifications.',
        'settings.auto': 'Auto (DSH)',
        'settings.saved': 'Language saved',
        'settings.saveFailed': 'Could not save language: {message}',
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
        'toast.deleted': '已彻底删除会话',
        'toast.cleaned': '已清理残留的会话记录',
        'toast.partial': '已删除，但部分会话数据未能移除，详情见宿主日志。',
        'settings.title': '显示语言',
        'settings.desc': '用于插件说明、删除菜单、确认弹窗和通知的显示语言。',
        'settings.auto': '自动（跟随 DSH）',
        'settings.saved': '语言已保存',
        'settings.saveFailed': '无法保存语言：{message}',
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
        'toast.deleted': 'Oturum kalıcı olarak silindi',
        'toast.cleaned': 'Kalan oturum kayıtları temizlendi',
        'toast.partial': 'Silindi, ancak bazı oturum verileri kaldırılamadı. Host log’una bak.',
        'settings.title': 'Görüntüleme dili',
        'settings.desc': 'Eklenti açıklaması, silme menüsü, onay penceresi ve bildirimler için kullanılacak dil.',
        'settings.auto': 'Otomatik (DSH)',
        'settings.saved': 'Dil kaydedildi',
        'settings.saveFailed': 'Dil kaydedilemedi: {message}',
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
.${PREFIX}-about{display:flex;flex-direction:column;gap:6px;margin-top:6px;padding-top:10px;border-top:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.25))}
.${PREFIX}-about-row{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#6b6b70)}
.${PREFIX}-about-row b{font-weight:600;color:var(--dsw-alias-label-primary,inherit)}
`

    /** One pending purge request: `{sessionId, displayTitle, seq}` or null. */
    let requestStore = createStore(null)
    let batchRequestStore = createStore(null)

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

    /** Language selector shown on this plugin's page under Plugins. */
    function SettingsPanel(props) {
      const language = React.useSyncExternalStore(
        (notify) => languageStore.subscribe(notify),
        () => languageStore.getSnapshot(),
      )
      const [saving, setSaving] = React.useState(false)
      const [status, setStatus] = React.useState(null)
      const [error, setError] = React.useState(null)
      const t = props.t

      const options = [
        ['auto', translate(t, 'settings.auto')],
        ['tr', 'Türkçe'],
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

      // Load the persisted display language once on startup.
      call({ action: 'get-settings' })
        .then((data) => {
          if (typeof data?.language === 'string') languageStore.set(data.language)
        })
        .catch(() => {
          // Keep 'auto' if the host route is not reachable yet.
        })

      try {
        const locale = ctx.get?.('locale')
        if (locale !== undefined && typeof locale.register === 'function') {
          ctx.effect(() => locale.register(NS, MESSAGES), `${NS}: dictionaries`)
          // The active language is not fixed: DSH ships a language row that can
          // switch at runtime, and the built-in table must follow it. Reading it
          // once at activation would leave the dialog in the language that was
          // active when the page loaded.
          const adopt = (active) => {
            if (typeof active !== 'string') return
            const tag = active.toLowerCase()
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
    }

    return { apply, inject: ['slots', 'sessions'] }
  },
})
