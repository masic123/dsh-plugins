/**
 * Side Question (browser half).
 *
 * `/btw` is a Host command: the Host forks, sends the first question to the
 * child, and returns. This half reacts to that local command acknowledgement,
 * opens the official Side conversation tab for the matching child, and adds a
 * compact action strip above its composer. The strip can promote a finished
 * side question to an ordinary conversation, or archive it with Undo.
 */
(() => {
  'use strict'

  const NS = 'dsh.sideQuestion'
  const OWNED_KEY = 'dsh.side-question.owned.v1'
  const QUESTION_PREFIX = 'Side Question'
  const SIDECHAT_ADDRESS_PREFIX = 'dsh-resource://sidechat/session/'

  const EN = {
    badge: 'Side Question',
    hint: 'Isolated from main · read-only instruction · uses current permissions',
    hintTitle: 'This side question has its own copy of the conversation so far. It can inspect files, but is asked to stay read-only and never adds messages or tool calls to the main conversation. Follow up in the composer below.',
    working: 'Working in the background…',
    workingShort: 'Working…',
    readOnlyShort: 'Read-only',
    promote: 'Continue as conversation',
    promoting: 'Moving to a new conversation…',
    promoteDisabled: 'Wait for this side question to finish before continuing it as a new conversation.',
    archive: 'Archive',
    archiveTitle: 'Archive this side question?',
    archiveBody: 'It will be removed from the Session panel and its open tabs. Its history stays on disk and you can undo this. The main conversation is unchanged.',
    archiveRunning: 'Its running work will be stopped first.',
    archiveConfirm: 'Archive side question',
    archiveStopAndConfirm: 'Stop and archive',
    cancel: 'Cancel',
    archiving: 'Archiving…',
    promoteFailed: 'Could not continue this side question as a new conversation.',
    archiveFailed: 'Could not archive this side question. Please try again.',
    undoFailed: 'Could not undo the archive. Please try again.',
    archivedNotice: 'Side question archived.',
    undo: 'Undo',
    runningArchiveHint: 'The running side question will be stopped before it is archived.',
  }

  const ZH = {
    badge: 'Side Question',
    hint: '与主对话隔离 · 只读指令 · 沿用当前权限',
    hintTitle: '支线提问从当前对话分叉而来，拥有自己的上下文副本。它可以检查文件，但默认被要求只读，不会把消息或工具调用写回主对话。可在下方输入框继续追问。',
    working: '正在后台处理…',
    workingShort: '处理中…',
    readOnlyShort: '只读',
    promote: '转为正式对话',
    promoting: '正在转为正式对话…',
    promoteDisabled: '请等待支线提问完成，再把它转为正式对话。',
    archive: '归档',
    archiveTitle: '归档这条支线提问？',
    archiveBody: '它会从会话面板和已打开的标签中移除，历史仍保留在磁盘上，可以撤销归档。主对话不受影响。',
    archiveRunning: '它正在运行的任务会先被停止。',
    archiveConfirm: '归档支线提问',
    archiveStopAndConfirm: '停止并归档',
    cancel: '取消',
    archiving: '正在归档…',
    promoteFailed: '无法将这条支线提问转为正式对话，请重试。',
    archiveFailed: '无法归档这条支线提问，请重试。',
    undoFailed: '无法撤销归档，请重试。',
    archivedNotice: '支线提问已归档。',
    undo: '撤销',
    runningArchiveHint: '归档前会先停止仍在运行的支线提问。',
  }

  function createStore(initial) {
    let value = initial
    const listeners = new Set()
    return {
      getSnapshot: () => value,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
      set: (next) => {
        if (Object.is(value, next)) return
        value = next
        for (const listener of [...listeners]) listener()
      },
    }
  }

  /** Child Session id encoded in an official sidechat resource address. */
  function childIdFromContent(contentId) {
    if (typeof contentId !== 'string' || !contentId.startsWith(SIDECHAT_ADDRESS_PREFIX)) return undefined
    const encoded = contentId.slice(SIDECHAT_ADDRESS_PREFIX.length)
    if (encoded === '' || /[/?#]/u.test(encoded)) return undefined
    try {
      return decodeURIComponent(encoded)
    } catch {
      return undefined
    }
  }

  function sidechatAddress(childId) {
    return SIDECHAT_ADDRESS_PREFIX + encodeURIComponent(childId)
  }

  /** The Host puts this suffix after the question fragment; renames keep our ownership. */
  function isQuestionTitle(title) {
    return typeof title === 'string' && (
      title === QUESTION_PREFIX
      || / — Side Question(?: \(\d+\))?$/u.test(title)
      || title.startsWith(QUESTION_PREFIX + ' · ')
    )
  }

  function loadOwned() {
    try {
      const parsed = JSON.parse(window.localStorage.getItem(OWNED_KEY) || '[]')
      return new Set(Array.isArray(parsed) ? parsed.filter(id => typeof id === 'string') : [])
    } catch {
      return new Set()
    }
  }

  function saveOwned(owned) {
    try {
      window.localStorage.setItem(OWNED_KEY, JSON.stringify([...owned].slice(-200)))
    } catch {
      // Storage is only a reload hint; in-memory ownership still works.
    }
  }

  const CSS = [
    '.dsh-sq-dock {',
    '  container-type: inline-size;',
    '  box-sizing: border-box;',
    '  display: flex;',
    '  flex-wrap: wrap;',
    '  align-items: center;',
    '  gap: 6px 8px;',
    '  width: 100%;',
    '  padding: 7px 4px 1px;',
    '  color: var(--dsw-alias-label-secondary);',
    '  font-family: inherit;',
    '  font-size: 12px;',
    '  line-height: 18px;',
    '}',
    '.dsh-sq-dock__badge {',
    '  display: inline-flex;',
    '  align-items: center;',
    '  gap: 6px;',
    '  flex: 0 0 auto;',
    '  height: 22px;',
    '  padding: 0 8px 0 7px;',
    '  box-sizing: border-box;',
    '  border: 1px solid var(--dsw-alias-border-l1);',
    '  border-radius: 999px;',
    '  background: var(--dsw-alias-bg-layer-1);',
    '  color: var(--dsw-alias-label-primary);',
    '  font-size: 11px;',
    '  font-weight: 600;',
    '  letter-spacing: 0.02em;',
    '  white-space: nowrap;',
    '}',
    '.dsh-sq-dock__badge::before {',
    '  content: "";',
    '  display: block;',
    '  width: 6px;',
    '  height: 6px;',
    '  border-radius: 50%;',
    '  background: var(--dsw-alias-brand-primary);',
    '}',
    '.dsh-sq-dock__note {',
    '  flex: 1 1 120px;',
    '  min-width: 0;',
    '  overflow: hidden;',
    '  color: var(--dsw-alias-label-tertiary);',
    '  font-size: 11px;',
    '  line-height: 18px;',
    '  white-space: nowrap;',
    '  text-overflow: ellipsis;',
    '}',
    '.dsh-sq-dock__short { display: none; flex: 0 0 auto; color: var(--dsw-alias-label-tertiary); font-size: 11px; white-space: nowrap; }',
    '.dsh-sq-dock__spacer { flex: 1 1 0; min-width: 0; }',
    '.dsh-sq-dock__note + .dsh-sq-dock__spacer { display: none; }',
    '.dsh-sq-dock__button {',
    '  flex: 0 0 auto;',
    '  height: 26px;',
    '  padding: 0 8px;',
    '  border: 1px solid transparent;',
    '  border-radius: 8px;',
    '  background: transparent;',
    '  color: var(--dsw-alias-label-secondary);',
    '  font: inherit;',
    '  font-size: 12px;',
    '  line-height: 24px;',
    '  white-space: nowrap;',
    '  cursor: pointer;',
    '}',
    '.dsh-sq-dock__button:hover:not(:disabled) {',
    '  background: var(--dsw-alias-interactive-bg-hover);',
    '  color: var(--dsw-alias-label-primary);',
    '}',
    '.dsh-sq-dock__button--promote {',
    '  border-color: var(--dsw-alias-border-l1);',
    '  color: var(--dsw-alias-label-primary);',
    '}',
    '.dsh-sq-dock__button--danger:hover:not(:disabled) {',
    '  background: var(--dsw-alias-interactive-bg-hover);',
    '  color: var(--dsw-alias-state-error-primary);',
    '}',
    '.dsh-sq-dock__button:disabled { opacity: 0.45; cursor: default; }',
    '.dsh-sq-dock__button:focus-visible,',
    '.dsh-sq-dialog__button:focus-visible,',
    '.dsh-sq-toast__action:focus-visible {',
    '  outline: 2px solid var(--dsw-alias-brand-primary);',
    '  outline-offset: 2px;',
    '}',
    '.dsh-sq-dock__error {',
    '  flex: 1 0 100%;',
    '  margin: 1px 0 0;',
    '  color: var(--dsw-alias-state-error-primary);',
    '  font-size: 11px;',
    '  line-height: 17px;',
    '}',
    '@container (max-width: 430px) {',
    '  .dsh-sq-dock__note { display: none; }',
    '  .dsh-sq-dock__short { display: inline-flex; }',
    '  .dsh-sq-dock__spacer { display: block; }',
    '}',
    '.dsh-sq-scrim {',
    '  position: fixed;',
    '  inset: 0;',
    '  z-index: 2147483000;',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  padding: 24px;',
    '  box-sizing: border-box;',
    '  pointer-events: auto;',
    '  background: color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent);',
    '  font-family: inherit;',
    '}',
    '.dsh-sq-dialog {',
    '  box-sizing: border-box;',
    '  width: min(420px, 100%);',
    '  padding: 20px;',
    '  border: 1px solid var(--dsw-alias-border-l1);',
    '  border-radius: 18px;',
    '  background: var(--dsw-alias-bg-overlay);',
    '  color: var(--dsw-alias-label-primary);',
    '  box-shadow: 0 18px 48px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent);',
    '  font-family: inherit;',
    '}',
    '.dsh-sq-dialog__title { margin: 0; font-size: 16px; font-weight: 600; line-height: 24px; }',
    '.dsh-sq-dialog__body { margin: 8px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; line-height: 20px; }',
    '.dsh-sq-dialog__warning { margin: 8px 0 0; color: var(--dsw-alias-state-warn-primary); font-size: 12px; line-height: 18px; }',
    '.dsh-sq-dialog__error { margin: 10px 0 0; color: var(--dsw-alias-state-error-primary); font-size: 12px; line-height: 18px; }',
    '.dsh-sq-dialog__actions { display: flex; justify-content: flex-end; flex-wrap: wrap; gap: 8px; margin-top: 18px; }',
    '.dsh-sq-dialog__button {',
    '  height: 32px;',
    '  padding: 0 12px;',
    '  border: 1px solid var(--dsw-alias-border-l1);',
    '  border-radius: 10px;',
    '  background: transparent;',
    '  color: var(--dsw-alias-label-primary);',
    '  font: inherit;',
    '  font-size: 13px;',
    '  cursor: pointer;',
    '}',
    '.dsh-sq-dialog__button:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }',
    '.dsh-sq-dialog__button:disabled { opacity: 0.5; cursor: default; }',
    '.dsh-sq-dialog__button--danger {',
    '  border-color: transparent;',
    '  background: var(--dsw-alias-state-error-primary);',
    '  color: var(--dsw-alias-label-on-color);',
    '}',
    '.dsh-sq-dialog__button--danger:hover:not(:disabled) {',
    '  background: var(--dsw-alias-state-error-primary);',
    '  filter: brightness(1.08);',
    '}',
    '.dsh-sq-toast {',
    '  position: fixed;',
    '  left: 50%;',
    '  bottom: 24px;',
    '  z-index: 2147483000;',
    '  display: flex;',
    '  align-items: center;',
    '  gap: 14px;',
    '  max-width: calc(100vw - 32px);',
    '  padding: 10px 12px 10px 14px;',
    '  box-sizing: border-box;',
    '  border-radius: 12px;',
    '  background: var(--dsw-alias-toast-bg);',
    '  color: var(--dsw-alias-toast-label);',
    '  box-shadow: 0 10px 30px color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent);',
    '  font-family: inherit;',
    '  font-size: 13px;',
    '  line-height: 20px;',
    '  transform: translateX(-50%);',
    '  pointer-events: auto;',
    '}',
    '.dsh-sq-toast__action {',
    '  flex: 0 0 auto;',
    '  padding: 3px 6px;',
    '  border: 0;',
    '  border-radius: 6px;',
    '  background: transparent;',
    '  color: var(--dsw-alias-toast-action);',
    '  font: inherit;',
    '  font-weight: 600;',
    '  cursor: pointer;',
    '}',
    '.dsh-sq-toast__action:hover { background: color-mix(in srgb, currentColor 12%, transparent); }',
  ].join('\n')

  window.__ModuleLoader__.load({
    id: '@local/dsh-side-question',
    factory(require) {
      const React = require('react')
      const h = React.createElement

      function SideQuestionDock({
        sessionId,
        useSessions,
        t,
        requestArchive,
        promote,
        useOwned,
      }) {
        const owned = useOwned(value => value.has(sessionId))
        const origin = useSessions(list => list.byId[sessionId]?.origin)
        const title = useSessions(list => list.byId[sessionId]?.displayTitle)
        const running = useSessions(list => list.byId[sessionId]?.running === true)
        const busyState = React.useState(null)
        const busy = busyState[0]
        const setBusy = busyState[1]
        const errorState = React.useState('')
        const error = errorState[0]
        const setError = errorState[1]
        const applyHere = origin === 'side' && (owned || isQuestionTitle(title))

        const onPromote = async () => {
          if (busy !== null || running) return
          setBusy('promote')
          setError('')
          try {
            await promote(sessionId)
          } catch (_reason) {
            setBusy(null)
            setError(t('promoteFailed'))
          }
        }

        if (!applyHere) return null
        const hint = running ? t('working') : t('hint')
        const shortHint = running ? t('workingShort') : t('readOnlyShort')

        return h('div', { className: 'dsh-sq-dock', 'data-dsh-side-question': sessionId },
          h('style', null, CSS),
          h('span', { className: 'dsh-sq-dock__badge', title: t('hintTitle') }, t('badge')),
          h('span', { className: 'dsh-sq-dock__note', title: t('hintTitle') }, hint),
          h('span', { className: 'dsh-sq-dock__short', title: running ? t('working') : t('hintTitle') }, shortHint),
          h('span', { className: 'dsh-sq-dock__spacer' }),
          h('button', {
            type: 'button',
            className: 'dsh-sq-dock__button dsh-sq-dock__button--promote',
            disabled: busy !== null || running,
            title: running ? t('promoteDisabled') : t('promote'),
            onClick: onPromote,
          }, busy === 'promote' ? t('promoting') : t('promote')),
          h('button', {
            type: 'button',
            className: 'dsh-sq-dock__button dsh-sq-dock__button--danger',
            disabled: busy !== null,
            title: running ? t('runningArchiveHint') : t('archive'),
            onClick: () => { setError(''); requestArchive(sessionId) },
          }, t('archive')),
          error === '' ? null : h('p', { className: 'dsh-sq-dock__error', role: 'alert' }, error),
        )
      }

      function SideQuestionDialog({
        usePending,
        useNotice,
        closeArchive,
        confirmArchive,
        undoArchive,
        t,
      }) {
        const pending = usePending(value => value)
        const notice = useNotice(value => value)
        const busyState = React.useState(false)
        const busy = busyState[0]
        const setBusy = busyState[1]
        const errorState = React.useState('')
        const error = errorState[0]
        const setError = errorState[1]
        const titleId = React.useId()
        const bodyId = React.useId()
        const warningId = React.useId()
        const dialogRef = React.useRef(null)
        const restoreRef = React.useRef(null)

        React.useEffect(() => {
          setBusy(false)
          setError('')
        }, [pending?.sessionId])

        React.useEffect(() => {
          if (pending === null) return undefined
          restoreRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
          return () => {
            const restore = restoreRef.current
            restoreRef.current = null
            if (restore !== null && restore.isConnected) {
              try { restore.focus() } catch (_focusFailure) {}
            }
          }
        }, [pending?.sessionId])

        React.useEffect(() => {
          if (pending === null) return undefined
          const onKeyDown = (event) => {
            if (event.key === 'Escape' && !busy) {
              event.preventDefault()
              closeArchive()
              return
            }
            if (event.key !== 'Tab') return
            const dialog = dialogRef.current
            if (dialog === null) return
            const focusable = [...dialog.querySelectorAll('button:not(:disabled), [href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])')]
            if (focusable.length === 0) {
              event.preventDefault()
              return
            }
            const first = focusable[0]
            const last = focusable[focusable.length - 1]
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault()
              first.focus()
            }
          }
          window.addEventListener('keydown', onKeyDown, true)
          return () => { window.removeEventListener('keydown', onKeyDown, true) }
        }, [pending, busy, closeArchive])

        if (pending === null && notice === null) return null

        const onConfirm = async () => {
          if (busy) return
          setBusy(true)
          setError('')
          try {
            await confirmArchive()
            setBusy(false)
          } catch (_reason) {
            setBusy(false)
            setError(t('archiveFailed'))
          }
        }

        return h(React.Fragment, null,
          h('style', null, CSS),
          pending === null ? null : h('div', {
            className: 'dsh-sq-scrim',
            onMouseDown: (event) => { if (event.target === event.currentTarget && !busy) closeArchive() },
          },
          h('div', {
            className: 'dsh-sq-dialog',
            ref: dialogRef,
            role: 'alertdialog',
            'aria-modal': 'true',
            'aria-labelledby': titleId,
            'aria-describedby': pending.running ? `${bodyId} ${warningId}` : bodyId,
          },
          h('h2', { className: 'dsh-sq-dialog__title', id: titleId }, t('archiveTitle')),
          h('p', { className: 'dsh-sq-dialog__body', id: bodyId }, t('archiveBody')),
          pending.running ? h('p', { className: 'dsh-sq-dialog__warning', id: warningId }, t('archiveRunning')) : null,
          error === '' ? null : h('p', { className: 'dsh-sq-dialog__error', role: 'alert' }, error),
          h('div', { className: 'dsh-sq-dialog__actions' },
            h('button', {
              type: 'button',
              className: 'dsh-sq-dialog__button',
              disabled: busy,
              autoFocus: true,
              onClick: closeArchive,
            }, t('cancel')),
            h('button', {
              type: 'button',
              className: 'dsh-sq-dialog__button dsh-sq-dialog__button--danger',
              disabled: busy,
              onClick: onConfirm,
            }, busy ? t('archiving') : pending.running ? t('archiveStopAndConfirm') : t('archiveConfirm')),
          ))),
          notice === null ? null : h('div', { className: 'dsh-sq-toast', role: 'status' },
            h('span', null, notice.error === true ? t('undoFailed') : t('archivedNotice')),
            notice.error === true ? null : h('button', {
              type: 'button',
              className: 'dsh-sq-toast__action',
              onClick: () => { void undoArchive() },
            }, t('undo'))),
        )
      }

      function apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'side question: dictionaries')
        const ownedStore = createStore(loadOwned())
        const pendingArchive = createStore(null)
        const noticeStore = createStore(null)
        let noticeTimer = null
        const clearNoticeTimer = () => {
          if (noticeTimer !== null) {
            clearTimeout(noticeTimer)
            noticeTimer = null
          }
        }
        const showNotice = (notice, holdMs) => {
          clearNoticeTimer()
          noticeStore.set(notice)
          noticeTimer = setTimeout(() => {
            noticeTimer = null
            noticeStore.set(null)
          }, holdMs)
        }
        ctx.effect(() => () => { clearNoticeTimer() }, 'side question: notice lifetime')

        // The child Session list is authoritative for ownership and liveness.
        // Keep a small reload hint in localStorage so a renamed tab still gets
        // its Side Question controls.
        const markOwned = (id) => {
          if (ownedStore.getSnapshot().has(id)) return
          const next = new Set(ownedStore.getSnapshot())
          next.add(id)
          ownedStore.set(next)
          saveOwned(next)
        }

        // A /btw child is recognized by its Host-assigned title suffix. Open a
        // newly discovered question beside its source only while that source
        // is the conversation on screen. Children already present when the
        // plugin mounts (a reload, or the official Session panel list) are left
        // to the Sidebar's own saved layout and the panel's click-to-open row.
        // This deliberately does not depend on a separate command event, so a
        // dropped event or a title that arrives a moment after the Session row
        // cannot lose the tab.
        const autoOpened = new Set()
        const openRetries = new Map()
        let seeded = false
        let retryTimer = null

        const scheduleRetry = () => {
          if (retryTimer !== null) return
          retryTimer = setTimeout(() => {
            retryTimer = null
            inspectChildren()
          }, 100)
        }

        const inspectChildren = () => {
          const snapshot = ctx.sessions.list.getSnapshot()
          if (!seeded) {
            // Wait for the initial catalog. On a page reload the plugin can
            // mount while the list is pending; older Side Question sessions
            // that arrive with that first catalog are restored by the saved
            // Sidebar layout, not treated as newly asked.
            if (snapshot.phase !== 'ready') return
            seeded = true
            for (const [id, row] of Object.entries(snapshot.byId)) {
              if (row?.origin === 'side') {
                autoOpened.add(id)
                if (isQuestionTitle(row.displayTitle)) markOwned(id)
              }
            }
            return
          }
          const mounted = ctx.sidebarRight.mounted.getSnapshot()
          for (const [id, row] of Object.entries(snapshot.byId)) {
            if (row?.origin !== 'side' || !row.parentId) continue
            const eligible = isQuestionTitle(row.displayTitle)
            if (eligible && !ownedStore.getSnapshot().has(id)) markOwned(id)
            if (!eligible || autoOpened.has(id) || mounted !== row.parentId) continue
            try {
              ctx.sidebarRight.openResource(sidechatAddress(id), { kind: 'sidechat' })
              autoOpened.add(id)
              openRetries.delete(id)
            } catch (error) {
              // `mounted` can change in the commit just before the matching
              // surface exists. Retry briefly without letting a subscriber
              // throw into the Session store's notifier.
              const attempts = (openRetries.get(id) ?? 0) + 1
              if (attempts >= 25) {
                autoOpened.add(id)
                openRetries.delete(id)
                ctx.logger.warn('side question: could not open its Sidebar tab', error)
              } else {
                openRetries.set(id, attempts)
                scheduleRetry()
              }
            }
          }
        }
        ctx.effect(() => {
          const offList = ctx.sessions.list.subscribe(inspectChildren)
          const offMounted = ctx.sidebarRight.mounted.subscribe(inspectChildren)
          inspectChildren()
          return () => {
            offList()
            offMounted()
            if (retryTimer !== null) {
              clearTimeout(retryTimer)
              retryTimer = null
            }
          }
        }, 'side question: discover and open new side questions')

        const waitListed = (id) => {
          if (ctx.sessions.list.getSnapshot().byId[id] !== undefined) return Promise.resolve()
          return new Promise((resolve) => {
            let settled = false
            let off = () => {}
            const finish = () => {
              if (settled) return
              settled = true
              clearTimeout(timer)
              off()
              resolve()
            }
            const timer = setTimeout(finish, 5000)
            off = ctx.sessions.list.subscribe(() => {
              if (ctx.sessions.list.getSnapshot().byId[id] !== undefined) finish()
            })
            if (ctx.sessions.list.getSnapshot().byId[id] !== undefined) finish()
          })
        }

        const promote = async (childId) => {
          const row = ctx.sessions.list.getSnapshot().byId[childId]
          if (row === undefined || row.origin !== 'side') throw new Error('not a side question')
          if (row.running) throw new Error('side question is still running')
          // Fork the whole finished side history into a normal Session. A
          // normal fork inherits no origin, so the new conversation appears in
          // the workspace sidebar. Then replace the side tab with it and
          // archive the old side row so it is not duplicated.
          const nextId = await ctx.uiWorkspace.forkSession(childId)
          await waitListed(nextId)
          // Drop the Side Question marker and sibling ordinal so the promoted
          // conversation keeps the subject as a normal conversation title.
          const rawTitle = row.title ?? row.displayTitle
          const marked = / — Side Question(?: \(\d+\))?$/u.test(rawTitle) || rawTitle.startsWith('Side Question · ')
          const title = marked
            ? rawTitle
              .replace(/ — Side Question(?: \(\d+\))?$/u, '')
              .replace(/^Side Question · /u, '')
              .replace(/ \(\d+\)$/u, '')
              .trim()
            : rawTitle.trim()
          if (title !== '' && title !== row.title) {
            try {
              const renamed = await ctx.remote.session.rename({ sessionId: nextId, title })
              if (!renamed.ok) ctx.logger.warn('side question: could not rename the promoted conversation', renamed.error)
            } catch (error) {
              ctx.logger.warn('side question: could not rename the promoted conversation', error)
            }
          }
          ctx.uiWorkspace.openSession(nextId)
          const address = sidechatAddress(childId)
          for (const entry of ctx.sidebarRight.openTabs.getSnapshot()) {
            if (entry.contentId === address) ctx.sidebarRight.closeIn(entry.sessionId, entry.tabId)
          }
          try {
            await ctx.uiWorkspace.archiveSession(childId)
          } catch (error) {
            ctx.logger.warn('side question: could not archive the promoted source', error)
          }
          return nextId
        }

        const requestArchive = (sessionId) => {
          const row = ctx.sessions.list.getSnapshot().byId[sessionId]
          if (row === undefined || row.origin !== 'side') return
          pendingArchive.set({ sessionId, parentId: row.parentId, running: row.running === true })
        }
        const closeArchive = () => { pendingArchive.set(null) }
        const confirmArchive = async () => {
          const pending = pendingArchive.getSnapshot()
          if (pending === null) return
          await ctx.uiWorkspace.archiveSession(pending.sessionId, { stopActivity: true })
          pendingArchive.set(null)
          showNotice({ sessionId: pending.sessionId, parentId: pending.parentId }, 10000)
        }
        const undoArchive = async () => {
          const notice = noticeStore.getSnapshot()
          if (notice === null || notice.sessionId === undefined) return
          clearNoticeTimer()
          noticeStore.set(null)
          try {
            await ctx.uiWorkspace.unarchiveSession(notice.sessionId)
            if (ctx.sidebarRight.mounted.getSnapshot() === notice.parentId) {
              ctx.sidebarRight.openResource(sidechatAddress(notice.sessionId), { kind: 'sidechat' })
            }
          } catch (error) {
            ctx.logger.warn('side question: could not undo the archive', error)
            showNotice({ error: true }, 6000)
          }
        }

        const useOwned = (selector) => React.useSyncExternalStore(
          ownedStore.subscribe,
          () => selector(ownedStore.getSnapshot()),
          () => selector(ownedStore.getSnapshot()),
        )

        ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
          name: 'conversation.input.dock',
          id: 'side-question',
          order: 40,
          locale: NS,
          inject: () => ({ requestArchive, promote, useOwned }),
        }, SideQuestionDock))

        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'side-question.archive',
          locale: NS,
          inject: () => ({
            hooks: { pending: pendingArchive, notice: noticeStore },
            closeArchive,
            confirmArchive,
            undoArchive,
          }),
        }, SideQuestionDialog))
      }

      return {
        inject: ['slots', 'locale', 'sessions', 'uiWorkspace', 'sidebarRight', 'remote', 'remote.session'],
        apply,
      }
    },
  })
})()
