/**
 * Multi-model roundtable — browser half.
 *
 * Registers a native Conversation View named 群聊 / Group chat. The view has
 * its own same-origin room API on the Host: participants take turns in order,
 * see the shared transcript, and the view streams each reply through polling.
 */
(() => {
  'use strict'

  const NS = 'dsh.groupChat'
  const API = '/api/dsh-group-chat'
  const MAX_PARTICIPANTS = 8

  const EN = {
    viewLabel: 'Group chat',
    title: 'Multi-model roundtable',
    subtitle: 'A moderator agent decides who speaks next and summarizes; every participant sees the same shared transcript.',
    adjust: 'Participants',
    clear: 'New chat',
    loading: 'Loading group chat…',
    loadFailed: 'Could not load the group chat.',
    retry: 'Retry',
    emptyTitle: 'Start a roundtable',
    emptyBody: 'Send a topic below. The models will answer in order and respond to one another; you can join again at any time.',
    setupTitle: 'Choose participants',
    setupHint: 'Only model routes authorized for subagent selection are listed. Every participant receives the same discussion history.',
    searchPlaceholder: 'Filter models',
    roundsLabel: 'Reply limit',
    roundsHint: 'The moderator decides who speaks next and when to stop. This caps how many participant replies one round may use.',
    hostLabel: 'Moderator',
    hostHint: 'The moderator chooses who speaks next, what to ask, and summarizes when the discussion is complete.',
    hostBadge: 'Moderator',
    noHost: 'Choose a moderator.',
    apply: 'Apply',
    cancel: 'Cancel',
    noSelection: 'Select at least one model.',
    noModels: 'No models are available. Authorize model routes in the subagent model selection settings first.',
    placeholder: 'Ask a question or reply to the table…',
    busyPlaceholder: 'The models are talking… you can draft your next message.',
    send: 'Send',
    stop: 'Stop',
    thinking: 'Thinking…',
    speaking: 'is speaking…',
    working: 'Working…',
    idleStatus: 'They speak in turn and each reply is visible to the others.',
    you: 'User',
    failed: 'This reply failed.',
    stopped: 'Stopped.',
    clearConfirm: 'Clear this group chat? All messages in this view will be removed. The main Chat transcript is not affected.',
    configError: 'Could not update participants.',
    newReplies: 'New replies — jump to latest',
    busyLocked: 'Participants can be changed after this round finishes.',
    busyEdit: 'Wait for the current round to finish before changing participants.',
    updatedNote: 'Participants updated. The new line-up applies from the next message.',
    noMatch: 'No model matches this filter.',
    clearFilter: 'Clear filter',
    selectedCountLabel: 'Selected',
    partialFailure: 'Some models failed this round. See the red bubble for details; send again to retry.',
    failedParticipant: 'This model failed in the most recent round.'
  }

  const ZH = {
    viewLabel: '群聊',
    title: '多模型圆桌群聊',
    subtitle: '一位主持人 agent 决定谁发言、问什么，并在最后总结；所有参与模型共享同一份发言记录。',
    adjust: '参与模型',
    clear: '新对话',
    loading: '正在加载群聊…',
    loadFailed: '无法加载群聊。',
    retry: '重试',
    emptyTitle: '开始一场圆桌讨论',
    emptyBody: '在下方输入题目。模型会依次发言、互相回应；你随时可以继续接话。',
    setupTitle: '选择参与模型',
    setupHint: '只列出已获授权、可用于子智能体的模型路由。所有参与者都会拿到同一份讨论记录。',
    searchPlaceholder: '筛选模型',
    roundsLabel: '发言次数上限',
    roundsHint: '主持人决定谁接着发言、何时结束。这里限制一轮最多有多少次参与者回复。',
    hostLabel: '主持人',
    hostHint: '主持人决定下一位谁发言、问什么，并在合适时结束并总结。主持人不充当普通的轮值发言者。',
    hostBadge: '主持',
    noHost: '请选择一位主持人。',
    apply: '应用',
    cancel: '取消',
    noSelection: '请至少选择一个模型。',
    noModels: '没有可选模型。请先在子智能体模型选择设置中授权模型路由。',
    placeholder: '输入一个题目，或回应圆桌里的讨论…',
    busyPlaceholder: '模型正在讨论……你可以先起草下一条消息。',
    send: '发送',
    stop: '停止',
    thinking: '思考中…',
    speaking: '正在发言…',
    working: '正在进行…',
    idleStatus: '模型依次发言，每个人的回答都会进入共享的讨论记录。',
    you: '用户',
    failed: '本轮发言失败。',
    stopped: '已停止。',
    clearConfirm: '清空这个群聊？本视图中的所有消息都会被删除，主对话 Chat 的记录不受影响。',
    configError: '无法更新参与模型。',
    newReplies: '有新发言，跳到最新 ↓',
    busyLocked: '本轮结束后可调整参与模型。',
    busyEdit: '本轮尚未结束，请稍后调整参与模型。',
    updatedNote: '参与模型已更新，从下一条消息开始生效。',
    noMatch: '没有符合筛选条件的模型。',
    clearFilter: '清除筛选',
    selectedCountLabel: '已选',
    partialFailure: '本轮有模型发言失败，详见红色气泡；再次发送可重试。',
    failedParticipant: '该模型在最近一轮中发言失败。'
  }

  const CSS = `
[data-conversation-content]:has([data-dsh-group-chat]) [data-conversation-region="composer"] { display: none !important; }
.dcg { position: relative; display: flex; flex-direction: column; flex: 1 1 auto; box-sizing: border-box; width: 100%; max-width: 980px; margin: 0 auto; padding: 8px 28px 24px; min-height: min(720px, calc(100dvh - 200px)); color: var(--dsw-alias-label-primary); font-family: inherit; font-size: 14px; line-height: 1.65; }
.dcg *, .dcg *::before, .dcg *::after { box-sizing: border-box; }
.dcg-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 12px 24px; padding: 8px 0 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dcg-head-text { min-width: 0; }
.dcg-title { margin: 0; font-size: 22px; line-height: 1.3; font-weight: 650; letter-spacing: -0.01em; }
.dcg-subtitle { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.dcg-head-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dcg-btn { appearance: none; display: inline-flex; align-items: center; justify-content: center; min-height: 32px; padding: 0 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 13px; line-height: 1.2; white-space: nowrap; cursor: pointer; }
.dcg-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dcg-btn:disabled { opacity: 0.45; cursor: default; }
.dcg-btn--primary { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-on-color); }
.dcg-btn--primary:hover:not(:disabled) { background: var(--dsw-alias-brand-primary); filter: brightness(1.06); }
.dcg-btn:focus-visible, .dcg-search:focus-visible, .dcg-textarea:focus-visible, .dcg-select:focus-visible, .dcg-option:focus-within { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dcg-members { display: flex; flex-wrap: wrap; gap: 6px 8px; margin: 12px 0 0; }
.dcg-member { display: inline-flex; align-items: center; gap: 6px; max-width: 100%; padding: 3px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: var(--dsw-alias-bg-layer-1); font-size: 12px; line-height: 20px; }
.dcg-member__dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--dsw-alias-brand-primary); }
.dcg-member--failed { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 45%, var(--dsw-alias-border-l1)); }
.dcg-member--failed .dcg-member__dot { background: var(--dsw-alias-state-error-primary); }
.dcg-member__name { font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 200px; }
.dcg-member__provider { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dcg-members-meta { align-self: center; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dcg-alert { margin: 10px 0 0; padding: 8px 12px; border: 1px solid var(--dsw-alias-state-error-primary); border-radius: 9px; color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, transparent); font-size: 13px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dcg-notice { margin: 10px 0 0; padding: 8px 12px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-secondary); font-size: 13px; }
.dcg-panel { margin: 12px 0 0; padding: 14px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; background: var(--dsw-alias-bg-layer-1); }
.dcg-panel__title { margin: 0; font-size: 14px; font-weight: 650; }
.dcg-panel__hint { margin: 4px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dcg-search { width: 100%; margin-top: 10px; padding: 8px 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: inherit; font: inherit; font-size: 13px; }
.dcg-panel__count { margin-top: 6px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dcg-options { margin-top: 8px; max-height: 270px; overflow: auto; padding-right: 4px; }
.dcg-group { margin-top: 10px; }
.dcg-group__title { font-size: 12px; font-weight: 650; letter-spacing: 0.04em; color: var(--dsw-alias-label-secondary); text-transform: uppercase; }
.dcg-options-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 4px 12px; margin-top: 4px; }
.dcg-option { display: flex; align-items: flex-start; gap: 7px; min-width: 0; padding: 3px 4px; border-radius: 7px; cursor: pointer; }
.dcg-option:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dcg-option input { margin-top: 4px; accent-color: var(--dsw-alias-brand-primary); }
.dcg-option__text { display: flex; flex-direction: column; gap: 1px; min-width: 0; }
.dcg-option__name { font-size: 13px; }
.dcg-option__provider { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dcg-panel-foot { display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: space-between; gap: 12px; margin-top: 12px; padding-top: 12px; border-top: 1px solid var(--dsw-alias-border-l1); }
.dcg-rounds { display: flex; flex-direction: column; gap: 4px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dcg-select { height: 30px; padding: 0 6px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-base); color: inherit; font: inherit; font-size: 13px; }
.dcg-panel-actions { display: flex; gap: 8px; }
.dcg-panel-note { margin: 6px 0 0; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.dcg-thread { display: flex; flex: 1 1 auto; flex-direction: column; gap: 16px; padding: 18px 0 8px; }
.dcg-empty { max-width: 520px; margin: 30px auto 20px; padding: 22px 24px; text-align: center; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 16px; color: var(--dsw-alias-label-secondary); background: color-mix(in srgb, var(--dsw-alias-bg-layer-1) 70%, transparent); }
.dcg-empty__title { margin: 0 0 6px; color: var(--dsw-alias-label-primary); font-size: 17px; font-weight: 650; }
.dcg-empty__body { margin: 0; font-size: 13px; }
.dcg-msg { display: flex; flex-direction: column; min-width: 0; max-width: 88%; }
.dcg-msg--assistant { align-self: flex-start; width: 100%; max-width: 84%; }
.dcg-msg--user { align-self: flex-end; align-items: flex-end; max-width: 78%; }
.dcg-msg__speaker { display: flex; align-items: center; gap: 7px; min-width: 0; margin: 0 0 4px 2px; }
.dcg-avatar { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 22px; height: 22px; border-radius: 7px; color: var(--dsw-alias-label-on-color); font-size: 12px; font-weight: 700; line-height: 1; }
.dcg-msg__name { overflow: hidden; font-size: 13px; font-weight: 650; white-space: nowrap; text-overflow: ellipsis; }
.dcg-msg__provider { overflow: hidden; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; text-overflow: ellipsis; }
.dcg-bubble { min-width: 0; padding: 9px 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 4px 14px 14px 14px; background: var(--dsw-alias-bg-layer-1); }
.dcg-msg--user .dcg-bubble { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 28%, var(--dsw-alias-border-l1)); border-radius: 14px 4px 14px 14px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 15%, var(--dsw-alias-bg-layer-1)); }
.dcg-msg__body { white-space: pre-wrap; overflow-wrap: anywhere; word-break: break-word; font-size: 14px; line-height: 1.7; }
.dcg-msg__error { margin-top: 6px; color: var(--dsw-alias-state-error-primary); font-size: 12px; white-space: pre-wrap; overflow-wrap: anywhere; }
.dcg-msg__cancelled { margin-top: 6px; color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.dcg-msg__meta { margin: 3px 4px 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dcg-caret { display: inline-block; margin-left: 2px; color: var(--dsw-alias-brand-primary); animation: dcg-blink 1.1s steps(2, start) infinite; }
.dcg-thinking { color: var(--dsw-alias-label-tertiary); font-size: 13px; }
@keyframes dcg-blink { to { visibility: hidden; } }
.dcg-foot { position: sticky; bottom: 12px; z-index: 2; margin-top: 8px; padding-top: 10px; background: linear-gradient(180deg, transparent 0, var(--dsw-alias-bg-base) 22px); }
.dcg-jump { display: block; margin: 0 auto 6px; padding: 4px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; cursor: pointer; }
.dcg-jump:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dcg-status { display: flex; align-items: center; gap: 6px; min-height: 22px; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dcg-pulse { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-brand-primary); animation: dcg-pulse 1.2s ease-in-out infinite; }
@keyframes dcg-pulse { 0%, 100% { opacity: 0.35; transform: scale(0.85); } 50% { opacity: 1; transform: scale(1); } }
.dcg-composer { display: flex; align-items: flex-end; gap: 8px; padding: 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 16px; background: var(--dsw-alias-bg-layer-1); }
.dcg-textarea { flex: 1 1 auto; width: 100%; min-width: 0; min-height: 24px; max-height: 150px; resize: none; padding: 5px 6px; border: 0; outline: none; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 14px; line-height: 1.55; }
.dcg-textarea::placeholder { color: var(--dsw-alias-label-tertiary); }
.dcg-textarea:disabled { opacity: 0.6; }
.dcg-composer .dcg-btn { flex: none; min-width: 56px; height: 34px; }
.dcg-footnote { margin: 6px 2px 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dcg-loading { display: flex; flex: 1 1 auto; flex-direction: column; align-items: center; justify-content: center; gap: 10px; min-height: 300px; color: var(--dsw-alias-label-secondary); font-size: 13px; }
.dcg-host-field { display: flex; flex-direction: column; gap: 4px; margin-top: 10px; }
.dcg-host-label { color: var(--dsw-alias-label-secondary); font-size: 12px; font-weight: 650; }
.dcg-host-select { max-width: 100%; }
.dcg-host-field .dcg-panel-note { margin-top: 0; }
.dcg-member--host { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 9%, var(--dsw-alias-bg-layer-1)); }
.dcg-host-tag { flex: none; padding: 0 5px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent); color: var(--dsw-alias-brand-primary); font-size: 11px; font-weight: 650; line-height: 18px; white-space: nowrap; }
.dcg-msg--host .dcg-bubble { border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1)); background: color-mix(in srgb, var(--dsw-alias-brand-primary) 6%, var(--dsw-alias-bg-layer-1)); }
.dcg-msg--host .dcg-msg__name { color: var(--dsw-alias-brand-primary); }
.dcg-msg__to { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
@media (max-width: 640px) {
  .dcg { padding: 6px 16px 18px; }
  .dcg-title { font-size: 19px; }
  .dcg-msg { max-width: 96%; }
  .dcg-msg--assistant { max-width: 100%; }
  .dcg-msg--user { max-width: 90%; }
}
`

  function requestJson(url, options) {
    return fetch(url, Object.assign({ credentials: 'same-origin' }, options || {})).then(response => {
      return response.text().then(text => {
        let payload = null
        try { payload = text === '' ? null : JSON.parse(text) } catch { /* handled below */ }
        if (!response.ok || payload === null || payload.ok !== true) {
          const message = payload && typeof payload.error === 'string' && payload.error !== ''
            ? payload.error
            : `HTTP ${response.status}`
          throw new Error(message)
        }
        return payload
      })
    })
  }

  function getState(sessionId) {
    return requestJson(`${API}/state?sessionId=${encodeURIComponent(sessionId)}`)
  }

  function postAction(sessionId, body) {
    return requestJson(`${API}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.assign({ sessionId }, body)),
    })
  }

  function errorText(error) {
    if (error !== null && typeof error === 'object' && typeof error.message === 'string') return error.message
    return String(error)
  }

  function groupByProvider(catalog, filter) {
    const query = filter.trim().toLowerCase()
    const map = new Map()
    for (const entry of catalog) {
      if (query !== '') {
        const haystack = `${entry.name} ${entry.providerName} ${entry.provider} ${entry.model}`.toLowerCase()
        if (!haystack.includes(query)) continue
      }
      let group = map.get(entry.provider)
      if (group === undefined) {
        group = { id: entry.provider, title: entry.providerName || entry.provider, entries: [] }
        map.set(entry.provider, group)
      }
      group.entries.push(entry)
    }
    return [...map.values()]
  }

  window.__ModuleLoader__.load({
    id: '@local/dsh-group-chat',
    factory(require) {
      const React = require('react')
      const h = React.createElement
      const AVATAR_ACCENTS = [
        'var(--dsw-alias-brand-primary)',
        'var(--dsw-alias-state-business-primary)',
        'var(--dsw-alias-state-success-primary)',
        'var(--dsw-alias-state-warn-primary)',
      ]

      function accentForSpeaker(key) {
        let hash = 0
        for (let index = 0; index < key.length; index++) {
          hash = (hash * 31 + key.charCodeAt(index)) >>> 0
        }
        return AVATAR_ACCENTS[hash % AVATAR_ACCENTS.length]
      }

      function btn(className, onClick, label, options) {
        return h('button', Object.assign({
          type: 'button',
          className: `dcg-btn ${className || ''}`.trim(),
          onClick,
        }, options || {}), label)
      }

      function GroupChatView(props) {
        const sessionId = props.sessionId
        const t = props.t
        const [snapshot, setSnapshot] = React.useState(null)
        const [loadError, setLoadError] = React.useState('')
        const [actionError, setActionError] = React.useState('')
        const [refreshKey, setRefreshKey] = React.useState(0)
        const [draft, setDraft] = React.useState('')
        const [settingsOpen, setSettingsOpen] = React.useState(false)
        const [selected, setSelected] = React.useState([])
        const [maxTurns, setMaxTurns] = React.useState(8)
        const [hostKey, setHostKey] = React.useState('')
        const [filter, setFilter] = React.useState('')
        const [working, setWorking] = React.useState(false)
        const [notice, setNotice] = React.useState('')
        const [following, setFollowing] = React.useState(true)
        const [hasUnseen, setHasUnseen] = React.useState(false)
        const rootRef = React.useRef(null)
        const scrollerRef = React.useRef(null)
        const followRef = React.useRef(true)
        const textareaRef = React.useRef(null)

        React.useEffect(() => {
          setSnapshot(null)
          setLoadError('')
          setActionError('')
          setNotice('')
          setDraft('')
          setSettingsOpen(false)
          setFollowing(true)
          setHasUnseen(false)
          followRef.current = true
          scrollerRef.current = null
        }, [sessionId])

        React.useEffect(() => {
          let stopped = false
          let timer = null
          let inFlight = false
          async function load() {
            if (stopped || inFlight) return
            inFlight = true
            let nextDelay = 2500
            try {
              const response = await getState(sessionId)
              if (stopped) return
              setSnapshot(response)
              setLoadError('')
              nextDelay = response.room && response.room.busy ? 500 : 2500
            } catch (error) {
              if (stopped) return
              setLoadError(errorText(error))
              nextDelay = 3000
            } finally {
              inFlight = false
            }
            if (!stopped) timer = setTimeout(load, nextDelay)
          }
          setLoadError('')
          void load()
          return () => {
            stopped = true
            if (timer !== null) clearTimeout(timer)
          }
        }, [sessionId, refreshKey])

        const liveSnapshot = snapshot !== null && snapshot.room !== null && snapshot.room.sessionId === sessionId
          ? snapshot
          : null
        const room = liveSnapshot !== null ? liveSnapshot.room : null
        const catalog = liveSnapshot !== null && Array.isArray(liveSnapshot.catalog) ? liveSnapshot.catalog : []
        const messages = room !== null && Array.isArray(room.messages) ? room.messages : []
        const participants = room !== null && Array.isArray(room.participants) ? room.participants : []
        const busy = room !== null && room.busy === true

        const lastMessage = messages.length === 0 ? undefined : messages[messages.length - 1]
        const threadTail = lastMessage === undefined
          ? ''
          : `${lastMessage.id}:${lastMessage.status}:${typeof lastMessage.text === 'string' ? lastMessage.text.length : 0}`
        const hasRoom = room !== null

        React.useEffect(() => {
          const scroller = rootRef.current ? rootRef.current.closest('[data-conversation-scroll]') : null
          scrollerRef.current = scroller
          if (!scroller) return undefined
          const onScroll = () => {
            const atBottom = scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight <= 96
            followRef.current = atBottom
            setFollowing(atBottom)
            if (atBottom) setHasUnseen(false)
          }
          scroller.addEventListener('scroll', onScroll, { passive: true })
          return () => scroller.removeEventListener('scroll', onScroll)
        }, [sessionId, hasRoom])

        React.useEffect(() => {
          if (messages.length === 0) return
          if (followRef.current) {
            const scroller = scrollerRef.current
            if (scroller) scroller.scrollTop = scroller.scrollHeight
            setHasUnseen(false)
          } else {
            setHasUnseen(true)
          }
        }, [threadTail, messages.length])

        const jumpToLatest = () => {
          const scroller = scrollerRef.current
          if (scroller) scroller.scrollTop = scroller.scrollHeight
          followRef.current = true
          setFollowing(true)
          setHasUnseen(false)
        }

        const reload = () => { setRefreshKey(value => value + 1) }

        const perform = async (action, payload) => {
          if (working) return null
          setWorking(true)
          setActionError('')
          try {
            const response = await postAction(sessionId, Object.assign({ action }, payload || {}))
            if (response.room) {
              setSnapshot(previous => previous === null ? previous : Object.assign({}, previous, { room: response.room }))
            }
            setRefreshKey(value => value + 1)
            return response
          } catch (error) {
            const message = errorText(error)
            setActionError(message === 'busy' ? t('busyEdit') : message)
            return null
          } finally {
            setWorking(false)
          }
        }

        if (sessionId === undefined) return null

        const openSettings = () => {
          if (busy || working) return
          setSelected(participants.map(entry => entry.key || `${entry.provider}/${entry.model}`))
          setHostKey(room.host ? (room.host.key || `${room.host.provider}/${room.host.model}`) : '')
          setMaxTurns(typeof room.maxTurns === 'number' ? room.maxTurns : 8)
          setFilter('')
          setActionError('')
          setNotice('')
          setSettingsOpen(true)
        }

        const toggleSelected = key => {
          if (key === hostKey) return
          setSelected(previous => previous.includes(key) ? previous.filter(value => value !== key) : [...previous, key])
        }

        const applySettings = async () => {
          if (selected.length === 0) {
            setActionError(t('noSelection'))
            return
          }
          const byKey = new Map(catalog.map(entry => [entry.key, entry]))
          const picked = []
          for (const key of selected) {
            const entry = byKey.get(key)
            if (entry !== undefined) picked.push({ provider: entry.provider, model: entry.model })
          }
          if (picked.length === 0) {
            setActionError(t('noModels'))
            return
          }
          if (byKey.get(hostKey) === undefined) {
            setActionError(t('noHost'))
            return
          }
          const response = await perform('config', { participants: picked, maxTurns, hostKey })
          if (response !== null) {
            setSettingsOpen(false)
            setNotice(t('updatedNote'))
          }
        }

        const send = async () => {
          const text = draft.trim()
          if (text === '' || busy || working || settingsOpen) return
          setNotice('')
          const response = await perform('send', { text })
          if (response !== null) {
            setDraft('')
            if (textareaRef.current) textareaRef.current.focus()
          }
        }

        const cancel = () => { void perform('cancel') }

        const clearRoom = async () => {
          if (busy || working) return
          if (!window.confirm(t('clearConfirm'))) return
          const response = await perform('clear')
          if (response !== null) setNotice('')
        }

        const onTextareaKeyDown = event => {
          if (event.key !== 'Enter' || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
          if (event.nativeEvent && event.nativeEvent.isComposing) return
          event.preventDefault()
          if (!busy) void send()
        }

        const groups = settingsOpen ? groupByProvider(catalog, filter) : []
        const activeMessage = busy && room.activeMessageId !== null
          ? messages.find(message => message.id === room.activeMessageId)
          : undefined
        const activeName = activeMessage !== undefined ? (activeMessage.name || activeMessage.model) : ''
        let lastUserIndex = -1
        for (let index = messages.length - 1; index >= 0; index--) {
          if (messages[index].kind === 'user') { lastUserIndex = index; break }
        }
        const turnMessages = lastUserIndex >= 0 ? messages.slice(lastUserIndex + 1) : []
        const failedKeys = new Set(
          turnMessages
            .filter(message => message.kind === 'assistant' && message.status === 'error')
            .map(message => message.speakerId || `${message.provider}/${message.model}`),
        )
        const failedCount = failedKeys.size

        const renderSettings = () => h('section', { className: 'dcg-panel', 'aria-label': t('setupTitle') },
          h('h3', { className: 'dcg-panel__title' }, t('setupTitle')),
          h('p', { className: 'dcg-panel__hint' }, t('setupHint')),
          h('div', { className: 'dcg-host-field' },
            h('label', { className: 'dcg-host-label', htmlFor: 'dcg-host-select' }, t('hostLabel')),
            h('select', {
              id: 'dcg-host-select',
              className: 'dcg-select dcg-host-select',
              value: hostKey,
              'aria-label': t('hostLabel'),
              onChange: event => {
                const value = event.target.value
                setHostKey(value)
                setSelected(previous => previous.filter(key => key !== value))
              },
            },
              h('option', { value: '', disabled: true }, t('noHost')),
              catalog.map(entry => h('option', { key: entry.key, value: entry.key },
                `${entry.name} · ${entry.providerName || entry.provider}`)),
            ),
            h('p', { className: 'dcg-panel-note' }, t('hostHint')),
          ),
          h('input', {
            type: 'search',
            className: 'dcg-search',
            value: filter,
            placeholder: t('searchPlaceholder'),
            'aria-label': t('searchPlaceholder'),
            onChange: event => setFilter(event.target.value),
          }),
          h('div', { className: 'dcg-panel__count' }, `${t('selectedCountLabel')} ${selected.length} / ${MAX_PARTICIPANTS}`),
          catalog.length === 0
            ? h('p', { className: 'dcg-panel-note' }, t('noModels'))
            : groups.length === 0
              ? h('div', { className: 'dcg-panel-note' }, t('noMatch'), ' ', btn('', () => setFilter(''), t('clearFilter')))
              : h('div', { className: 'dcg-options' }, groups.map(group => h('div', { className: 'dcg-group', key: group.id },
              h('div', { className: 'dcg-group__title' }, group.title),
              h('div', { className: 'dcg-options-grid' }, group.entries.map(entry => h('label', { className: 'dcg-option', key: entry.key },
                h('input', {
                  type: 'checkbox',
                  checked: selected.includes(entry.key),
                  disabled: entry.key === hostKey || (!selected.includes(entry.key) && selected.length >= MAX_PARTICIPANTS),
                  onChange: () => toggleSelected(entry.key),
                }),
                h('span', { className: 'dcg-option__text' },
                  h('span', { className: 'dcg-option__name' }, entry.name),
                  h('span', { className: 'dcg-option__provider' }, `${entry.providerName || entry.provider} · ${entry.model}`),
                ),
              ))),
            ))),
          h('div', { className: 'dcg-panel-foot' },
            h('label', { className: 'dcg-rounds' },
              h('span', null, t('roundsLabel')),
              h('select', {
                className: 'dcg-select',
                value: maxTurns,
                'aria-label': t('roundsLabel'),
                onChange: event => setMaxTurns(Number(event.target.value)),
              }, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(value => h('option', { key: value, value }, `${value}`))),
              h('span', { className: 'dcg-panel-note' }, t('roundsHint')),
            ),
            h('div', { className: 'dcg-panel-actions' },
              btn('', () => { setSettingsOpen(false); setActionError('') }, t('cancel'), { disabled: working }),
              btn('dcg-btn--primary', () => { void applySettings() }, t('apply'), { disabled: working || selected.length === 0 }),
            ),
          ),
        )

        const renderMessage = message => {
          if (message.kind === 'user') {
            return h('div', { className: 'dcg-msg dcg-msg--user', key: message.id },
              h('div', { className: 'dcg-bubble' }, h('div', { className: 'dcg-msg__body' }, message.text)),
              h('div', { className: 'dcg-msg__meta' }, t('you')),
            )
          }
          const speakerKey = message.speakerId || `${message.provider}/${message.model}`
          const accent = accentForSpeaker(speakerKey)
          const label = message.name || message.model || ''
          const initial = Array.from(label)[0] || '?'
          const isHost = message.host === true
          return h('article', {
            className: `dcg-msg dcg-msg--assistant${isHost ? ' dcg-msg--host' : ''}`,
            key: message.id,
            'data-status': message.status,
          },
            h('div', { className: 'dcg-msg__speaker' },
              h('span', { className: 'dcg-avatar', 'aria-hidden': 'true', style: { background: accent } }, initial),
              h('span', { className: 'dcg-msg__name' }, label),
              isHost ? h('span', { className: 'dcg-host-tag' }, t('hostBadge')) : null,
              message.toName ? h('span', { className: 'dcg-msg__to' }, `→ ${message.toName}`) : null,
              h('span', { className: 'dcg-msg__provider' }, message.providerName || message.provider || ''),
            ),
            h('div', { className: 'dcg-bubble' },
              message.text !== ''
                ? h('div', { className: 'dcg-msg__body' }, message.text)
                : (message.status === 'streaming' ? h('span', { className: 'dcg-thinking' }, t('thinking')) : null),
              message.status === 'streaming' ? h('span', { className: 'dcg-caret', 'aria-hidden': 'true' }, '▍') : null,
              message.status === 'error'
                ? h('div', { className: 'dcg-msg__error', role: 'alert' }, `${t('failed')} ${message.error || ''}`.trim())
                : null,
              message.status === 'cancelled' ? h('div', { className: 'dcg-msg__cancelled' }, t('stopped')) : null,
            ),
          )
        }

        const style = h('style', null, CSS)

        if (room === null) {
          return h('div', { ref: rootRef, className: 'dcg', 'data-dsh-group-chat': '1' }, style,
            h('div', { className: 'dcg-loading' },
              h('div', null, loadError === '' ? t('loading') : t('loadFailed')),
              loadError === '' ? null : h('div', { className: 'dcg-alert', role: 'alert' }, loadError),
              loadError === '' ? null : btn('', reload, t('retry')),
            ),
          )
        }

        return h('div', { ref: rootRef, className: 'dcg', 'data-dsh-group-chat': '1' }, style,
          h('header', { className: 'dcg-head' },
            h('div', { className: 'dcg-head-text' },
              h('h2', { className: 'dcg-title' }, t('title')),
              h('p', { className: 'dcg-subtitle' }, t('subtitle')),
            ),
            h('div', { className: 'dcg-head-actions' },
              btn('', openSettings, t('adjust'), {
                'aria-expanded': settingsOpen,
                disabled: busy || working,
                title: busy ? t('busyLocked') : undefined,
              }),
              btn('', () => { void clearRoom() }, t('clear'), { disabled: busy || working }),
            ),
          ),
          (participants.length > 0 || room.host)
            ? h('div', { className: 'dcg-members' },
              room.host ? h('span', { className: 'dcg-member dcg-member--host', key: 'host' },
                h('span', { className: 'dcg-host-tag' }, t('hostBadge')),
                h('span', { className: 'dcg-member__name' }, room.host.name || room.host.model),
                h('span', { className: 'dcg-member__provider' }, room.host.providerName || room.host.provider),
              ) : null,
              participants.map(entry => {
                const key = entry.key || `${entry.provider}/${entry.model}`
                const failed = failedKeys.has(key)
                return h('span', {
                  className: `dcg-member${failed ? ' dcg-member--failed' : ''}`,
                  key,
                  title: failed ? t('failedParticipant') : undefined,
                },
                  h('span', { className: 'dcg-member__dot' }),
                  h('span', { className: 'dcg-member__name' }, entry.name || entry.model),
                  h('span', { className: 'dcg-member__provider' }, entry.providerName || entry.provider),
                )
              }),
              h('span', { className: 'dcg-members-meta', key: 'rounds' },
                `${t('roundsLabel')} ${typeof room.maxTurns === 'number' ? room.maxTurns : 8}`),
            )
            : null,
          notice === '' ? null : h('div', { className: 'dcg-notice', role: 'status' }, notice),
          room.error ? h('div', { className: 'dcg-alert', role: 'alert' }, `${t('failed')} ${room.error}`) : null,
          actionError === '' ? null : h('div', { className: 'dcg-alert', role: 'alert' }, actionError),
          settingsOpen ? renderSettings() : null,
          h('div', { className: 'dcg-thread' },
            messages.length === 0 && !settingsOpen
              ? h('div', { className: 'dcg-empty' },
                h('h3', { className: 'dcg-empty__title' }, t('emptyTitle')),
                h('p', { className: 'dcg-empty__body' }, t('emptyBody')),
              )
              : null,
            messages.map(renderMessage),
          ),
          h('footer', { className: 'dcg-foot' },
            !following && hasUnseen
              ? h('button', { type: 'button', className: 'dcg-jump', onClick: jumpToLatest }, t('newReplies'))
              : null,
            h('div', { className: 'dcg-status', role: 'status' },
              busy ? h('span', { className: 'dcg-pulse', 'aria-hidden': 'true' }) : null,
              busy
                ? `${activeName === '' ? t('working') : activeName} ${t('speaking')}`
                : failedCount > 0 ? t('partialFailure') : t('idleStatus'),
            ),
            h('div', { className: 'dcg-composer' },
              h('textarea', {
                ref: textareaRef,
                className: 'dcg-textarea',
                value: draft,
                rows: 1,
                disabled: settingsOpen || participants.length === 0,
                placeholder: busy ? t('busyPlaceholder') : t('placeholder'),
                'aria-label': t('placeholder'),
                onChange: event => {
                  setDraft(event.target.value)
                  const target = event.target
                  target.style.height = 'auto'
                  target.style.height = `${Math.min(target.scrollHeight, 150)}px`
                },
                onKeyDown: onTextareaKeyDown,
              }),
              busy
                ? btn('', cancel, t('stop'), { disabled: working })
                : btn('dcg-btn--primary', () => { void send() }, t('send'), { disabled: working || settingsOpen || draft.trim() === '' || participants.length === 0 }),
            ),
          ),
        )
      }

      function apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'dsh group chat: dictionaries')
        const t = ctx.locale.bind(NS)
        ctx.slots.inject('conversation.view', () => ctx.slots.register({
          name: 'conversation.view',
          id: 'group-chat',
          order: 200,
          label: () => t('viewLabel'),
          locale: NS,
        }, GroupChatView))
      }

      return {
        inject: ['slots', 'locale'],
        apply,
      }
    },
  })
})()
