/**
 * Side Question for DeepSeek Harness.
 *
 * `/btw <question>` forks the conversation at its latest stored event (an
 * in-progress turn included) through the official Side conversation plugin,
 * sends the question only to the forked child, and leaves the source
 * conversation's model history untouched. The companion browser half opens
 * the child in the right Sidebar as a Side Question tab.
 */
import { randomUUID } from 'node:crypto'

/** Longest question fragment carried by the initial tab title. */
const MAX_TITLE_FRAGMENT = 48

/** The shared prefix the browser half uses to recognize a /btw child. */
export const SIDE_QUESTION_PREFIX = 'Side Question'

export const inject = ['commands', 'sidechat', 'agents']

/**
 * Compact one question into a single-line tab-title fragment.
 * @param {string} text - raw question supplied after /btw.
 * @returns {string} compact fragment, bounded in length.
 */
function titleFragment(text) {
  const compact = text.replace(/\s+/g, ' ').trim()
  if (compact.length <= MAX_TITLE_FRAGMENT) return compact
  return `${compact.slice(0, MAX_TITLE_FRAGMENT - 1).trimEnd()}…`
}

/**
 * Explain a failed side-question start without exposing a stack trace in the
 * transcript command card.
 * @param {unknown} error - failure from the sidechat fork or child follow-up.
 * @returns {string} actionable, user-facing error copy.
 */
function failureText(error) {
  const code = error !== null && typeof error === 'object' && 'code' in error
    ? String(error.code)
    : ''
  if (code === 'session/fork-unavailable') {
    return 'Start the main conversation first, then ask a side question with /btw <question>.'
  }
  if (code === 'gateway/bad-request') {
    return 'A side question can only branch from a main conversation, not from another side question or a subagent.'
  }
  if (code === 'session/not-found') {
    return 'The main conversation is no longer available. Send a message in it, then try /btw again.'
  }
  const detail = error instanceof Error ? error.message : String(error)
  return `Could not start the side question: ${detail}`
}

/**
 * Register the Host command. The sidechat Host half owns the fork semantics,
 * inherited-history boundary, read-only-default policy, and source recording.
 * This plugin only chooses the topic title, starts the child's first turn, and
 * lets the browser half reveal the child's tab.
 * @param {import('@deepseek-ai/cordis').Context} ctx - Host context.
 */
export function apply(ctx) {
  ctx.effect(() => ctx.commands.register({
    name: 'btw',
    description: 'Ask a side question in an isolated, read-only-by-default side conversation without interrupting the main task.',
    input: { hint: '<question>' },
    // The question is durably owned by the child Session's user/message, so
    // the main Session's command/run record intentionally omits its text.
    recordInput: false,
    handler: async ({ agent, rawInput }) => {
      const question = rawInput.trim()
      if (question === '') {
        return { kind: 'error', text: 'Usage: /btw <question>' }
      }
      const source = agent.session.header
      if (source.origin === 'side') {
        return { kind: 'error', text: 'Side questions cannot branch from another side question. Use /btw in the main conversation.' }
      }
      if (source.origin === 'subagent') {
        return { kind: 'error', text: 'Side questions cannot branch from a subagent conversation. Use /btw in the main conversation.' }
      }

      let fork
      try {
        fork = await ctx.sidechat.fork({
          sessionId: source.id,
          titlePrefix: `${titleFragment(question)} — ${SIDE_QUESTION_PREFIX}`,
        })
      } catch (error) {
        return { kind: 'error', text: failureText(error) }
      }

      let child
      try {
        child = ctx.agents.get(fork.sessionId)
        if (child === undefined) throw new Error('the new side conversation is not live yet')
        child.followup({
          id: randomUUID(),
          role: 'user',
          content: [{ type: 'text', text: question }],
          source: { kind: 'user' },
        })
      } catch (error) {
        // A child with no question would be an unused side conversation; ask
        // the sidechat Host half to archive it when it can.
        try {
          await ctx.sidechat.archiveUnused({ sessionId: fork.sessionId })
        } catch {
          // Keep the original failure as the command result.
        }
        return { kind: 'error', text: failureText(error) }
      }

      return {
        kind: 'success',
        text: 'Side Question opened in the right Sidebar. Main conversation continues unchanged.',
      }
    },
  }), 'side question: /btw command')
}
