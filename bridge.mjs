// In-memory local authorization. Each grant is bound to its extension origin.
// The approval page gets the request ID, never the extension's bearer token.
import { randomBytes } from 'node:crypto'

const extension = /^chrome-extension:\/\/[a-p]{32}$/
const actions = new Set(['/api/chat', '/api/codex/list', '/api/codex/read',
  '/api/codex/sync', '/api/codex/turn', '/api/codex/watch', '/api/bridge/status'])
const pairing = new Set(['/api/link/start', '/api/link/status', '/api/link/revoke'])
const allowedHeaders = ['content-type', 'x-threadmap', 'x-xutu-token']
const minute = 60_000
const idle = 24 * 60 * minute

function reply(res, status, value, type) {
  res.writeHead(status, { 'Content-Type': (type || 'application/json') + '; charset=utf-8' })
  res.end(type ? value : JSON.stringify(value))
  return 'handled'
}
function forbidden(res) {
  return reply(res, 403, { error: '请求来源或格式不正确。' })
}
function expired(res) {
  return reply(res, 401, { error: '连接已失效，请从叙图重新连接本机助手。' })
}
function validPost(req) {
  return (
    req.method === 'POST' &&
    req.headers['x-threadmap'] === '1' &&
    /^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(req.headers['content-type'] || '')
  )
}
async function readDecision(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 1024) return
    chunks.push(chunk)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    return
  }
}

export function createBridge({ now = Date.now } = {}) {
  const grants = new Map()
  const attempts = []
  return async function gate(req, res) {
    const host = '127.0.0.1:' + req.socket.localPort
    const address = req.socket.remoteAddress
    const origin = req.headers.origin
    const path = req.url
    if (req.headers.host !== host || (address !== '127.0.0.1' && address !== '::ffff:127.0.0.1'))
      return forbidden(res)

    const local = 'http://' + host
    const isExtension = extension.test(origin || '')
    const link = path.startsWith('/api/link/')
    const page = path === '/connect' || path === '/connect.js'
    if (!isExtension && origin !== undefined && origin !== local) return forbidden(res)
    if (!isExtension && !link && !page) return 'local'

    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    const time = now()
    for (const [token, request] of grants) if (time >= request.expires) grants.delete(token)

    if (isExtension) {
      if (!actions.has(path) && !pairing.has(path)) return forbidden(res)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Origin', origin)
      if (req.method === 'OPTIONS') {
        const requested = req.headers['access-control-request-headers']
        if (
          req.headers['access-control-request-method'] !== 'POST' ||
          (requested &&
            requested
              .toLowerCase()
              .split(',')
              .some((k) => !allowedHeaders.includes(k.trim())))
        )
          return forbidden(res)
        res.setHeader('Access-Control-Allow-Methods', 'POST')
        res.setHeader('Access-Control-Allow-Headers', allowedHeaders.join(', '))
        if (req.headers['access-control-request-private-network'] === 'true')
          res.setHeader('Access-Control-Allow-Private-Network', 'true')
        res.writeHead(204)
        res.end()
        return 'handled'
      }
      if (!validPost(req)) return forbidden(res)
      if (path === '/api/link/start') {
        while (attempts.length && attempts[0].time <= time - minute) attempts.shift()
        if (
          grants.size >= 128 ||
          attempts.length >= 20 ||
          attempts.filter((a) => a.origin === origin).length >= 5
        )
          return reply(res, 429, { error: '连接请求过于频繁，请稍后再试。' })
        attempts.push({ origin, time })
        const id = randomBytes(16).toString('hex')
        const token = randomBytes(32).toString('base64url')
        const nonce = randomBytes(24).toString('base64url')
        grants.set(token, { id, nonce, origin, state: 'pending', expires: time + 2 * minute })
        return reply(res, 200, { id, token })
      }
      const token = req.headers['x-xutu-token']
      const grant = grants.get(token)
      if (!grant || grant.origin !== origin) return expired(res)
      if (path === '/api/link/revoke') {
        grants.delete(token)
        return reply(res, 200, { ok: true })
      }
      if (path === '/api/link/status') return reply(res, 200, { state: grant.state })
      if (grant.state !== 'approved') return forbidden(res)
      grant.expires = time + idle
      return 'extension'
    }

    // Only the locally served confirmation page can review or grant a pairing.
    if (page && req.method === 'GET') {
      res.setHeader('X-Frame-Options', 'DENY')
      res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
      res.setHeader(
        'Content-Security-Policy',
        "default-src 'none'; connect-src 'self'; script-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      )
      return path === '/connect'
        ? reply(res, 200, html, 'text/html')
        : reply(res, 200, script, 'text/javascript')
    }
    if (
      (path !== '/api/link/review' && path !== '/api/link/decision') ||
      origin !== local ||
      !validPost(req) ||
      (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')
    )
      return forbidden(res)
    const body = await readDecision(req)
    if (!body || typeof body.id !== 'string') return forbidden(res)
    const grant = [...grants.values()].find((g) => g.id === body.id)
    if (!grant || grant.state !== 'pending' || now() >= grant.expires) return expired(res)
    if (path === '/api/link/review')
      return reply(res, 200, {
        extensionId: grant.origin.slice('chrome-extension://'.length),
        nonce: grant.nonce,
      })
    if (body.nonce !== grant.nonce || !['approved', 'denied'].includes(body.state))
      return forbidden(res)
    grant.state = body.state
    grant.expires = now() + (grant.state === 'approved' ? idle : minute)
    return reply(res, 200, { state: grant.state })
  }
}

const html = `<!doctype html>
<html lang="zh-CN"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>连接本机助手 · 叙图</title>
<style>
*{box-sizing:border-box}
:root{font:15px/1.65 system-ui,sans-serif;background:#fafaf9;color:#202427;--panel:#fff;--line:#e1e4e5;--sub:#61686d}
body{min-height:100svh;margin:0;display:grid;place-items:center;padding:20px}
main{width:min(100%,480px);padding:clamp(22px,5vw,36px);background:var(--panel);border:1px solid var(--line);border-radius:16px}
header{display:flex;align-items:center;gap:8px;font-weight:600}
h1{font-size:22px;line-height:1.35;margin:26px 0 14px}
ul{padding-left:19px;margin:0 0 20px}li+li{margin-top:6px}
section{border-top:1px solid var(--line);padding-top:16px}
p{font-size:13px;color:var(--sub);margin:0}
code{display:block;overflow-wrap:anywhere;margin:6px 0;font-size:14px}
footer{display:flex;justify-content:flex-end;gap:10px;margin-top:25px}
button{font:inherit;font-size:14px;cursor:pointer;border:1px solid var(--line);border-radius:8px;background:none;color:inherit;padding:7px 16px}
button:disabled{cursor:default;opacity:.5}
#approve{background:#202427;color:#fff;border-color:#202427}
@media(prefers-color-scheme:dark){
:root{background:#151718;color:#eceeee;--panel:#202325;--line:#414446;--sub:#b2b8bc}
#approve{background:#eceeee;color:#202427;border-color:#eceeee}
}
</style><script defer src="/connect.js"></script></head>
<body><main>
<header><svg width="23" height="23" viewBox="0 0 26 26" aria-hidden="true"><g fill="currentColor">
<path d="M2 3h8v8H2zm0 12h8v8H2zM16 9h8v8h-8z"/><path d="m8 7 11 6-11 6" stroke="currentColor" stroke-width="2" fill="none"/></g></svg>叙图</header>
<h1 id="heading" aria-live="polite">正在核对连接请求…</h1>
<div hidden id="review">
<ul>
<li>列出本机 Codex 项目与会话，读取你勾选的会话内容。</li>
<li>画布可见时自动同步已绑定的问答。选择「发送到 Codex」会在原会话中新增一轮对话，或按你的选择新建原生会话。</li>
<li>在对话块里提问时，将问题与选定的上下文发给 Codex 或你配置的模型接口，可能消耗额度。</li>
</ul>
<section>
<p>请核对 chrome://extensions 中的扩展 ID</p>
<code id="extension"></code>
<p>如果你刚才没有从叙图发起连接，请拒绝。关闭本机助手或连续 24 小时不使用后，授权会失效。</p>
</section>
<footer><button id="deny">拒绝</button><button id="approve">允许连接</button></footer>
</div>
<p role="status" id="note"></p>
</main></body></html>`

const script = `'use strict'
const byId = id => document.getElementById(id)
const id = location.hash.slice(1)
history.replaceState(null, '', '/connect')
async function post(path, data) {
  const response = await fetch('/api/link/' + path, {
    method: 'POST', credentials: 'omit', redirect: 'error', mode: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Threadmap': '1' },
    body: JSON.stringify(data)
  })
  if (!response.ok) throw Error()
  return response.json()
}
function result(title, note) {
  byId('review').hidden = true
  byId('heading').textContent = title
  byId('note').textContent = note
}
function failed() {
  result('连接请求已失效', '请关闭本页，从叙图重新发起连接。')
}
async function init() {
  if (!/^[a-f0-9]{32}$/.test(id)) return failed()
  const { extensionId, nonce } = await post('review', { id })
  byId('extension').textContent = extensionId
  byId('heading').textContent = '允许此扩展连接本机助手？'
  byId('review').hidden = false
  async function decide(event, state) {
    if (!event.isTrusted || byId('approve').disabled) return
    byId('deny').disabled = byId('approve').disabled = true
    try {
      await post('decision', { id, nonce, state })
      result(state === 'approved' ? '已允许连接' : '已拒绝连接', '可关闭本页并返回叙图。')
      setTimeout(() => window.close(), 450)
    } catch { failed() }
  }
  byId('deny').onclick = event => decide(event, 'denied')
  byId('approve').onclick = event => decide(event, 'approved')
}
init().catch(failed)
`
