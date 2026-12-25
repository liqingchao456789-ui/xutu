// The only app-server operations here are reading the local thread index and
// loading the visible text of explicitly selected threads. Never resume a run.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'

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

async function withLibrary(cli, signal, action) {
  if (!cli) throw new LibraryError(503, '未找到可用的 Codex CLI。请先安装或更新 Codex。')
  const timeout = AbortSignal.timeout(45_000)
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout
  const cancelled = () => signal?.aborted
    ? new LibraryError(499, '已取消读取 Codex 会话。')
    : new LibraryError(504, '读取 Codex 会话超时，请减少选择后重试。')
  if (stop.aborted) throw cancelled()
  const env = Object.fromEntries(['PATH', 'HOME', 'CODEX_HOME', 'LANG', 'TMPDIR',
    'USERPROFILE', 'SystemRoot', 'USER'].filter(k => process.env[k]).map(k => [k, process.env[k]]))
  let child
  function terminate() {
    child?.stdout?.destroy()
    if (child?.pid && child.exitCode === null && !child.signalCode) child.kill('SIGKILL')
  }
  try {
    child = spawn(cli, ['app-server', '--stdio', '--disable', 'hooks', '--disable', 'plugins',
      '--disable', 'apps', '-c', 'analytics.enabled=false', '-c', 'mcp_servers={}',
      '-c', 'check_for_update_on_startup=false'],
    { cwd: tmpdir(), stdio: ['pipe', 'pipe', 'ignore'], env, windowsHide: true })
    child.on('error', () => child.stdout.destroy())
    child.stdin.on('error', () => child.stdout.destroy())
    stop.addEventListener('abort', terminate, { once: true })
    const responses = frames(child.stdout)
    const send = packet => child.stdin.write(JSON.stringify(packet) + '\n')
    let sequence = 0
    async function rpc(method, params) {
      if (stop.aborted) throw cancelled()
      const id = ++sequence
      send({ method, params, id })
      // One outstanding request at a time. Ignore asynchronous notifications.
      for (;;) {
        const { value: packet, done } = await responses.next()
        if (done) throw unreadable()
        if (packet.id !== id || packet.method) continue
        if (packet.error || !packet.result) throw unreadable()
        return packet.result
      }
    }
    await rpc('initialize', {
      clientInfo: { name: 'xutu', title: '叙图', version: '1.8.0' },
      capabilities: null,
    })
    send({ method: 'initialized', params: {} })
    return await action(rpc)
  } catch (error) {
    if (stop.aborted) throw cancelled()
    // Do not expose CLI stderr, protocol payloads, file paths or account details.
    throw error instanceof LibraryError ? error : unreadable()
  } finally {
    stop.removeEventListener('abort', terminate)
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
async function selectedThreads(rpc, ids) {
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
  if (found.size !== ids.length)
    throw new LibraryError(404, '所选会话已不在当前 Codex 列表中，请刷新后重新选择。')
  return ids.map(id => found.get(id))
}

// CLI 0.142 exposes includeTurns. App-server 0.180 also supports paginated
// histories, where requesting all the turns via thread/read is deprecated.
async function* turnsOf(row, rpc) {
  if (row.historyMode !== 'paginated') {
    const { thread } = await rpc('thread/read', { threadId: row.id, includeTurns: true })
    if (thread?.id !== row.id || !eligible(thread) || !Array.isArray(thread.turns)) throw unreadable()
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

export async function readThreads(cli, options, signal) {
  const ids = options?.ids
  if (!Array.isArray(ids) || !ids.length || ids.length > MAX_SELECTION || !ids.every(validId))
    throw new LibraryError(400, '请一次选择 1 至 20 段有效的 Codex 会话。')
  return withLibrary(cli, signal, async rpc => {
    let size = 0
    const threads = []
    const selection = await selectedThreads(rpc, [...new Set(ids)])
    for (const thread of selection) {
      const messages = []
      for await (const turn of turnsOf(thread, rpc)) {
        if (!Array.isArray(turn.items) || (turn.itemsView && turn.itemsView !== 'full'))
          throw unreadable()
        for (const item of turn.items) {
          const message = visibleMessage(item)
          if (!message) continue
          size += Buffer.byteLength(JSON.stringify(message))
          if (size > MAX_TEXT) throw oversized()
          messages.push(message)
        }
      }
      threads.push({ ...description(thread), messages })
    }
    return { threads }
  })
}
