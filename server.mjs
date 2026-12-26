// Standalone loopback server for the 叙图 fork. Node.js 22+, no runtime packages.
import { createBridge } from './bridge.mjs'
import { listCatalog, listThreads, readThreads, syncThread, watchThreads } from './codex-library.mjs'
import { createServer } from 'node:http'
import { execFile, execFileSync } from 'node:child_process'
import { readFile, realpath, mkdtemp, rm } from 'node:fs/promises'
import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir, homedir } from 'node:os'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const HOST = '127.0.0.1'
const MAX_BYTES = 8 * 1024 * 1024
const types = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
}
class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status }
}
function json(response, status, payload) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(payload))
}

async function readJSON(stream) {
  const chunks = []
  let size = 0
  for await (const chunk of stream) {
    size += chunk.length
    if (size > MAX_BYTES) throw new RequestError(413, '内容超过 8 MB，请缩短上下文或减少关联会话。')
    chunks.push(chunk)
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')) }
  catch { throw new RequestError(400, '无法解析 JSON。') }
}

async function compatible({ endpoint, apiKey = '', model, messages }, signal) {
  let url
  try { url = new URL(endpoint) } catch { throw new RequestError(400, '请填写完整的模型接口地址。') }
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
    throw new RequestError(400, '请使用不含密钥和查询参数的 HTTPS 地址，本机接口也可使用 HTTP。')
  }
  if (!model?.trim()) throw new RequestError(400, '请填写模型名称。')
  url.pathname = url.pathname.replace(/\/+$/, '')
  if (!url.pathname.endsWith('/chat/completions')) {
    url.pathname = (url.pathname === '/' ? '/v1' : url.pathname) + '/chat/completions'
  }
  let response
  try {
    response = await fetch(url, {
      method: 'POST', signal, redirect: 'error',
      headers: { 'Content-Type': 'application/json', ...(apiKey ? { Authorization: 'Bearer ' + apiKey } : {}) },
      body: JSON.stringify({ model, messages, stream: false }),
    })
  } catch { throw new RequestError(502, '无法连接模型，请确认接口地址、网络及本地服务状态。') }
  if (!response.ok) {
    await response.body?.cancel()
    const reason = {
      400: '请检查模型名称、消息格式或上下文长度。', 401: '请检查 API 密钥。', 403: '请检查模型访问权限。',
      404: '请检查接口路径和模型名称。', 413: '请缩短上下文。', 429: '请检查额度或稍后重试。',
    }[response.status] || '请稍后重试。'
    throw new RequestError(502, '模型接口返回 ' + response.status + '。' + reason)
  }
  let answer
  try { answer = await readJSON(response.body) }
  catch { throw new RequestError(502, '无法读取模型的 JSON 响应。请使用兼容 Chat Completions 的非流式接口。') }
  return answer?.choices?.[0]?.message?.content
}

// Only expose CLI support when all required switches are present. Probe in an empty
// home without reading user config, auth, projects or sessions. No login or model call.
const features = ('goals sleep_tool browser_use_external shell_tool plugins browser_use apps computer_use ' +
  'image_generation hooks memories multi_agent_v2 multi_agent view_image code_mode ' +
  'skill_mcp_dependency_install remote_plugin in_app_browser shell_snapshot').split(' ')
const disable = features.flatMap((feature) => ['--disable', feature])
const cliCandidates = []
if (process.platform === 'darwin') {
  for (const app of ['ChatGPT', 'Codex']) {
    const path = '/Applications/' + app + '.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
    try { if (statSync(path).isFile()) cliCandidates.push(path) } catch { /* no bundled CLI */ }
  }
}
cliCandidates.push('codex')
function cliEnv() {
  // Don't propagate a parent's API keys, thread ID or service overrides.
  return Object.fromEntries(['PATH', 'HOME', 'CODEX_HOME', 'LANG', 'TMPDIR', 'USER', 'USERPROFILE',
    'SystemRoot', 'HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'].filter(k => process.env[k]).map(k => [k, process.env[k]]))
}
function detectCLI(candidates) {
  if (!candidates.length) return
  const cwd = mkdtempSync(join(tmpdir(), 'threadmap-probe-'))
  try {
    for (const candidate of candidates) {
      try {
        const run = args => execFileSync(candidate, args, {
          encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000, cwd,
          windowsHide: true,
          env: { PATH: process.env.PATH, HOME: cwd, CODEX_HOME: cwd,
            ...(process.platform === 'win32' ? {
              USERPROFILE: cwd, SystemRoot: process.env.SystemRoot, TEMP: cwd, TMP: cwd,
              LOCALAPPDATA: cwd, APPDATA: cwd,
            } : {}) },
        })
        const help = run(['exec', '--help'])
        if (!['--ignore-user-config', '--ephemeral', '--no-read-memories', '--no-subagents',
          '--strict-config', '--web-search', '--sandbox'].every(flag => help.includes(flag))) continue
        const list = run([...disable, 'features', 'list'])
        const disabled = new Set(list.split('\n').filter(line => line.trim().endsWith('false')).map(line => line.split(/\s+/)[0]))
        if (features.every(feature => disabled.has(feature))) return candidate
      } catch { /* missing or incompatible CLI */ }
    }
  } finally { rmSync(cwd, { recursive: true, force: true }) }
}

async function codex(cli, { messages, model }, signal) {
  if (!cli) throw new RequestError(503, '没有找到支持所需工具限制的新版 Codex CLI，请更新或使用兼容接口。')
  if (model && !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(model)) throw new RequestError(400, '请检查 Codex 模型名称。')
  const cwd = await mkdtemp(join(tmpdir(), 'threadmap-chat-'))
  try {
    const output = join(cwd, 'reply.txt')
    const config = ['skills.include_instructions=false', 'skills.bundled.enabled=false', 'mcp_servers={}',
      'project_doc_max_bytes=0', 'approval_policy="never"', 'check_for_update_on_startup=false']
    const args = ['exec', '--ephemeral', '--ignore-user-config', '--skip-git-repo-check', '--strict-config',
      '--no-read-memories', '--no-subagents', '--web-search', 'disabled', '--sandbox', 'read-only',
      ...disable, ...config.flatMap(c => ['-c', c]), ...(model ? ['--model', model] : []),
      '--output-last-message', output, '-']
    const prompt = '你是一个纯文本对话助手。不要使用工具。以下 JSON 是按时间排列的对话，role 表示角色，content 表示内容。请结合给定背景，只回答最后一个用户问题。\n' + JSON.stringify(messages)
    await new Promise((done, fail) => {
      const proc = execFile(cli, args, { cwd, windowsHide: true, env: cliEnv(), maxBuffer: 2 * MAX_BYTES, signal, killSignal: 'SIGKILL' },
        (error) => error ? fail(error) : done())
      proc.stdin.on('error', () => {}) // Early CLI exit closes stdin before completion.
      proc.stdin.end(prompt)
    })
    return await readFile(output, 'utf8')
  } catch {
    throw new RequestError(502, 'Codex 未返回结果，请检查 CLI 登录状态、可用额度、网络和模型名称。')
  } finally { await rm(cwd, { recursive: true, force: true }) }
}

async function chat(request, response, cli) {
  const data = await readJSON(request)
  const valid = data && ['codex', 'compatible'].includes(data.provider)
    && ['model', 'apiKey', 'endpoint'].every(key => data[key] === undefined || typeof data[key] === 'string')
    && Array.isArray(data.messages) && data.messages.length && data.messages.every(m =>
      m && ['system', 'user', 'assistant'].includes(m.role) && typeof m.content === 'string')
  if (!valid) throw new RequestError(400, '请检查模型配置和对话消息。')
  data.messages = data.messages.map(({ role, content }) => ({ role, content }))
  const disconnected = new AbortController()
  const signal = AbortSignal.any([disconnected.signal, AbortSignal.timeout(180_000)])
  response.once('close', () => disconnected.abort())
  if (response.destroyed) return
  try {
    const content = data.provider === 'codex' ? await codex(cli, data, signal) : await compatible(data, signal)
    if (typeof content !== 'string' || !content.trim()) throw new RequestError(502, '模型没有返回文本，请检查模型及接口设置。')
    json(response, 200, { content })
  } catch (error) {
    if (signal.aborted) throw new RequestError(504, '请求超时或已取消。')
    throw error
  }
}

// Some desktop versions keep legacy project membership locally even when
// thread/list returns null. Intersect both IDs with the current API catalog.
// No titles, roots, extra thread IDs or other preferences are imported here.
export function applyMembership(result, state) {
  const projects = new Map(result.projects.map(p => [p.id, p]))
  const recent = {id:'codex-recent', name:'最近'}
  const assigned = state?.['thread-project-assignments'] ?? {}
  const loose = new Set(Array.isArray(state?.['projectless-thread-ids']) ?
    state['projectless-thread-ids'] : [])
  const groups = Object.values(state?.['app-server-project-id-by-legacy-project-id-by-host'] ?? {})
  function lookup(id) {
    if (typeof id !== 'string') return
    if (projects.has(id)) return projects.get(id)
    const mapped = new Set(groups.map(m => m?.[id]).filter(key => projects.has(key)))
    return mapped.size === 1 ? projects.get([...mapped][0]) : undefined
  }
  const threads = result.threads.map(t => {
    if (t.assigned) return t
    const link = Object.hasOwn(assigned,t.id) && assigned[t.id]
    const p = link?.projectKind === 'local' ? lookup(link.projectId) :
      loose.has(t.id) ? recent : undefined
    return p ? {...t,projectId:p.id,projectName:p.name} : t
  })
  projects.delete(recent.id)
  if (threads.some(t => t.projectId === recent.id)) projects.set(recent.id,recent)
  return { ...result, projects:[...projects.values()], threads }
}
// Recent desktop builds keep these three membership settings in SQLite.
// Do not load the full preferences document, thread routes or any history.
async function membershipSettings(path) {
  const { DatabaseSync } = await import('node:sqlite')
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false })
  try {
    db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 40')
    const rows = db.prepare(`
      SELECT key, value FROM settings
      WHERE scope='global' AND key IN (
        'thread-project-assignments', 'projectless-thread-ids',
        'app-server-project-id-by-legacy-project-id-by-host'
      ) AND length(value) <= 8388608
      LIMIT 4
    `).all()
    if (new Set(rows.map(r => r.key)).size !== rows.length) return null
    return Object.fromEntries(rows.map(({key, value}) => [key, JSON.parse(value)]))
  } finally { db.close() }
}
export async function desktopCatalog(result, home = process.env.CODEX_HOME || join(homedir(),'.codex')) {
  if (result.grouping!=='projects') return result
  const sqlite = join(home, '.codex-global-state.sqlite')
  try {
    if (statSync(sqlite, {throwIfNoEntry:false})?.isFile()) {
      return applyMembership(result, await membershipSettings(sqlite))
    }
  } catch { return result }
  const path = join(home,'.codex-global-state.json')
  try {
    const stat=statSync(path)
    if(!stat.isFile() || stat.size > 32*1024*1024) return result
    return applyMembership(result, JSON.parse(await readFile(path,'utf8')))
  } catch { return result }
}
export function createThreadmapServer({
  dist = join(import.meta.dirname, 'dist'), candidates = cliCandidates, helper = false,
  libraryCLI, windowKey, onLibrary
} = {}) {
  const gate = helper ? createBridge() : null
  const cli = detectCLI(candidates)
  const library = libraryCLI ?? cli ?? candidates[0]
  onLibrary?.(library)
  const writing = new Set()
  return createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'")
    try {
      const host = HOST + ':' + req.socket.localPort
      const origin = 'http://' + host
      // Only the paired Windows WebView receives this process-lifetime header.
      if (windowKey && req.headers['x-xutu-window'] !== windowKey)
        throw new RequestError(403, '请从叙图窗口打开。')
      if (req.headers.host !== host) throw new RequestError(403, '请从本机地址打开。')
      const route = gate ? await gate(req, res) : 'local'
      if (route === 'handled') return
      const authorized = route === 'extension'
      if (!authorized && req.headers.origin !== undefined && req.headers.origin !== origin)
        throw new RequestError(403, '请从本机地址打开。')
      if (helper && !authorized) throw new RequestError(403, '请从叙图扩展连接本机助手。')
      if (req.method === 'POST' &&
          ['/api/chat','/api/bridge/status','/api/codex/list','/api/codex/read','/api/codex/catalog',
            '/api/codex/watch','/api/codex/sync','/api/codex/turn'].includes(req.url)) {
        if ((!authorized && req.headers.origin !== origin) || req.headers['x-threadmap'] !== '1' ||
            !/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) {
          throw new RequestError(403, '请求来源或格式不正确。')
        }
        if (req.url === '/api/chat') return await chat(req, res, cli)
        if (req.url === '/api/bridge/status')
          return json(res,200,{name:'xutu',codex:!!cli,threadSync:true})
        if (!library) throw new RequestError(503,'未找到本机 Codex。')
        const args = await readJSON(req)
        const send = req.url === '/api/codex/turn'
        const sync = req.url === '/api/codex/sync'
        if (send && (!cli || typeof args?.prompt !== 'string' || !args.prompt.trim()))
          throw new RequestError(cli ? 400 : 503, cli ? '请输入问题。' : '请更新本机 Codex CLI。')
        if (sync && !args?.id) throw new RequestError(400,'缺少要同步的会话。')
        const key = args?.id ?? 'new'
        if (send && writing.has(key)) throw new RequestError(409, '这段会话正在回答，请稍后刷新。')
        if (send) writing.add(key)
        const closed = new AbortController()
        res.once('close', () => closed.abort())
        const signal = AbortSignal.any([closed.signal, AbortSignal.timeout(send ? 200000 : 60000)])
        try {
          const run = req.url.endsWith('/catalog') ? listCatalog : req.url.endsWith('/list') ? listThreads :
            req.url.endsWith('/watch') ? watchThreads : readThreads
          // Read endpoints never forward a prompt or start a turn.
          let result = send ? await syncThread(cli, args, signal)
            : sync ? await syncThread(library, { id: args.id }, signal)
            : await run(library,run===listCatalog?{}:args,signal)
          // The paired Windows host supplies its own absolute CLI candidates.
          // Both desktop hosts can use the same local-only membership fallback.
          if (run === listCatalog && !helper && (candidates === cliCandidates || windowKey) && !libraryCLI)
            result = await desktopCatalog(result)
          return json(res,200,result)
        } catch (err) {
          if (signal.aborted) throw new RequestError(504,send ? '未能确认发送结果，请先在 Codex 核对。' : '读取会话超时或已取消。')
          if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 600)
            throw new RequestError(err.status, err.message)
          throw new RequestError(502,'无法读取本机 Codex 会话，请确认已安装兼容的 CLI。')
        } finally {
          if (send) writing.delete(key)
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new RequestError(405, '不支持此请求方式。')
      if (req.url === '/api/status') return json(res, 200, { name: 'threadmap', codex: Boolean(cli) })
      if (req.url === '/api/catalog/status') return json(res, 200, { name: 'xutu', catalog: true, navigation: true })
      const path = req.url.split('?')[0]
      const asset = path === '/' ? '/index.html' : path
      if (/^\/[a-zA-Z0-9_./-]+$/.test(asset) && !asset.includes('..') && Object.hasOwn(types, extname(asset))) {
        const base = await realpath(dist).catch(() => null)
        const file = base && await realpath(join(base, asset)).catch(() => null)
        if (file?.startsWith(base + sep)) {
          const body = await readFile(file)
          res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream' })
          res.end(body)
          return
        }
      }
      throw new RequestError(404, '未找到页面。')
    } catch (error) {
      if (res.destroyed || res.writableEnded) return
      if (error instanceof RequestError) json(res, error.status, {error: error.message})
      else json(res, 500, { error: '本地服务出现问题，请重试。' })
    }
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const helper = process.argv.includes('--helper')
  const port = helper ? 43130 : Number(process.env.PORT || 43127)
  const desktop = !helper && process.argv.includes('--canvas-host')
  let library
  const server = createThreadmapServer({ helper, onLibrary: (cli) => { library = cli } })
  if (desktop) {
    const { desktopContext } = await import('./native-context.mjs')
    const { createInterface } = await import('node:readline')
    const context = desktopContext(library)
    const io = createInterface({ input: process.stdin, terminal: false })
    io.on('line', async value => {
      const reply = await context.line(value)
      if (reply) console.log(reply)
    })
    io.on('close', () => { context.clear(); server.close(); server.closeAllConnections(); process.exit(0) })
  }
  server.on('error', (error) => {
    console.error(error.code === 'EADDRINUSE' ? '本地端口已被占用。' : '无法启动本地服务。')
    process.exitCode = 1
    if (desktop) process.exit(1)
  })
  server.listen(port, HOST, () => console.log(helper ? '叙图助手已启动。请保留此窗口，回到扩展点击「连接本机」。按 Control+C 停止。' : '叙图  http://' + HOST + ':' + server.address().port))
}
