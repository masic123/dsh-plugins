/**
 * Multi-model roundtable — Host half.
 *
 * A room belongs to one DSH Session. Its transcript lives in a small JSON file
 * under $DSH_HOME/group-chat; model replies are streamed with ctx.llm.stream
 * and are never added to the main Session log. The browser half reads and
 * controls a room through authenticated same-origin routes on ctx.webServer.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash, randomUUID } from 'node:crypto'

export const name = 'dsh-group-chat'
export const inject = ['llm', 'webServer']

const API = '/api/dsh-group-chat'
const MAX_TURNS = 12
const DEFAULT_MAX_TURNS = 8
const MAX_PARTICIPANTS = 8
const MAX_BODY_BYTES = 256 * 1024
const MAX_MESSAGE_CHARS = 20000
const MAX_TRANSCRIPT_CHARS = 60000

/** The opening cast when a room is first opened. Missing routes are skipped. */
const DEFAULT_ROUTES = [
  ['deepseek-official', 'deepseek-v4-pro'],
  ['kimi', 'kimi-k3.1-pro'],
  ['qwen', 'qwen3.8-max'],
  ['bailian', 'glm-5.4'],
  ['tju', 'tju-llm'],
]

/** The opening moderator when a room has no host yet. Missing routes fall back. */
const DEFAULT_HOST_ROUTE = ['deepseek-2', 'deepseek-v4-pro']

function trimForMessage(raw) {
  const text = raw instanceof Error ? raw.message : String(raw)
  return text.length > 1000 ? `${text.slice(0, 1000)}…` : text
}

function readableFailure(failure) {
  const raw = typeof failure?.message === 'string' ? failure.message : ''
  const brace = raw.indexOf('{')
  if (brace >= 0) {
    try {
      const parsed = JSON.parse(raw.slice(brace))
      if (parsed !== null && typeof parsed === 'object' && typeof parsed.message === 'string') {
        return trimForMessage(parsed.message)
      }
    } catch { /* keep the provider's original description below */ }
  }
  return trimForMessage(raw || failure?.code || '模型调用失败')
}

function routeKey(route) {
  return `${route.provider}/${route.model}`
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  const warn = (...args) => {
    try { ctx.logger?.warn?.('dsh-group-chat:', ...args) } catch { /* logging must not break a reply */ }
  }
  const dataDir = path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'group-chat')
  const rooms = new Map()
  const runs = new Map()

  const roomFile = sessionId => path.join(
    dataDir,
    `${createHash('sha256').update(sessionId).digest('hex').slice(0, 32)}.json`,
  )

  const createRoom = sessionId => ({
    sessionId,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    participants: [],
    host: null,
    maxTurns: DEFAULT_MAX_TURNS,
    messages: [],
    busy: false,
    activeSpeakerId: null,
    activeMessageId: null,
    generation: 0,
  })

  const loadPersistedRoom = sessionId => {
    try {
      const raw = JSON.parse(fs.readFileSync(roomFile(sessionId), 'utf8'))
      if (raw === null || typeof raw !== 'object' || raw.sessionId !== sessionId
        || !Array.isArray(raw.messages) || !Array.isArray(raw.participants)) return null
      const room = {
        ...createRoom(sessionId),
        ...raw,
        sessionId,
        busy: false,
        activeSpeakerId: null,
        activeMessageId: null,
      }
      for (const message of room.messages) {
        if (message.status === 'streaming') {
          message.status = 'cancelled'
          message.error = message.error || '上次运行已中断'
          message.finishedAt = message.finishedAt || Date.now()
        }
      }
      return room
    } catch (error) {
      if (error.code !== 'ENOENT') warn('could not read persisted room:', trimForMessage(error))
      return null
    }
  }

  const roomFor = sessionId => {
    let room = rooms.get(sessionId)
    if (room === undefined) {
      room = loadPersistedRoom(sessionId) || createRoom(sessionId)
      rooms.set(sessionId, room)
    }
    return room
  }

  const saveRoom = room => {
    try {
      fs.mkdirSync(dataDir, { recursive: true })
      fs.writeFileSync(roomFile(room.sessionId), JSON.stringify(room))
    } catch (error) {
      warn('could not save room:', trimForMessage(error))
    }
  }

  const touch = room => { room.updatedAt = Date.now() }

  const providerNames = () => {
    try {
      return new Map(ctx.llm.listProviders().map(entry => [entry.id, entry.name]))
    } catch (error) {
      warn('could not list providers:', trimForMessage(error))
      return new Map()
    }
  }

  /**
   * Authorized subagent routes are the model directory for this feature: the
   * same list the user already controls in the subagent model-selection settings.
   * Each entry carries the provider's display name for a readable picker.
   */
  const buildCatalog = async () => {
    const names = providerNames()
    let routes
    try {
      const selection = ctx.get('subagentModelSelection')
      routes = selection?.allowedRoutes?.()
    } catch (error) {
      warn('could not read allowed subagent routes:', trimForMessage(error))
    }

    const providerList = []
    if (Array.isArray(routes)) {
      for (const route of routes) providerList.push(route)
    } else {
      // The optional selection setting is absent: expose every provider catalog.
      try {
        for (const provider of ctx.llm.listProviders()) {
          let models = []
          try { models = await ctx.llm.listModels(provider.id) } catch (error) {
            warn(`could not list models for ${provider.id}:`, trimForMessage(error))
          }
          for (const model of models) providerList.push({ provider: provider.id, model: model.id })
        }
      } catch (error) {
        warn('could not enumerate providers:', trimForMessage(error))
      }
    }

    const catalog = []
    const seen = new Set()
    const modelInfoCache = new Map()
    for (const route of providerList) {
      if (typeof route?.provider !== 'string' || typeof route?.model !== 'string') continue
      const key = routeKey(route)
      if (seen.has(key)) continue
      seen.add(key)
      let infos = modelInfoCache.get(route.provider)
      if (infos === undefined) {
        try { infos = await ctx.llm.listModels(route.provider) } catch (error) {
          warn(`could not list models for ${route.provider}:`, trimForMessage(error))
          infos = []
        }
        modelInfoCache.set(route.provider, infos)
      }
      const info = infos.find(model => model.id === route.model)
      catalog.push({
        key,
        provider: route.provider,
        model: route.model,
        name: info?.name || route.model,
        providerName: names.get(route.provider) || route.provider,
      })
    }
    return catalog
  }

  const chooseDefaults = catalog => {
    const picked = []
    for (const [provider, model] of DEFAULT_ROUTES) {
      const found = catalog.find(entry => entry.provider === provider && entry.model === model)
      if (found !== undefined) picked.push(found)
    }
    if (picked.length === 0) picked.push(...catalog.slice(0, 4))
    return picked
  }

  const seedUnknownRoom = (room, catalog) => {
    if (room.participants.length !== 0 || room.messages.length !== 0) return
    const picked = chooseDefaults(catalog)
    if (picked.length === 0) return
    room.participants = picked.map(entry => ({ ...entry }))
    touch(room)
    saveRoom(room)
  }

  const chooseDefaultHost = (catalog, participants) => {
    const [provider, model] = DEFAULT_HOST_ROUTE
    const preferred = catalog.find(entry => entry.provider === provider && entry.model === model)
    if (preferred !== undefined) return preferred
    return catalog.find(entry => !participants.some(participant => participant.key === entry.key)) || catalog[0]
  }

  const ensureHost = (room, catalog) => {
    if (room.host) return
    const host = chooseDefaultHost(catalog, room.participants)
    if (host === undefined || host === null) return
    room.host = { ...host }
    touch(room)
    saveRoom(room)
  }

  const buildPrompt = (room, speaker, currentMessageId, directive) => {
    const parts = []
    for (const message of room.messages) {
      if (message.id === currentMessageId) continue
      if (message.status === 'error' || message.status === 'cancelled') continue
      const text = typeof message.text === 'string' ? message.text.trim() : ''
      if (text === '') continue
      if (message.kind === 'user') parts.push(`【用户】\n${text}`)
      else if (message.kind === 'assistant') {
        const who = message.host === true
          ? `主持人 · ${message.name || message.model} · ${message.provider}`
          : `${message.name || message.model} · ${message.provider}`
        parts.push(`【${who}】\n${text}`)
      }
    }
    let transcript = parts.join('\n\n')
    if (transcript.length > MAX_TRANSCRIPT_CHARS) {
      transcript = `…（更早的发言已省略）\n\n${transcript.slice(-MAX_TRANSCRIPT_CHARS)}`
    }
    const lines = [
      '你正在参加一个「多模型圆桌群聊」。',
      `你是 ${speaker.name}（provider: ${speaker.provider}, model: ${speaker.model}）。`,
      '用户（提问者）、主持人和所有参与者都能看到你的发言；你也能看到此前的全部群聊记录。',
      '',
      '请遵守：',
      '1. 只以你自己的身份说这一轮的话。直接输出发言内容，不要加名字前缀，不要复述整段记录。',
      '2. 阅读其他人的观点：明确赞同、反驳、补充或提出关键问题，推进讨论，不要各说各话。',
      '3. 使用与用户相同的语言。除非用户明确要求详细展开，控制在 200–350 字以内。',
      '4. 你不使用任何工具，也不能替其他模型发言。',
      '',
      '【群聊记录】',
      transcript === '' ? '（暂无发言）' : transcript,
    ]
    if (directive) lines.push('', `【主持人对你的要求】${directive}`)
    lines.push('', `【现在轮到你发言】${speaker.name}，请直接给出你这一轮的发言。`)
    return lines.join('\n')
  }

  const buildModeratorPrompt = (room, host, currentMessageId, usedTurns, maxTurns, mustWrap, failedSpeakerKeys) => {
    const parts = []
    for (const message of room.messages) {
      if (message.id === currentMessageId) continue
      if (message.status === 'error' || message.status === 'cancelled') continue
      const text = typeof message.text === 'string' ? message.text.trim() : ''
      if (text === '') continue
      if (message.kind === 'user') parts.push(`【用户】\n${text}`)
      else if (message.kind === 'assistant') {
        const who = message.host === true
          ? `主持人 · ${message.name || message.model} · ${message.provider}`
          : `${message.name || message.model} · ${message.provider}`
        parts.push(`【${who}】\n${text}`)
      }
    }
    let transcript = parts.join('\n\n')
    if (transcript.length > MAX_TRANSCRIPT_CHARS) {
      transcript = `…（更早的发言已省略）\n\n${transcript.slice(-MAX_TRANSCRIPT_CHARS)}`
    }
    const lines = [
      '你是一场「多模型圆桌讨论」的主持人（facilitator）。你不直接回答用户的问题，而是决定下一位由谁发言、向他提出什么具体要求，并在合适的时候结束讨论、作总结。',
      `你是 ${host.name}（provider: ${host.provider}, model: ${host.model}）。`,
      '用户（提问者）和所有参与模型都能看到你的决定和参与者的发言。',
      '',
      '可选的参与模型（speaker 参数必须使用以下 key）：',
      ...room.participants.map(participant => `- ${participant.key} — ${participant.name}（${participant.providerName || participant.provider}）`),
      '',
      '规则：',
      '1. 你每次只输出一个 JSON 对象，不要输出 Markdown 或任何额外解释。',
      '2. 要继续讨论，输出这种形状：{"action":"ask","speaker":"上面的某个 key","prompt":"给该发言者的具体问题或要求（不超过80字）"}。',
      '3. 你认为讨论已经足够时，输出：{"action":"wrap","summary":"给用户的简洁总结，包括共识、主要分歧和值得继续追问或验证的点，不超过250字"}。',
      '4. 不要机械轮流；按需要选择最能让讨论推进的参与者，可以重复选择同一人，但要避免无意义重复。',
      '5. 根据记录中实际出现过的观点来提问和总结，不要编造任何模型没说过的话。',
      `6. 本轮参与者已经发言 ${usedTurns} 次，最多允许 ${maxTurns} 次。` + (mustWrap ? '已达到上限：现在必须输出 action=wrap 的总结。' : '你可以选择继续问，或现在 wrap。'),
    ]
    if (failedSpeakerKeys.length > 0) {
      lines.push(`7. 以下参与模型刚才发言失败，请不要再选择它们：${failedSpeakerKeys.join('、')}。`)
    }
    lines.push('', '【群聊记录】', transcript === '' ? '（暂无发言）' : transcript, '', '现在只输出你的 JSON 决定。')
    return lines.join('\n')
  }

  const parseModeratorDecision = (raw, participants) => {
    let text = typeof raw === 'string' ? raw.trim() : ''
    if (text === '') return null
    const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i)
    if (fence) text = fence[1].trim()
    const start = text.indexOf('{')
    const end = text.lastIndexOf('}')
    if (start < 0 || end <= start) return null
    let value
    try {
      value = JSON.parse(text.slice(start, end + 1))
    } catch {
      return null
    }
    if (value === null || typeof value !== 'object') return null
    const action = String(value.action || '').toLowerCase()
    if (action === 'wrap' || action === 'end' || action === 'summary') {
      const summary = typeof value.summary === 'string' ? value.summary.trim() : ''
      if (summary === '') return null
      return { action: 'wrap', summary }
    }
    if (action === 'ask' || action === 'next') {
      const rawSpeaker = value.speaker ?? value.next ?? value.target
      if (typeof rawSpeaker !== 'string') return null
      const speaker = participants.find(participant =>
        participant.key === rawSpeaker || participant.model === rawSpeaker || participant.name === rawSpeaker)
      const promptValue = value.prompt ?? value.question ?? value.message
      const prompt = typeof promptValue === 'string' ? promptValue.trim() : ''
      if (speaker === undefined || prompt === '') return null
      return { action: 'ask', speaker, prompt }
    }
    return null
  }

  const runRoom = async room => {
    const sessionId = room.sessionId
    const generation = ++room.generation
    const controller = new AbortController()
    runs.set(sessionId, { controller, generation })
    room.busy = true
    room.error = null
    room.activeMessageId = null
    room.activeSpeakerId = null
    touch(room)
    saveRoom(room)

    const failedSpeakers = new Set()
    const maxTurns = Number.isInteger(room.maxTurns)
      ? Math.min(Math.max(room.maxTurns, 1), MAX_TURNS)
      : DEFAULT_MAX_TURNS
    let usedTurns = 0

    const callParticipant = async (speaker, directive) => {
      room.activeSpeakerId = speaker.key
      const message = {
        id: randomUUID(),
        kind: 'assistant',
        speakerId: speaker.key,
        name: speaker.name,
        provider: speaker.provider,
        providerName: speaker.providerName || speaker.provider,
        model: speaker.model,
        text: '',
        reasoningChars: 0,
        status: 'streaming',
        createdAt: Date.now(),
      }
      room.messages.push(message)
      room.activeMessageId = message.id
      touch(room)
      saveRoom(room)

      let finishKind = null
      let failure = null
      try {
        const prompt = buildPrompt(room, speaker, message.id, directive)
        const stream = ctx.llm.stream({
          provider: speaker.provider,
          model: speaker.model,
          messages: [{
            role: 'user',
            content: [{ type: 'text', text: prompt }],
          }],
          signal: controller.signal,
        })
        for await (const chunk of stream) {
          if (chunk.type === 'text-delta') {
            message.text += chunk.text
          } else if (chunk.type === 'reasoning-delta') {
            message.reasoningChars = (message.reasoningChars || 0) + chunk.text.length
          } else if (chunk.type === 'usage') {
            message.usage = chunk.usage
          } else if (chunk.type === 'finish') {
            finishKind = chunk.reason?.kind || 'stop'
            failure = chunk.reason?.failure
          }
        }
        if (controller.signal.aborted || finishKind === 'aborted') {
          message.status = 'cancelled'
          message.error = trimForMessage(failure?.message || '已停止')
        } else if (finishKind === 'error') {
          message.status = 'error'
          message.error = readableFailure(failure)
          failedSpeakers.add(speaker.key)
        } else if (message.text.trim() === '') {
          message.status = 'error'
          message.error = '模型未返回文本内容'
          failedSpeakers.add(speaker.key)
        } else {
          message.status = 'done'
        }
      } catch (error) {
        message.status = controller.signal.aborted ? 'cancelled' : 'error'
        message.error = trimForMessage(error)
        if (!controller.signal.aborted) failedSpeakers.add(speaker.key)
      }
      message.finishedAt = Date.now()
      touch(room)
      saveRoom(room)
    }

    const callModerator = async (mustWrap, retry = false) => {
      if (!room.host) return { action: 'error' }
      const host = room.host
      const message = {
        id: randomUUID(),
        kind: 'assistant',
        speakerId: `host:${host.key}`,
        host: true,
        hostPhase: 'deciding',
        name: host.name,
        provider: host.provider,
        providerName: host.providerName || host.provider,
        model: host.model,
        text: '',
        reasoningChars: 0,
        status: 'streaming',
        createdAt: Date.now(),
      }
      room.messages.push(message)
      room.activeMessageId = message.id
      room.activeSpeakerId = `host:${host.key}`
      touch(room)
      saveRoom(room)

      let raw = ''
      let finishKind = null
      let failure = null
      try {
        let prompt = buildModeratorPrompt(
          room, host, message.id, usedTurns, maxTurns, mustWrap, [...failedSpeakers],
        )
        if (retry) {
          prompt += '\n\n注意：上一次输出不是合法 JSON。本次必须只输出一个合法 JSON 对象；字符串内不要出现未转义的换行或双引号。'
        }
        const stream = ctx.llm.stream({
          provider: host.provider,
          model: host.model,
          messages: [{
            role: 'user',
            content: [{ type: 'text', text: prompt }],
          }],
          signal: controller.signal,
        })
        for await (const chunk of stream) {
          if (chunk.type === 'text-delta') {
            raw += chunk.text
          } else if (chunk.type === 'reasoning-delta') {
            message.reasoningChars = (message.reasoningChars || 0) + chunk.text.length
          } else if (chunk.type === 'usage') {
            message.usage = chunk.usage
          } else if (chunk.type === 'finish') {
            finishKind = chunk.reason?.kind || 'stop'
            failure = chunk.reason?.failure
          }
        }
      } catch (error) {
        message.status = controller.signal.aborted ? 'cancelled' : 'error'
        message.error = trimForMessage(error)
      }

      if (message.status === 'streaming') {
        if (controller.signal.aborted || finishKind === 'aborted') {
          message.status = 'cancelled'
          message.error = trimForMessage(failure?.message || '已停止')
        } else if (finishKind === 'error') {
          message.status = 'error'
          message.error = readableFailure(failure)
        } else {
          const decision = parseModeratorDecision(raw, room.participants)
          if (decision === null || (mustWrap && decision.action !== 'wrap')) {
            warn('moderator decision was not usable:', raw.slice(0, 500))
            const index = room.messages.indexOf(message)
            if (index >= 0) room.messages.splice(index, 1)
            room.activeMessageId = null
            if (retry) room.error = '主持人没有按约定返回可解析的决定；请再发送消息重试。'
            touch(room)
            saveRoom(room)
            return { action: 'invalid' }
          } else if (decision.action === 'wrap') {
            message.hostPhase = 'summary'
            message.text = decision.summary
            message.status = 'done'
          } else {
            message.hostPhase = 'ask'
            message.text = decision.prompt
            message.toKey = decision.speaker.key
            message.toName = decision.speaker.name
            message.status = 'done'
          }
        }
      }
      message.finishedAt = Date.now()
      touch(room)
      saveRoom(room)

      if (message.status !== 'done') return { action: message.status === 'cancelled' ? 'cancelled' : 'error' }
      if (message.hostPhase === 'summary') return { action: 'wrap' }
      const speaker = room.participants.find(participant => participant.key === message.toKey)
      if (!speaker) return { action: 'error' }
      return { action: 'ask', speaker, prompt: message.text }
    }

    try {
      if (!room.host) throw new Error('未设置主持人')
      while (!controller.signal.aborted) {
        const mustWrap = usedTurns >= maxTurns
        let decision = await callModerator(mustWrap, false)
        if (decision.action === 'invalid' && !controller.signal.aborted) {
          decision = await callModerator(mustWrap, true)
        }
        if (decision.action !== 'ask') break
        if (controller.signal.aborted) break
        if (failedSpeakers.has(decision.speaker.key)) {
          room.error = `主持人选中了刚才发言失败的模型：${decision.speaker.name}`
          break
        }
        await callParticipant(decision.speaker, decision.prompt)
        usedTurns += 1
      }
    } catch (error) {
      room.error = trimForMessage(error)
      warn('room run failed:', trimForMessage(error))
    } finally {
      if (room.generation === generation) {
        room.busy = false
        room.activeSpeakerId = null
        room.activeMessageId = null
      }
      runs.delete(sessionId)
      touch(room)
      saveRoom(room)
    }
  }

  const sendJson = (res, status, payload) => {
    if (res.headersSent) return
    res.statusCode = status
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    res.end(JSON.stringify(payload))
  }

  const readJsonBody = async req => {
    const chunks = []
    let total = 0
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
      total += buffer.length
      if (total > MAX_BODY_BYTES) {
        const error = new Error('request body is too large')
        error.status = 413
        throw error
      }
      chunks.push(buffer)
    }
    if (total === 0) return {}
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      const error = new Error('request body is not valid JSON')
      error.status = 400
      throw error
    }
  }

  const validSessionId = value => typeof value === 'string' && value.length > 0 && value.length <= 256
    && !/[\u0000-\u001f]/u.test(value)

  const handleState = async (req, res) => {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    let sessionId
    try {
      sessionId = new URL(req.url || '/', 'http://127.0.0.1').searchParams.get('sessionId') || ''
    } catch {}
    if (!validSessionId(sessionId)) return sendJson(res, 400, { ok: false, error: 'sessionId is required' })
    const catalog = await buildCatalog()
    const room = roomFor(sessionId)
    seedUnknownRoom(room, catalog)
    ensureHost(room, catalog)
    return sendJson(res, 200, { ok: true, room, catalog })
  }

  const handleAction = async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'method not allowed' })
    const body = await readJsonBody(req)
    if (!validSessionId(body.sessionId)) return sendJson(res, 400, { ok: false, error: 'sessionId is required' })
    const room = roomFor(body.sessionId)

    if (body.action === 'config') {
      if (room.busy) return sendJson(res, 409, { ok: false, error: 'busy' })
      if (!Array.isArray(body.participants) || body.participants.length === 0) {
        return sendJson(res, 400, { ok: false, error: '请至少选择一个参与模型' })
      }
      if (body.participants.length > MAX_PARTICIPANTS) {
        return sendJson(res, 400, { ok: false, error: `最多选择 ${MAX_PARTICIPANTS} 个模型` })
      }
      const catalog = await buildCatalog()
      const byKey = new Map(catalog.map(entry => [entry.key, entry]))
      const picked = []
      const chosen = new Set()
      for (const requested of body.participants) {
        const key = typeof requested?.provider === 'string' && typeof requested?.model === 'string'
          ? `${requested.provider}/${requested.model}` : ''
        const entry = byKey.get(key)
        if (entry === undefined) {
          return sendJson(res, 400, { ok: false, error: `模型路由未授权或不存在：${key || '(invalid)'}` })
        }
        if (chosen.has(key)) continue
        chosen.add(key)
        picked.push({ ...entry })
      }
      const requestedTurns = Number(body.maxTurns ?? body.rounds)
      if (Number.isInteger(requestedTurns) && requestedTurns >= 1 && requestedTurns <= MAX_TURNS) {
        room.maxTurns = requestedTurns
      } else if (!Number.isInteger(room.maxTurns)) {
        room.maxTurns = DEFAULT_MAX_TURNS
      }
      let nextHost = room.host || null
      if (typeof body.hostKey === 'string' && body.hostKey !== '') {
        const hostEntry = byKey.get(body.hostKey)
        if (hostEntry === undefined) {
          return sendJson(res, 400, { ok: false, error: `主持人路由未授权或不存在：${body.hostKey}` })
        }
        if (chosen.has(body.hostKey)) {
          return sendJson(res, 400, { ok: false, error: '主持人不能同时作为参与模型' })
        }
        nextHost = { ...hostEntry }
      }
      if (nextHost === null || nextHost === undefined) {
        nextHost = chooseDefaultHost(catalog, picked) || null
      } else if (picked.some(entry => entry.key === nextHost.key)) {
        return sendJson(res, 400, { ok: false, error: '主持人不能同时作为参与模型' })
      }
      room.participants = picked
      room.host = nextHost === null ? null : { ...nextHost }
      touch(room)
      saveRoom(room)
      return sendJson(res, 200, { ok: true, room })
    }

    if (body.action === 'send') {
      if (room.busy) return sendJson(res, 409, { ok: false, error: 'busy' })
      const text = typeof body.text === 'string' ? body.text.trim() : ''
      if (text === '') return sendJson(res, 400, { ok: false, error: '请输入题目或发言' })
      if (text.length > MAX_MESSAGE_CHARS) return sendJson(res, 400, { ok: false, error: '消息过长' })
      if (room.participants.length === 0 || !room.host) {
        const catalog = await buildCatalog()
        seedUnknownRoom(room, catalog)
        ensureHost(room, catalog)
      }
      if (room.participants.length === 0) {
        return sendJson(res, 400, { ok: false, error: '请先选择参与模型' })
      }
      if (!room.host) return sendJson(res, 400, { ok: false, error: '请先选择主持人' })
      room.messages.push({
        id: randomUUID(),
        kind: 'user',
        text,
        status: 'done',
        createdAt: Date.now(),
      })
      touch(room)
      saveRoom(room)
      void runRoom(room)
      return sendJson(res, 200, { ok: true, room })
    }

    if (body.action === 'cancel') {
      const run = runs.get(body.sessionId)
      if (run !== undefined) run.controller.abort()
      return sendJson(res, 200, { ok: true, room })
    }

    if (body.action === 'clear') {
      if (room.busy) return sendJson(res, 409, { ok: false, error: 'busy' })
      room.messages = []
      room.error = null
      room.activeMessageId = null
      room.activeSpeakerId = null
      touch(room)
      saveRoom(room)
      return sendJson(res, 200, { ok: true, room })
    }

    return sendJson(res, 400, { ok: false, error: 'unknown action' })
  }

  ctx.effect(() => {
    const offState = ctx.webServer.register({
      kind: 'exact',
      path: `${API}/state`,
      handler: (req, res) => {
        handleState(req, res).catch(error => {
          warn('state route failed:', trimForMessage(error))
          sendJson(res, error.status || 500, { ok: false, error: trimForMessage(error) })
        })
      },
    })
    const offAction = ctx.webServer.register({
      kind: 'exact',
      path: `${API}/action`,
      handler: (req, res) => {
        handleAction(req, res).catch(error => {
          warn('action route failed:', trimForMessage(error))
          sendJson(res, error.status || 500, { ok: false, error: trimForMessage(error) })
        })
      },
    })
    return () => {
      offState()
      offAction()
      for (const run of runs.values()) run.controller.abort()
      runs.clear()
    }
  }, 'dsh group chat: same-origin room routes')
}
