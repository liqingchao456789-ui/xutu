// The picker, polling and manual refresh use only read operations. Only an
// explicit prompt enters the start/resume path below, never a file rewrite.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join, isAbsolute } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const MAX_FRAME = 64 * 1024 * 1024
const MAX_TEXT = 8 * 1024 * 1024
const MAX_SELECTION = 20
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id)
const validCursor = cursor => cursor == null ||
  (typeof cursor === 'string' && cursor.length <= 4096 && !/[\u0000-\u001f]/.test(cursor))

class LibraryError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
const unreadable = () => new LibraryError(502, '无法读取本机 Codex 会话，请检查 CLI 版本和本机服务。')
const oversized = () => new LibraryError(413, '所选会话内容过大，请减少选择或改用文字摘录。')

// Bound before parsing. A single thread/read frame may include large tool
// results, attachments and notifications that must not leave this process.
async function* frames(stream) {
  let chunks = []
  let size = 0
  for await (const chunk of stream) {
    let start = 0
    while (start < chunk.length) {
      const newline = chunk.indexOf(10, start)
      const data = chunk.subarray(start, newline < 0 ? chunk.length : newline)
      size += data.length
      if (size > MAX_FRAME) throw oversized()
      chunks.push(data)
      if (newline < 0) break
      const line = Buffer.concat(chunks, size).toString('utf8')
      chunks = []
      size = 0
      start = newline + 1
      if (line.trim()) yield JSON.parse(line)
    }
  }
}

const restricted = (
  'apply_patch_freeform browser_use browser_use_external code_mode computer_use goals ' +
  'image_generation in_app_browser memories multi_agent multi_agent_v2 remote_plugin ' +
  'shell_snapshot shell_tool skill_mcp_dependency_install sleep_tool js_repl request_permissions_tool ' +
  'tool_search unified_exec plugin_hooks default_mode_request_user_input'
).split(' ').flatMap(feature => ['--disable', feature])
const writeArgs = [...restricted, ...[
  'features.view_image=false', 'approval_policy="never"', 'sandbox_mode="read-only"',
  'web_search="disabled"', 'project_doc_max_bytes=0', 'skills.include_instructions=false',
  'skills.bundled.enabled=false', 'notify=[]',
].flatMap(option => ['-c', option])]
const uncertain = () => new LibraryError(502,
  '未能确认 Codex 已完成回复。请先同步原会话或从已有会话中核对，避免重复发送。')

async function withLibrary(cli, signal, action, writing = false) {
  if (!cli) throw new LibraryError(503, '未找到可用的 Codex CLI。请先安装或更新 Codex。')
  const timeout = AbortSignal.timeout(writing ? 180_000 : 45_000)
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
  const cancelled = () => signal?.aborted
    ? new LibraryError(499, '已取消读取 Codex 会话。')
    : new LibraryError(504, '读取 Codex 会话超时，请减少选择后重试。')
  if (stop.aborted) throw cancelled()
  const env = Object.fromEntries(['PATH', 'HOME', 'CODEX_HOME', 'LANG', 'TMPDIR',
    'USERPROFILE', 'SystemRoot', 'USER'].filter(k => process.env[k]).map(k => [k, process.env[k]]))
  let child, interrupt
  let submitted = false
  function terminate() {
    child?.stdout?.destroy()
    if (child?.pid && child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
  }
  function cancel() {
    if (!interrupt) return terminate()
    interrupt()
    child.stdout.destroy()
  }
  try {
    child = spawn(cli, ['app-server', '--stdio', '--disable', 'hooks', '--disable', 'plugins',
      '--disable', 'apps', '-c', 'analytics.enabled=false', '-c', 'mcp_servers={}',
      '-c', 'check_for_update_on_startup=false', ...(writing ? writeArgs : [])],
    { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'ignore'], env, windowsHide: true })
    child.on('error', () => child.stdout.destroy())
    child.stdin.on('error', () => child.stdout.destroy())
    stop.addEventListener('abort', cancel, { once: true })
    const responses = frames(child.stdout)
    const send = packet => child.stdin.write(JSON.stringify(packet) + '\n')
    let sequence = 0
    const finished = new Map()
    async function receive() {
      if (stop.aborted) throw cancelled()
      const { value: packet, done } = await responses.next()
      if (done) throw unreadable()
      if (packet.method && packet.id != null) {
        // No client-side tools, approvals, user input prompts or auth flows.
        send({ id: packet.id, error: { code: -32601, message: 'Client capability disabled' } })
        throw new LibraryError(403, '此对话需要工具或额外授权，已停止。请在 Codex 中处理。')
      }
      if (submitted && packet.method === 'turn/completed') {
        const { threadId, turn } = packet.params
        finished.set(threadId + '/' + turn.id, turn.status)
      }
      return packet
    }
    async function rpc(method, params) {
      if (stop.aborted) throw cancelled()
      const id = ++sequence
      if (method === 'turn/start') submitted = true
      send({ method, params, id })
      for (;;) {
        const packet = await receive()
        if (packet.id !== id || packet.method) continue
        if (packet.error || !packet.result) throw unreadable()
        return packet.result
      }
    }
    async function sendTurn(threadId, prompt) {
      const { turn } = await rpc('turn/start', {
        threadId, input: [{ type: 'text', text: prompt, text_elements: [] }],
        approvalPolicy: 'never', sandboxPolicy: { type: 'readOnly', networkAccess: false },
      })
      if (!validId(turn?.id)) throw uncertain()
      const key = threadId + '/' + turn.id
      interrupt = () => {
        if (child.stdin.writable) send({ id: ++sequence, method: 'turn/interrupt',
          params: { threadId, turnId: turn.id } })
      }
      if (turn.status === 'inProgress') {
        while (!finished.has(key)) await receive()
      }
      interrupt = undefined
      if ((finished.get(key) ?? turn.status) !== 'completed') throw uncertain()
    }
    const hello = await rpc('initialize', {
      clientInfo: { name: 'xutu', title: '叙图', version: '1.9.0' },
      capabilities: null,
    })
    send({ method: 'initialized', params: {} })
    return await action(rpc, sendTurn, hello.codexHome)
  } catch (error) {
    if (submitted) {
      if (stop.aborted) throw new LibraryError(signal?.aborted ? 499 : 504,
        '等待 Codex 回复已停止。请先核对原会话，避免重复发送。')
      throw uncertain()
    }
    if (stop.aborted) throw cancelled()
    // Do not expose CLI stderr, protocol payloads, file paths or account details.
    throw error instanceof LibraryError ? error : unreadable()
  } finally {
    stop.removeEventListener('abort', cancel)
    if (child) {
      child.stdin.end()
      const timer = setTimeout(terminate, 750)
      timer.unref()
      child.once('close', () => clearTimeout(timer))
    }
  }
}

function eligible(thread) {
  return validId(thread?.id) && !thread.ephemeral && !thread.parentThreadId &&
    !thread.source?.subAgent && !thread.agentRole && !thread.archived
}

function description(thread) {
  const cwd = typeof thread.cwd === 'string' ? thread.cwd.replace(/[\\/]+$/, '') : ''
  const projectId = 'codex-' + createHash('sha256').update(cwd).digest('hex').slice(0, 24)
  const projectName = cwd.split(/[\\/]/).at(-1)?.slice(0, 120) || '其他会话'
  const name = typeof thread.name === 'string' ? thread.name.trim().split(/[\r\n]/, 1)[0] : ''
  const title = name.replace(/(?:[a-z]:[\\/]|\/)[^\s]+/gi, '…').slice(0, 90) ||
    '未命名会话 · ' + thread.id.slice(-6)
  return { id: thread.id, title, projectId, projectName }
}

async function indexPage(rpc, cursor, includedThreadIds) {
  const page = await rpc('thread/list', {
    limit: 50, cursor: cursor || null, sortKey: 'updated_at', archived: false,
    currentAccountOnly: true, includedThreadIds, useStateDbOnly: true,
    sourceKinds: ['cli', 'vscode', 'appServer'], modelProviders: [],
  })
  if (!Array.isArray(page.data) || !validCursor(page.nextCursor)) throw unreadable()
  return page
}

export async function listThreads(cli, options = {}, signal) {
  const cursor = options?.cursor
  if (!validCursor(cursor)) throw new LibraryError(400, '会话列表页码无效，请重新打开列表。')
  return withLibrary(cli, signal, async rpc => {
    const page = await indexPage(rpc, cursor)
    return {
      threads: page.data.filter(eligible).map(thread => ({
        ...description(thread),
        updatedAt: Number.isFinite(thread.updatedAt) ? thread.updatedAt : 0,
      })),
      nextCursor: page.nextCursor && page.nextCursor !== cursor ? page.nextCursor : null,
    }
  })
}

function visibleMessage(item) {
  if (item?.type === 'userMessage' && Array.isArray(item.content)) {
    const content = item.content.filter(p => p?.type === 'text' && typeof p.text === 'string')
      .map(p => p.text).join('\n')
    if (content.trim()) return { role: 'user', content }
  }
  if (item?.type === 'agentMessage' && !item.moderation?.moderated &&
      (!item.moderation?.display || item.moderation.display.mode === 'show') &&
      (item.phase == null || ['final_answer', 'partial_answer'].includes(item.phase)) &&
      typeof item.text === 'string' && item.text.trim()) {
    return { role: 'assistant', content: item.text }
  }
}

// Check every selection against the same visible index as the picker. Older
// servers ignore includedThreadIds, so walk their index until all IDs match.
async function selectedThreads(rpc, ids, allowMissing = false) {
  const found = new Map()
  const visited = new Set()
  let cursor = null
  do {
    if (visited.has(cursor) || visited.size >= 1000) throw unreadable()
    visited.add(cursor)
    const page = await indexPage(rpc, cursor, ids)
    for (const row of page.data) {
      if (eligible(row) && ids.includes(row.id)) found.set(row.id, row)
    }
    cursor = page.nextCursor
  } while (found.size < ids.length && cursor)
  if (!allowMissing && found.size !== ids.length)
    throw new LibraryError(404, '所选会话已不在当前 Codex 列表中，请刷新后重新选择。')
  return ids.map(id => found.get(id)).filter(Boolean)
}

// CLI 0.142 exposes includeTurns. App-server 0.180 also supports paginated
// histories, where requesting all the turns via thread/read is deprecated.
async function* turnsOf(row, rpc) {
  if (row.historyMode !== 'paginated') {
    const { thread } = await rpc('thread/read', { threadId: row.id, includeTurns: true })
    if (thread?.id !== row.id || !eligible(thread) || !Array.isArray(thread.turns)) throw unreadable()
    row.status = thread.status ?? row.status
    row.updatedAt = thread.updatedAt ?? row.updatedAt
    yield* thread.turns
    return
  }
  const visited = new Set()
  let cursor = null
  do {
    if (visited.has(cursor) || visited.size > 100) throw unreadable()
    visited.add(cursor)
    const page = await rpc('thread/turns/list', {
      threadId: row.id, cursor, limit: 50, sortDirection: 'asc', itemsView: 'full',
    })
    if (!Array.isArray(page.data) || !validCursor(page.nextCursor)) throw unreadable()
    yield* page.data
    cursor = page.nextCursor
  } while (cursor)
}

async function snapshot(row, rpc, budget = { used: 0 }) {
  const messages = []
  let busy = row.status?.type === 'active'
  for await (const turn of turnsOf(row, rpc)) {
    if (turn.status === 'inProgress') busy = true
    if (!Array.isArray(turn.items) || (turn.itemsView && turn.itemsView !== 'full'))
      throw unreadable()
    for (const item of turn.items) {
      const message = visibleMessage(item)
      if (!message) continue
      budget.used += Buffer.byteLength(JSON.stringify(message))
      if (budget.used > MAX_TEXT) throw oversized()
      messages.push(message)
    }
  }
  return { ...description(row), messages, busy: busy || row.status?.type === 'active',
    updatedAt: Number.isFinite(row.updatedAt) ? row.updatedAt : 0 }
}

export async function readThreads(cli, options, signal) {
  const ids = options?.ids
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_SELECTION || !ids.every(validId))
    throw new LibraryError(400, '请一次选择 1 至 20 段有效的 Codex 会话。')
  return withLibrary(cli, signal, async rpc => {
    const budget = { used: 0 }
    const threads = []
    const selection = await selectedThreads(rpc, [...new Set(ids)])
    for (const thread of selection) {
      const item = await snapshot(thread, rpc, budget)
      threads.push(options.includeStatus ? item : { ...description(thread), messages: item.messages })
    }
    return { threads }
  })
}

export async function watchThreads(cli, options, signal) {
  const ids = options?.ids
  if (!Array.isArray(ids) || ids.length > 50 || !ids.every(validId))
    throw new LibraryError(400, '请一次检查不超过 50 段有效的 Codex 会话。')
  if (!ids.length) return { threads: [] }
  return withLibrary(cli, signal, async rpc => {
    const rows = await selectedThreads(rpc, [...new Set(ids)], true)
    return { threads: rows.map(row => ({ id: row.id, updatedAt: row.updatedAt ?? 0 })) }
  })
}

const active = new Set()
const conflict = () => new LibraryError(409, '原会话已更新或正在回复。请先同步，再确认是否发送。')
const same = (before, after) => before.length === after.length &&
  before.every((msg, i) => msg.role === after[i].role && msg.content === after[i].content)

async function openForText(rpc, row, home) {
  let cwd = row?.cwd
  if (!row) {
    cwd = join(typeof home === 'string' && isAbsolute(home) ? home : tmpdir(), '叙图')
    await mkdir(cwd, { recursive: true, mode: 0o700 })
  }
  // A TOML empty table merges with existing MCP definitions. Explicitly
  // disable each server from the effective configuration for this directory.
  const { config } = await rpc('config/read', { cwd, includeLayers: false, excludeOrigins: true })
  if (!config || typeof config !== 'object') throw unreadable()
  const servers = Object.fromEntries(Object.keys(config.mcp_servers ?? {}).map(name => [
    name, { enabled: false },
  ]))
  const result = await rpc(row ? 'thread/resume' : 'thread/start', {
    ...(row ? { threadId: row.id, excludeTurns: true } : { ephemeral: false }),
    cwd, approvalPolicy: 'never', sandbox: 'read-only',
    config: { mcp_servers: servers, web_search: 'disabled', project_doc_max_bytes: 0 },
    developerInstructions: '你是纯文本问答助手。只回复用户的问题，不使用工具、执行命令或修改文件。',
  })
  if (!eligible(result.thread) || (row && result.thread.id !== row.id)) throw unreadable()
  if (result.thread.status?.type === 'active') throw conflict()
  if (result.approvalPolicy !== 'never' || result.sandbox?.type !== 'readOnly' ||
      result.sandbox.networkAccess !== false)
    throw new LibraryError(403, '当前 Codex 未启用只读限制，已停止发送。')
  return result.thread
}

export async function syncThread(cli, options, signal) {
  const { id, expected, prompt } = options ?? {}
  const writing = prompt !== undefined
  if ((id === undefined ? !writing : !validId(id)) ||
      (writing && (typeof prompt !== 'string' || !prompt.trim() || prompt.includes('\0'))) ||
      (writing && id
        ? !Array.isArray(expected) || !expected.every(m =>
          ['assistant', 'user'].includes(m?.role) && typeof m.content === 'string')
        : expected !== undefined))
    throw new LibraryError(400, '请检查会话标识、已有历史与当前问题。')
  if (writing && Buffer.byteLength(prompt) > MAX_TEXT) throw oversized()
  if (writing && id && active.has(id)) throw conflict()
  if (writing && id) active.add(id)
  try {
    return await withLibrary(cli, signal, async (rpc, sendTurn, home) => {
      let row
      if (id) {
        ;[row] = await selectedThreads(rpc, [id])
        const thread = await snapshot(row, rpc)
        if (!writing) return { thread: { ...thread, busy: thread.busy || active.has(id) } }
        if (thread.busy || !same(expected, thread.messages)) throw conflict()
      }
      const started = await openForText(rpc, row, home)
      const target = { ...row, ...started }
      const prior = expected ?? []
      if (id) {
        const recheck = await snapshot(target, rpc)
        if (recheck.busy || !same(prior, recheck.messages)) throw conflict()
      }
      await sendTurn(target.id, prompt)
      // Only repeat reads while waiting for storage to commit, never a send.
      for (const wait of [0, 80, 250, 600]) {
        if (wait) await delay(wait, undefined, { signal })
        const thread = await snapshot(target, rpc)
        const reply = thread.messages.slice(prior.length)
        if (!thread.busy && same(prior, thread.messages.slice(0, prior.length)) &&
            reply[0]?.role === 'user' && reply[0].content === prompt &&
            reply.slice(1).some(m => m.role === 'assistant')) return { thread }
      }
      throw uncertain()
    }, writing)
  } finally {
    if (writing && id) active.delete(id)
  }
}
