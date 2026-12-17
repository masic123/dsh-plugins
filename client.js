/**
 * Sidebar balance (client half).
 *
 * The account launcher is a single-occupant slot with no trailing slot inside its
 * button. This plugin keeps a tiny occupant in sidebar.footer.action alive and
 * portals one read-only badge into the account launcher button. The badge has
 * pointer-events: none, so the host button's hover, click and keyboard behavior
 * stays exactly as shipped.
 */
(() => {
  'use strict'

  const NS = 'sidebar.balance'

  const EN = {
    balance: 'Balance',
    bonus: 'Granted balance',
    loading: 'Loading balance',
    unavailable: 'Balance unavailable',
  }
  const ZH = {
    balance: '余额',
    bonus: '赠金余额',
    loading: '正在读取余额',
    unavailable: '余额暂不可用',
  }

  function copyWallets(wallets) {
    return Array.isArray(wallets)
      ? wallets.map(wallet => ({ currency: wallet.currency, balance: wallet.balance }))
      : []
  }

  function centsOf(integerPart, fractionPart) {
    return BigInt(integerPart) * 100n + BigInt((fractionPart + '00').slice(0, 2))
  }

  function groupCents(cents) {
    const whole = (cents / 100n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',')
    const fraction = (cents % 100n).toString().padStart(2, '0')
    return whole + '.' + fraction
  }

  /**
   * Format a server decimal amount the way Settings -> Account displays it:
   * two decimals, grouped thousands, positive amounts truncated toward zero,
   * positive sub-cent amounts shown as <0.01, and negative amounts rounded
   * away from zero with a minimum displayed magnitude of 0.01.
   */
  function formatBalance(amount, symbol) {
    let text = String(amount).trim()
    if (text.charAt(0) === '+') text = text.slice(1)
    const negative = text.charAt(0) === '-'
    if (negative) text = text.slice(1)
    const parts = text.split('.')
    const integerPart = (parts[0] || '0').replace(/^0+(?=\d)/, '') || '0'
    const fractionPart = (parts[1] || '').replace(/0+$/, '')
    if (integerPart === '0' && fractionPart === '') return symbol + '0.00'
    const subCent = integerPart === '0' && (fractionPart + '00').slice(0, 2) === '00'
    if (subCent) return negative ? '-' + symbol + '0.01' : '<' + symbol + '0.01'
    let cents = centsOf(integerPart, fractionPart)
    if (negative && (fractionPart.charAt(2) || '') >= '5') cents += 1n
    return (negative ? '-' : '') + symbol + groupCents(cents)
  }

  function isPositive(amount) {
    const text = String(amount).trim()
    return text.charAt(0) !== '-' && /[1-9]/.test(text)
  }

  window.__ModuleLoader__.load({
    id: '@local/dsh-sidebar-balance',
    factory(require) {
      const React = require('react')
      const { createPortal } = require('react-dom')
      const h = React.createElement

      const CSS = [
        '.dsh-sb-balance {',
        '  margin-left: auto;',
        '  display: inline-flex;',
        '  align-items: center;',
        '  gap: 5px;',
        '  flex: 0 0 auto;',
        '  height: 22px;',
        '  padding: 0 8px 0 7px;',
        '  box-sizing: border-box;',
        '  border: 1px solid var(--dsw-alias-border-l1);',
        '  border-radius: 999px;',
        '  background: var(--dsw-alias-bg-skeleton);',
        '  color: var(--dsw-alias-label-primary);',
        '  font-family: inherit;',
        '  font-size: 12px;',
        '  font-weight: 500;',
        '  line-height: 16px;',
        '  letter-spacing: 0.01em;',
        '  font-variant-numeric: tabular-nums;',
        '  white-space: nowrap;',
        '  pointer-events: none;',
        '  user-select: none;',
        '  transition: border-color 140ms var(--ds-ease-in-out, ease);',
        '}',
        '[data-slot="settings.launcher"] button:hover .dsh-sb-balance {',
        '  border-color: var(--dsw-alias-border-l2);',
        '}',
        '.dsh-sb-balance__caption {',
        '  color: var(--dsw-alias-label-secondary);',
        '  font-size: 11px;',
        '  font-weight: 400;',
        '  letter-spacing: 0.02em;',
        '}',
        '.dsh-sb-balance__amount {',
        '  color: var(--dsw-alias-label-primary);',
        '}',
        '.dsh-sb-balance[data-phase="loading"] {',
        '  width: 74px;',
        '  padding: 0;',
        '  border-color: transparent;',
        '  background: transparent;',
        '}',
        '.dsh-sb-balance[data-phase="error"] {',
        '  gap: 0;',
        '  padding: 0 8px;',
        '  justify-content: center;',
        '  color: var(--dsw-alias-label-tertiary);',
        '}',
        '.dsh-sb-balance__placeholder {',
        '  display: block;',
        '  width: 100%;',
        '  height: 100%;',
        '  border-radius: 999px;',
        '  background: var(--dsw-alias-bg-skeleton);',
        '  animation: dsh-sb-balance-breathe 1.6s ease-in-out infinite;',
        '}',
        '@keyframes dsh-sb-balance-breathe {',
        '  0%, 100% { opacity: 0.55; }',
        '  50% { opacity: 1; }',
        '}',
        '@media (prefers-reduced-motion: reduce) {',
        '  .dsh-sb-balance__placeholder { animation: none; }',
        '}',
      ].join('\n')

      function createController(ctx) {
        let snapshot = { phase: 'hidden', wallets: [], bonusWallets: [] }
        const listeners = new Set()
        let disposed = false
        let epoch = 0
        let fetching = null
        let lastStarted = 0

        const signedIn = () => {
          const state = ctx.accountUi.getSnapshot()
          return state.view?.status === 'credential-stored' && !state.failed
        }

        const sameWallets = (left, right) =>
          left.length === right.length && left.every((wallet, index) =>
            wallet.currency === right[index].currency && wallet.balance === right[index].balance)

        const publish = (next) => {
          if (disposed) return
          if (next.phase === snapshot.phase && sameWallets(next.wallets, snapshot.wallets)
            && sameWallets(next.bonusWallets, snapshot.bonusWallets)) return
          snapshot = next
          for (const listener of [...listeners]) listener()
        }

        const hide = () => publish({ phase: 'hidden', wallets: [], bonusWallets: [] })

        const start = () => {
          if (disposed) return Promise.resolve()
          if (!signedIn()) { hide(); return Promise.resolve() }
          if (fetching) return fetching
          const myEpoch = epoch
          lastStarted = Date.now()
          if (snapshot.phase === 'hidden' || snapshot.phase === 'error') {
            publish({ phase: 'loading', wallets: [], bonusWallets: [] })
          }
          const request = (async () => {
            try {
              const result = await ctx.remote.account.getBalance(
                ctx.accountUi.clientMetadata(ctx.locale.getSnapshot().active))
              if (disposed || myEpoch !== epoch) return
              if (!signedIn()) { hide(); return }
              if (!result || result.ok !== true) {
                publish({ phase: 'error', wallets: [], bonusWallets: [] })
                return
              }
              const value = result.value
              if (value === null || value === undefined) { hide(); return }
              if (value.status === 'ready') {
                const wallets = copyWallets(value.value)
                if (wallets.length === 0) {
                  publish({ phase: 'error', wallets: [], bonusWallets: [] })
                } else {
                  publish({ phase: 'ready', wallets, bonusWallets: copyWallets(value.bonusWallets) })
                }
              } else {
                publish({ phase: 'error', wallets: [], bonusWallets: [] })
              }
            } catch (_error) {
              if (disposed || myEpoch !== epoch) return
              publish({ phase: 'error', wallets: [], bonusWallets: [] })
            }
          })()
          fetching = request
          const release = () => { if (fetching === request) fetching = null }
          void request.then(release, release)
          return request
        }

        const invalidate = () => {
          epoch += 1
          fetching = null
        }

        const onAccountChange = () => {
          invalidate()
          if (!signedIn()) { hide(); return }
          if (snapshot.phase === 'ready') publish({ phase: 'loading', wallets: [], bonusWallets: [] })
          void start()
        }

        const onRefresh = () => start()

        const onVisibilityChange = () => {
          if (document.visibilityState === 'visible') void start()
        }

        const onFocus = () => {
          if (Date.now() - lastStarted < 15000) return
          void start()
        }

        const attach = () => {
          if (signedIn()) void start()
          else hide()
          const timer = window.setInterval(() => {
            if (document.visibilityState === 'visible') void start()
          }, 60000)
          document.addEventListener('visibilitychange', onVisibilityChange)
          window.addEventListener('focus', onFocus)
          const stopChange = ctx.on('account-ui/change', onAccountChange)
          const stopRefresh = ctx.on('account-ui/refresh', onRefresh)
          return () => {
            window.clearInterval(timer)
            document.removeEventListener('visibilitychange', onVisibilityChange)
            window.removeEventListener('focus', onFocus)
            stopChange()
            stopRefresh()
          }
        }

        const dispose = () => { disposed = true; listeners.clear() }

        const subscribe = (listener) => {
          if (disposed) return () => {}
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        }

        return {
          attach,
          dispose,
          start,
          subscribe,
          getSnapshot: () => snapshot,
        }
      }

      function BalanceBadge({ snapshot, t }) {
        if (snapshot.phase === 'loading') {
          return h('span', {
            className: 'dsh-sb-balance',
            'data-phase': 'loading',
            role: 'status',
            'aria-label': t('loading'),
          }, h('span', { className: 'dsh-sb-balance__placeholder', 'aria-hidden': 'true' }))
        }

        if (snapshot.phase !== 'ready' || snapshot.wallets.length === 0) {
          return h('span', {
            className: 'dsh-sb-balance',
            'data-phase': 'error',
            role: 'status',
            'aria-label': t('unavailable'),
          }, h('span', { className: 'dsh-sb-balance__caption', 'aria-hidden': 'true' }, '—'))
        }

        const amount = snapshot.wallets
          .map(wallet => formatBalance(wallet.balance, wallet.currency === 'CNY' ? '¥' : '$'))
          .join(' · ')
        const bonus = snapshot.bonusWallets
          .filter(wallet => isPositive(wallet.balance))
          .map(wallet => formatBalance(wallet.balance, wallet.currency === 'CNY' ? '¥' : '$'))
        const label = bonus.length === 0
          ? t('balance') + ': ' + amount
          : t('balance') + ': ' + amount + ', ' + t('bonus') + ': ' + bonus.join(' · ')

        return h('span', {
          className: 'dsh-sb-balance',
          'data-phase': 'ready',
          role: 'status',
          'aria-label': label,
        },
        h('span', { className: 'dsh-sb-balance__caption', 'aria-hidden': 'true' }, t('balance')),
        h('span', { className: 'dsh-sb-balance__amount', 'aria-hidden': 'true' }, amount))
      }

      function SidebarBalanceSlot({ wide, controller, t }) {
        const snapshot = React.useSyncExternalStore(
          controller.subscribe, controller.getSnapshot, controller.getSnapshot)
        const [target, setTarget] = React.useState(null)
        const active = wide && snapshot.phase !== 'hidden'

        React.useEffect(() => {
          if (!active) { setTarget(null); return }
          let current = null
          let frame = 0
          const locate = () => {
            frame = 0
            const next = document.querySelector(
              '[data-slot="sidebar.settings"] [data-slot="settings.launcher"] button[data-collapsed]')
            if (next !== current) { current = next; setTarget(next || null) }
          }
          locate()
          const observer = new MutationObserver(() => {
            if (frame) return
            frame = window.requestAnimationFrame(locate)
          })
          observer.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-collapsed', 'data-signed-out'],
          })
          return () => {
            observer.disconnect()
            if (frame) window.cancelAnimationFrame(frame)
          }
        }, [active])

        return h(React.Fragment, null,
          h('style', { key: 'style' }, CSS),
          active && target ? createPortal(h(BalanceBadge, { snapshot, t }), target, 'dsh-sidebar-balance') : null)
      }

      function apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { en: EN, zh: ZH }), 'sidebar balance: dictionaries')
        const t = ctx.locale.bind(NS)
        const controller = createController(ctx)
        ctx.effect(() => () => controller.dispose(), 'sidebar balance: state lifetime')
        ctx.effect(() => controller.attach(), 'sidebar balance: account stream and polling')
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'sidebar-balance',
          order: 50,
        }, owner => h(SidebarBalanceSlot, { wide: owner.wide, controller, t })))
      }

      return { inject: ['slots', 'locale', 'remote', 'remote.account', 'accountUi'], apply }
    },
  })
})()
