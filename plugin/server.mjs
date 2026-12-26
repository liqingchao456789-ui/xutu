// Node 22.13+. The two transports expose exactly one bundled UI resource.
// Imported conversations and the user's canvas stay in the widget, outside MCP.
import { once } from 'node:events'
import { realpathSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

const uri = 'ui://xutu/canvas-v1.html'
const mimeType = 'text/html;profile=mcp-app'
const modern = '2026-07-28'
const legacy = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const versions = [modern, ...legacy]
const protocolKey = 'io.modelcontextprotocol/protocolVersion'
const clientCapabilitiesKey = 'io.modelcontextprotocol/clientCapabilities'
const serverInfo = { name: 'xutu', title: '叙图', version: '1.16.0' }
const capabilities = { tools: {}, resources: {} }
const securitySchemes = [{ type: 'noauth' }]
const tool = {
  name: 'open_xutu',
  title: '叙图',
  description:
    '打开叙图的交互画布，整理用户在界面中导入的对话、记忆与连线。工具无需参数，也无法读取或修改宿主的项目和聊天记录。',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  securitySchemes,
  _meta: {
    ui: { resourceUri: uri },
    'openai/ui': { entrypoints: [{ type: 'global' }, { type: 'thread' }] },
    'openai/outputTemplate': uri,
    securitySchemes,
  },
}
const resourceMeta = {
  ui: {
    prefersBorder: false,
    csp: { connectDomains: [], resourceDomains: [], frameDomains: [] },
    permissions: { clipboardWrite: {} },
  },
  'openai/widgetDescription': '用户在画布中查看和组织自己导入的对话，选择需要复用的上下文。',
  'openai/ui': { availableDisplayModes: ['inline', 'fullscreen'], preferredDisplayMode: 'fullscreen' },
}
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const error = (id, code, message, data) => ({ jsonrpc: '2.0', id, error: { code, message, data } })
const maxBytes = 256 * 1024

// The 2026 binding mirrors request metadata in HTTP headers. Never dispatch
// based on an unverified name from a proxy. Older clients omit these headers.
function headersMatch(headers, version, method, params) {
  if (headers['mcp-protocol-version'] !== version || headers['mcp-method'] !== method) return false
  let name = headers['mcp-name']
  const expected =
    method === 'resources/read'
      ? params.uri
      : method === 'tools/call' || method === 'prompts/get'
        ? params.name
        : undefined
  if (name?.startsWith('=?base64?') && name.endsWith('?=')) {
    const payload = name.slice(9, -2)
    name = Buffer.from(payload, 'base64').toString('utf8')
    if (Buffer.from(name, 'utf8').toString('base64') !== payload) return false
  }
  return name === expected
}

function dispatch(message, html, headers) {
  const id = typeof message?.id === 'string' || Number.isSafeInteger(message?.id) ? message.id : null
  if (!isObject(message) || message.jsonrpc !== '2.0') return error(id, -32600, 'Invalid Request')
  const { method, params = {} } = message
  if (typeof method !== 'string') {
    // Legacy clients may answer a request over HTTP. Never send a response to a response.
    if (id !== null && ('result' in message || 'error' in message)) return
    return error(id, -32600, 'Invalid Request')
  }
  if (!('id' in message)) return // one-way notification
  if (id === null) return error(id, -32600, 'Invalid Request')
  if (!isObject(params)) return error(id, -32602, 'Expected object parameters')
  const version = params._meta?.[protocolKey]
  const header = headers?.['mcp-protocol-version']
  if (
    headers &&
    (version !== undefined || header === modern) &&
    !headersMatch(headers, version, method, params)
  )
    return error(id, -32020, 'MCP header mismatch')
  const requested = version ?? header
  if (requested !== undefined && !versions.includes(requested)) {
    return error(id, -32022, 'Unsupported protocol version', { supported: versions, requested })
  }
  const current = version === modern || method === 'server/discover'
  if (current && (version !== modern || !isObject(params._meta?.[clientCapabilitiesKey]))) {
    return error(id, -32602, 'Expected MCP protocol version and client capabilities in _meta')
  }
  const ok = (result) => ({
    jsonrpc: '2.0',
    id,
    result: current ? { resultType: 'complete', ...result } : result,
  })
  // Discovery, listing and resource reads have mandatory cache metadata
  // in the 2026 protocol. Revalidate on every read to pick up new builds.
  const catalog = (result) => ok(current ? { ttlMs: 0, cacheScope: 'private', ...result } : result)
  switch (method) {
    case 'server/discover':
      return catalog({
        supportedVersions: versions,
        capabilities,
        _meta: { 'io.modelcontextprotocol/serverInfo': serverInfo },
      })
    case 'initialize':
      if (typeof params.protocolVersion !== 'string')
        return error(id, -32602, 'Expected protocolVersion')
      return ok({
        protocolVersion: legacy.includes(params.protocolVersion) ? params.protocolVersion : legacy[0],
        capabilities,
        serverInfo,
      })
    case 'ping':
      return ok({})
    case 'tools/list':
      return catalog({ tools: [tool] })
    case 'tools/call': {
      if (params.name !== tool.name) return error(id, -32602, 'Unknown tool')
      const args = params.arguments === undefined ? {} : params.arguments
      if (!isObject(args)) return error(id, -32602, 'Expected object arguments')
      if (Object.keys(args).length) {
        return ok({
          isError: true,
          content: [{ type: 'text', text: 'open_xutu 只接受空对象，请在画布里选择文件。' }],
        })
      }
      return ok({
        content: [
          {
            type: 'text',
            text: '请在叙图画布中选择「导入对话或项目」。若看不到画布，请使用支持 MCP Apps 的客户端或叙图独立版。',
          },
        ],
      })
    }
    case 'resources/list':
      return catalog({
        resources: [{ uri, name: 'xutu-canvas', title: '叙图', mimeType, _meta: resourceMeta }],
      })
    case 'resources/templates/list':
      return catalog({ resourceTemplates: [] })
    case 'resources/read':
      if (params.uri !== uri) return error(id, current ? -32602 : -32002, 'Resource not found')
      return catalog({ contents: [{ uri, mimeType, text: html, _meta: resourceMeta }] })
    default:
      return error(id, -32601, 'Method not found')
  }
}

function processJson(input, html, headers) {
  let message
  try {
    message = JSON.parse(input)
  } catch {
    return error(null, -32700, 'Parse error')
  }
  return dispatch(message, html, headers)
}

export async function serveStdio(html, input = process.stdin, output = process.stdout) {
  const lines = createInterface({ input, crlfDelay: Infinity })
  for await (const line of lines) {
    if (!line.trim()) continue
    const response =
      Buffer.byteLength(line) > maxBytes
        ? error(null, -32600, 'Request too large')
        : processJson(line, html)
    if (response && !output.write(JSON.stringify(response) + '\n')) await once(output, 'drain')
  }
}

// Stateless Streamable HTTP using JSON responses. Bind only to loopback.
export function createHttpServer(html) {
  return createServer({ requestTimeout: 15000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    function send(status, body) {
      if (body) res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.writeHead(status)
      res.end(body && JSON.stringify(body))
    }
    const hosts = ['127.0.0.1', 'localhost'].map((h) => h + ':' + req.socket.localPort)
    if (!hosts.includes(req.headers.host)) return send(403)
    const origin = req.headers.origin
    if (origin !== undefined && !hosts.some((h) => origin === 'http://' + h)) return send(403)
    if (req.url !== '/mcp') return send(404)
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST')
      return send(405)
    }
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || '')) return send(415)
    if (Number(req.headers['content-length']) > maxBytes) return send(413)
    const chunks = []
    let length = 0
    try {
      for await (const chunk of req) {
        length += chunk.length
        if (length > maxBytes) return send(413)
        chunks.push(chunk)
      }
    } catch {
      return send(400)
    }
    const response = processJson(Buffer.concat(chunks).toString('utf8'), html, req.headers)
    if (!response) return send(202)
    const code = response.error?.code
    const status = code === -32601 ? 404 : [-32600, -32700, -32020, -32022].includes(code) ? 400 : 200
    return send(status, response)
  })
}

async function main(args) {
  if (args.length > 1 || (args.length === 1 && !['--http', '--stdio'].includes(args[0])))
    throw Error('用法：node server.mjs [--stdio | --http]')
  const html = await readFile(new URL('widget.html', import.meta.url), 'utf8')
  if (!html.trim()) throw Error('widget.html 为空，请重新构建插件。')
  if (args[0] !== '--http') return serveStdio(html)
  const server = createHttpServer(html)
  server.listen(43128, '127.0.0.1')
  await once(server, 'listening')
  console.error('叙图 MCP 已在本机启动 http://127.0.0.1:43128/mcp')
}

// Node 22.13 predates import.meta.main. Resolve aliases such as /var on macOS.
if (
  import.meta.main ??
  (process.argv[1] && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url)
) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(
      e.code === 'ENOENT' ? '缺少 widget.html，请将构建后的画布与服务文件放在同一目录。' : e.message,
    )
    process.exitCode = 1
  })
}
