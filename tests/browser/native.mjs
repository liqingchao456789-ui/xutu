// Run: node tests/browser/native.mjs [--rpc-only|--sync-only|--cross-only|--projects-only|--ui-only|--hooks-only]
// Local fixture only. No user profile, credentials, live model or real history.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import {
  mkdtemp,
  mkdir,
  writeFile,
  realpath,
  rm,
  readFile,
  copyFile,
  readdir,
} from 'node:fs/promises'
import { join, isAbsolute } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import * as zlib from 'node:zlib'

const cli =
  process.env.XUTU_TEST_CLI ||
  '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
const chromiumPath = process.env.CHROMIUM
const windows = process.platform === 'win32'
const winRoot = process.env.SystemRoot
const original = process.cwd()
if (windows) {
  const { candidatePaths } = await import('../../windows/paths.mjs')
  assert(isAbsolute(cli) && cli.endsWith('.exe') && winRoot)
  assert(candidatePaths({ PATH: process.env.XUTU_TEST_BIN }).includes(cli))
  console.log('PASS find the native Windows CLI in an isolated npm installation')
}
const root = await realpath(await mkdtemp(join(tmpdir(), 'xutu-native19-')))
const cwd = join(root, 'empty-project'),
  home = join(root, 'home'),
  codex = join(root, process.argv[2] === '--hooks-only' ? 'codex 测试 profile' : 'codex'),
  temp = join(root, 'tmp')
const exe = windows ? cli : join(root, 'isolated-codex'),
  log = join(root, 'cli.log')
for (const dir of [cwd, home, codex, temp]) await mkdir(dir)
process.chdir(cwd)
for (const key of Object.keys(process.env)) delete process.env[key]
const hookFixture = process.argv[2] === '--hooks-only'
const delivered = []
const calls = []
const replies = ['fixture-reply-one', 'fixture-reply-two']
const local = createServer(async (req, res) => {
  try {
    const chunks = []
    for await (const b of req) chunks.push(b)
    const raw = Buffer.concat(chunks)
    if (req.method !== 'POST' || req.url.split('?')[0] !== '/v1/responses') {
      res.writeHead(404).end('{}')
      return
    }
    const payload = req.headers['content-encoding'] === 'zstd' ? zlib.zstdDecompressSync(raw) : raw
    const modelRequest = JSON.parse(payload.toString('utf8'))
    console.log('tools', modelRequest.tools?.map((t) => t.name || t.type) ?? [])
    if (hookFixture)
      delivered.push(
        modelRequest.input.filter((item) => JSON.stringify(item).includes('fixture-连线-29')),
      )
    const text = JSON.stringify(modelRequest.input)
    const answer = text.includes('xutu-question-two') ? replies[1] : replies[0]
    calls.push({
      one: text.includes('xutu-question-one'),
      two: text.includes('xutu-question-two'),
      prior: text.includes(replies[0]),
    })
    const id = 'msg-fixture-' + calls.length
    const item = {
      id,
      type: 'message',
      role: 'assistant',
      phase: 'final_answer',
      status: 'completed',
      content: [{ type: 'output_text', text: answer, annotations: [] }],
    }
    const response = {
      id: 'resp-fixture-' + calls.length,
      object: 'response',
      created_at: Math.floor(Date.now() / 1000),
      status: 'completed',
      output: [item],
      usage: { input_tokens: 42, output_tokens: 2, total_tokens: 44 },
    }
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' })
    for (const data of [
      { type: 'response.created', response: { ...response, output: [], status: 'in_progress' } },
      {
        type: 'response.output_item.added',
        item: { ...item, content: [], status: 'in_progress' },
        output_index: 0,
      },
      {
        type: 'response.output_text.delta',
        item_id: id,
        delta: answer,
        content_index: 0,
        output_index: 0,
      },
      { type: 'response.output_item.done', item, output_index: 0 },
      { type: 'response.completed', response },
    ])
      res.write('event: ' + data.type + '\ndata: ' + JSON.stringify(data) + '\n\n')
    res.end()
  } catch (e) {
    console.error('local model failed', e.message)
    res.writeHead(400).end('{}')
  }
})

const quoted = (s) => "'" + s.replaceAll("'", "'\\''") + "'"
async function setup() {
  local.listen(0, '127.0.0.1')
  await once(local, 'listening')
  const base = 'http://127.0.0.1:' + local.address().port
  const proxy = 'http://127.0.0.1:1'
  const env = {
    PATH: windows ? join(winRoot, 'System32') : '/usr/bin:/bin:/usr/sbin:/sbin',
    ...(windows
      ? {
          // PowerShell uses PATHEXT to launch console programs with stdin attached.
          SystemRoot: winRoot,
          PATHEXT: '.COM;.EXE;.BAT;.CMD',
          ComSpec: join(winRoot, 'System32', 'cmd.exe'),
          TEMP: temp,
          TMP: temp,
          LOCALAPPDATA: home,
          APPDATA: home,
        }
      : {}),
    HOME: home,
    USERPROFILE: home,
    CODEX_HOME: codex,
    TMPDIR: temp,
    XDG_CONFIG_HOME: home,
    XDG_DATA_HOME: home,
    XDG_CACHE_HOME: home,
    LANG: 'en_US.UTF-8',
    OPENAI_BASE_URL: base + '/v1',
    HTTP_PROXY: proxy,
    HTTPS_PROXY: proxy,
    ALL_PROXY: proxy,
    NO_PROXY: '127.0.0.1',
    http_proxy: proxy,
    https_proxy: proxy,
    all_proxy: proxy,
    no_proxy: '127.0.0.1',
  }
  Object.assign(process.env, env)
  const config = [
    'model_provider="testing"',
    'model="gpt-5.2"',
    'model_providers.testing.name="Offline fixture"',
    'model_providers.testing.base_url="' + base + '/v1"',
    'model_providers.testing.wire_api="responses"',
    'model_providers.testing.requires_openai_auth=false',
    'model_providers.testing.request_max_retries=0',
    'model_providers.testing.stream_max_retries=0',
    'model_providers.testing.supports_websockets=false',
    'cli_auth_credentials_store="file"',
    'mcp_oauth_credentials_store="file"',
    'check_for_update_on_startup=false',
    'analytics.enabled=false',
    'web_search="disabled"',
    'approval_policy="never"',
    'sandbox_mode="read-only"',
    'mcp_servers={}',
    'project_doc_max_bytes=0',
    'chatgpt_base_url="' + base + '"',
  ]
  // The Windows CI job uses the native executable with a fresh user directory,
  // no login, and only the in-process model configured in this temporary home.
  if (windows) {
    await writeFile(join(codex, 'config.toml'), config.join('\n') + '\n', { flag: 'wx' })
    return
  }
  // Enforce isolation even if the caller replaces its child environment.
  const shell = [
    '#!/bin/sh',
    'set -eu',
    'cd ' + quoted(cwd),
    'exec /usr/bin/env -i ' +
      Object.entries(env)
        .map(([k, v]) => quoted(k + '=' + v))
        .join(' ') +
      ' ' +
      quoted(cli) +
      ' ' +
      config.map((c) => '-c ' + quoted(c)).join(' ') +
      ' "$@" 2>>' +
      quoted(log),
  ]
  await writeFile(exe, shell.join('\n') + '\n', { mode: 0o700 })
}

async function rpcProcess(step, experimental = false) {
  const disable = (
    'goals sleep_tool browser_use_external shell_tool plugins browser_use apps computer_use ' +
    'image_generation hooks memories multi_agent_v2 multi_agent view_image code_mode ' +
    'skill_mcp_dependency_install remote_plugin in_app_browser shell_snapshot'
  )
    .split(' ')
    .filter((name) => !hookFixture || name !== 'hooks')
    .flatMap((name) => ['--disable', name])
  const cp = spawn(exe, ['app-server', '--stdio', ...disable], {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const exit = once(cp, 'close')
  const timer = setTimeout(() => cp.kill('SIGKILL'), 18000)
  const lines = createInterface({ input: cp.stdout })[Symbol.asyncIterator]()
  cp.stdin.on('error', () => {})
  cp.stderr.on('data', () => {})
  let sequence = 0
  function send(packet) {
    cp.stdin.write(JSON.stringify(packet) + '\n')
  }
  async function wait(until) {
    for (;;) {
      const line = await lines.next()
      if (line.done) throw Error('CLI exited prematurely')
      const packet = JSON.parse(line.value)
      if (hookFixture && packet.method === 'hook/completed') {
        const { status, durationMs, entries } = packet.params.run
        console.log(
          'Offline hook:',
          status,
          durationMs,
          entries.map((e) => e.kind),
        )
        if (status !== 'completed')
          console.log(entries.map((e) => e.text.replaceAll(root, '...').slice(0, 180)))
      }
      if (packet.method && packet.id != null)
        throw Error('Unexpected app-server request ' + packet.method)
      if (packet.method === 'error') console.error('TURN error', packet.params.error.message)
      if (until(packet)) return packet
    }
  }
  async function rpc(method, params) {
    const id = ++sequence
    send({ method, params, id })
    const packet = await wait((p) => p.id === id)
    if (packet.error) throw Error(method + ' ' + JSON.stringify(packet.error))
    return packet.result
  }
  try {
    const hello = await rpc('initialize', {
      clientInfo: { name: 'xutu', title: '叙图离线测试', version: '1.9.0' },
      capabilities: experimental ? { experimentalApi: true, requestAttestation: false } : null,
    })
    assert.equal(await realpath(hello.codexHome), codex)
    send({ method: 'initialized', params: {} })
    return await step(rpc, wait)
  } finally {
    clearTimeout(timer)
    cp.stdin.end()
    const stop = setTimeout(() => cp.kill('SIGKILL'), 900)
    await exit
    clearTimeout(stop)
  }
}

const prompts = ['xutu-question-one', 'xutu-question-two']
const expected = prompts.flatMap((content, i) => [
  { role: 'user', content },
  { role: 'assistant', content: replies[i] },
])
async function ask(id, question) {
  return rpcProcess(async (rpc, wait) => {
    const opts = { cwd, approvalPolicy: 'never', sandbox: 'read-only' }
    const { thread } = id
      ? await rpc('thread/resume', { ...opts, threadId: id, excludeTurns: true })
      : await rpc('thread/start', { ...opts, ephemeral: false })
    assert(!thread.ephemeral)
    if (id) assert.equal(id, thread.id)
    const { turn } = await rpc('turn/start', {
      threadId: thread.id,
      input: [{ type: 'text', text: question, text_elements: [] }],
      approvalPolicy: 'never',
      sandboxPolicy: { type: 'readOnly', networkAccess: false },
    })
    const result = await wait((p) => p.method === 'turn/completed' && p.params.turn.id === turn.id)
    assert.equal(result.params.turn.status, 'completed', JSON.stringify(result.params.turn.error))
    console.log(
      'native RPC',
      id ? 'thread/resume' : 'thread/start',
      thread.historyMode,
      thread.modelProvider,
      result.params.turn.status,
    )
    return thread.id
  })
}
async function read(id) {
  return rpcProcess(async (rpc) => {
    const page = await rpc('thread/list', {
      limit: 50,
      sortKey: 'updated_at',
      archived: false,
      currentAccountOnly: true,
      includedThreadIds: [id],
      useStateDbOnly: true,
      sourceKinds: ['cli', 'vscode', 'appServer'],
      modelProviders: [],
    })
    console.log('listed', page.data.length, 'fixture thread(s)')
    const { thread } = await rpc('thread/read', { threadId: id, includeTurns: false })
    assert.equal(thread.id, id)
    const history = await rpc('thread/turns/list', {
      threadId: id,
      limit: 50,
      sortDirection: 'asc',
      itemsView: 'full',
    })
    const messages = []
    for (const t of history.data)
      for (const item of t.items) {
        if (item.type === 'userMessage')
          messages.push({ role: 'user', content: item.content.map((p) => p.text).join('') })
        if (item.type === 'agentMessage') messages.push({ role: 'assistant', content: item.text })
      }
    return messages
  })
}
function validateRequests() {
  assert.deepEqual(calls.splice(0), [
    { one: true, two: false, prior: false },
    { one: true, two: true, prior: true },
  ])
}

async function testRpc() {
  const id = await ask(null, prompts[0])
  assert.deepEqual(await read(id), expected.slice(0, 2))
  assert.equal(await ask(id, prompts[1]), id)
  assert.deepEqual(await read(id), expected)
  validateRequests()
  console.log(
    'PASS live CLI via local SSE: durable thread, continuation, original context and independent read',
  )
}
async function testHooks() {
  const { createNativeContext } = await import('../../native-context.mjs')
  const { syncThread } = await import('../../codex-library.mjs')
  assert.equal(await realpath(process.env.CODEX_HOME), codex)
  const node = windows ? join(home, '桌面 app', 'node.exe') : process.execPath
  if (windows) {
    await mkdir(join(home, '桌面 app'))
    await copyFile(process.execPath, node)
  }
  const ctx = createNativeContext({ home: codex, cli: exe, node })
  const text = 'fixture-连线-29 原生提问的独立背景 🖼️ ' + '上下文🌲'.repeat(3500) + ' 结尾'
  try {
    prompts[1] += ' 这是隔离测试问题。'
    expected[2].content = prompts[1]
    const thread = await ask(null, prompts[0])
    assert.equal(await ctx.run('status'), 'off')
    assert.equal(await ctx.run('install'), 'review')
    assert.equal(await ctx.run('arm', { thread, text }), 'review')
    const meta = await rpcProcess(async (rpc) => {
      const { data } = await rpc('hooks/list', { cwds: [cwd] })
      assert.equal(data[0].hooks.length, 1)
      return data[0].hooks[0]
    }, true)
    // Simulate user review ONLY in the newly created, throwaway fixture.
    // No profile from the workstation or parent shell is accessible here.
    assert.equal(await realpath(meta.sourcePath), join(codex, 'hooks.json'))
    assert.equal(meta.trustStatus, 'untrusted')
    assert.match(meta.command, /xutu-submit-[a-f0-9]{16}\.cjs/)
    assert.equal(meta.eventName, 'userPromptSubmit')
    await writeFile(
      join(codex, 'config.toml'),
      '\n[hooks.state.' +
        JSON.stringify(meta.key) +
        ']\ntrusted_hash=' +
        JSON.stringify(meta.currentHash) +
        '\n',
      { flag: windows ? 'a' : 'wx' },
    )
    assert.equal(await ctx.run('status'), 'ready')
    // Exercise the OS pipe separately from Codex's configured Windows shell.
    const dir = join(codex, 'xutu')
    const file = (await readdir(dir)).find((n) => n.endsWith('.cjs'))
    assert(file)
    assert.equal(await ctx.run('arm', { thread, text }), 'armed')
    assert(ctx.activate(thread))
    const script = spawn(node, [join(dir, file)], {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const exit = once(script, 'close')
    script.stdin.end(
      JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: thread, prompt: 'mock' }),
    )
    let direct = ''
    script.stdout.setEncoding('utf8')
    for await (const chunk of script.stdout) direct += chunk
    assert.equal((await exit)[0], 0)
    assert(JSON.parse(direct).hookSpecificOutput.additionalContext.includes(text))
    console.log('PASS native OS pipe with a Unicode profile path and standalone handler')
    assert.equal(await ctx.run('arm', { thread, text }), 'armed')
    assert(ctx.activate(thread))
    const other = await ask(null, prompts[0])
    assert.notEqual(other, thread)
    assert.equal(await ask(thread, prompts[1]), thread)
    assert.deepEqual(await read(thread), expected)
    assert.deepEqual(
      (await syncThread(exe, { id: thread }, AbortSignal.timeout(24000))).thread.messages,
      expected,
    )
    assert.equal(await ask(thread, 'same-thread-followup'), thread)
    assert.deepEqual(
      delivered.map((items) => items.length),
      [0, 0, 1, 1],
    )
    assert.equal(delivered[2][0].role, 'developer')
    assert(JSON.stringify(delivered[2][0]).includes(text))
    assert.equal(await ctx.run('arm', { thread: other, text }), 'armed')
    assert(ctx.activate(other))
    assert.equal(await ctx.run('remove'), 'off')
    await ask(other, prompts[1])
    assert.deepEqual(delivered.at(-1), [])
    console.log(
      'PASS local Codex hooks/list, opt-in, review, matching original session only, one use, ordinary prompts, history sync and removal',
    )
  } finally {
    ctx.clear()
  }
}
async function testLibrary() {
  const { syncThread, listThreads, readThreads } = await import('../../codex-library.mjs')
  assert.equal(typeof syncThread, 'function', 'syncThread export required')
  const sync = async (options) =>
    (await syncThread(exe, options, AbortSignal.timeout(24000))).thread
  const first = await sync({ prompt: prompts[0] })
  assert(first.id)
  assert.equal(first.busy, false)
  assert.deepEqual(first.messages, expected.slice(0, 2))
  console.log('syncThread created', first.messages.length, 'messages')
  const { id } = first
  const listed = await listThreads(exe, {}, AbortSignal.timeout(24000))
  assert(
    listed.threads.some((t) => t.id === id),
    'new local conversation should be visible in the agent picker',
  )
  assert.deepEqual((await sync({ id })).messages, first.messages)
  const second = await sync({ id, expected: first.messages, prompt: prompts[1] })
  assert.equal(second.id, id)
  assert.equal(second.busy, false)
  assert.deepEqual(second.messages, expected)
  const readAgain = await sync({ id })
  assert.equal(readAgain.id, id)
  assert.deepEqual(readAgain.messages, expected)
  const exported = await readThreads(exe, { ids: [id] }, AbortSignal.timeout(24000))
  assert.deepEqual(exported.threads[0].messages, expected)
  await assert.rejects(
    sync({ id, expected: first.messages, prompt: 'obsolete view must not submit' }),
    (e) => e.status === 409,
  )
  assert.deepEqual((await sync({ id })).messages, expected)
  validateRequests()
  console.log(
    'PASS syncThread: 2 questions, 4 messages, same ID, independent reader, previous answer in follow-up',
  )
}
async function testInterop() {
  const { syncThread, watchThreads } = await import('../../codex-library.mjs')
  const sync = async (options) =>
    (await syncThread(exe, options, AbortSignal.timeout(24000))).thread
  const externalId = await ask(null, prompts[0])
  const imported = await sync({ id: externalId })
  assert.deepEqual(imported.messages, expected.slice(0, 2))
  await sync({ id: externalId, expected: imported.messages, prompt: prompts[1] })
  assert.deepEqual(await read(externalId), expected)
  validateRequests()
  const local = await sync({ prompt: prompts[0] })
  const watch = async () =>
    (await watchThreads(exe, { ids: [local.id] }, AbortSignal.timeout(24000))).threads[0]
  const before = await watch()
  assert.equal(before.id, local.id)
  await delay(1200) // The native timestamp is in whole seconds.
  assert.equal(await ask(local.id, prompts[1]), local.id)
  const after = await watch()
  assert(after.updatedAt > before.updatedAt)
  const current = await sync({ id: local.id })
  assert.deepEqual(current.messages, expected)
  validateRequests()
  console.log(
    'PASS two-way interop: raw native writer → syncThread → raw reader, syncThread → raw writer → watch → syncThread',
  )
}
async function testProject() {
  const { createThreadmapServer } = await import('../../server.mjs')
  const title = '会话画布测试项目'
  const { project } = await rpcProcess(
    (rpc) =>
      rpc('project/create', {
        idempotencyKey: crypto.randomUUID(),
        name: title,
        roots: [{ path: cwd }],
      }),
    true,
  )
  const windowKey = crypto.randomUUID()
  const app = createThreadmapServer({ candidates: [exe], windowKey })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  try {
    const origin = 'http://127.0.0.1:' + app.address().port
    const headers = { 'X-Xutu-Window': windowKey }
    const status = await (await fetch(origin + '/api/status', { headers })).json()
    assert.equal(status.codex, true, 'Expected native CLI with compatible text-only settings')
    const post = async (endpoint, data = {}) => {
      const r = await fetch(origin + '/api/codex/' + endpoint, {
        method: 'POST',
        headers: { ...headers, origin, 'x-threadmap': '1', 'content-type': 'application/json' },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(24000),
      })
      const json = await r.json()
      assert.equal(r.status, 200, endpoint + ' ' + (json.error || ''))
      return json
    }
    const first = await post('catalog')
    assert.equal(first.projects.find((p) => p.id === project.id)?.name, title)
    const made = (await post('turn', { projectId: project.id, prompt: prompts[0] })).thread
    assert.deepEqual(made.messages, expected.slice(0, 2))
    assert.equal(
      (await post('catalog')).threads.find((t) => t.id === made.id)?.projectId,
      project.id,
    )
    assert.equal(await ask(made.id, prompts[1]), made.id)
    assert.deepEqual((await post('sync', { id: made.id })).thread.messages, expected)
  } finally {
    app.close()
    app.closeAllConnections()
  }
  validateRequests()
  console.log(
    'PASS project discovery, first message in an empty project, same thread, upstream context and native reply',
  )
}
async function testUI() {
  const { chromium } = await import('playwright-core')
  const { createThreadmapServer } = await import('../../server.mjs')
  const app = createThreadmapServer({ candidates: [exe] })
  app.listen(0, '127.0.0.1')
  await once(app, 'listening')
  const base = 'http://127.0.0.1:' + app.address().port
  let browser, page
  try {
    const status = await (await fetch(base + '/api/status')).json()
    console.log('isolated CLI detected', status.codex)
    browser = await chromium.launch({
      executablePath: chromiumPath,
      headless: true,
      args: [
        '--disable-background-networking',
        '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1',
      ],
    })
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    await context.route('**/*', (route) =>
      route
        .request()
        .url()
        .startsWith(base + '/')
        ? route.continue()
        : route.abort(),
    )
    page = await context.newPage()
    page.setDefaultTimeout(8000)
    page.on('pageerror', (e) => console.error('browser error', e.message))
    page.on('response', async (r) => {
      if (r.url().includes('/api/') && !r.ok())
        console.error(
          'API failed',
          r.url(),
          r.status(),
          (await r.text().catch(() => '')).slice(0, 220),
        )
    })
    const button = (name) => page.getByRole('button', { name, exact: true })
    const messages = page.locator('.drawer .message')
    await page.goto(base)
    await page.getByTitle('从项目起点新建会话', { exact: true }).click()
    await button('在 Codex 新建并同步').click()
    await page.getByLabel('消息内容', { exact: true }).fill(prompts[0])
    await button('发送到 Codex').click()
    await messages.filter({ hasText: replies[0] }).waitFor({ timeout: 18000 })
    const link = page.locator('.thread-strip a[href^="codex://threads/"]')
    const id = (await link.getAttribute('href')).split('/').at(-1)
    assert(id)
    const first = await read(id)
    assert.equal(first.length, 2)
    assert(first[0].content.includes(prompts[0]))
    assert.equal(first[1].content, replies[0])
    console.log('UI created a persistent thread, read by a separate CLI')
    await delay(1150)
    assert.equal(await ask(id, prompts[1]), id)
    await button('立即同步').click()
    await messages.filter({ hasText: replies[1] }).waitFor({ timeout: 14000 })
    assert.equal(await messages.count(), 4)
    assert.equal(await link.getAttribute('href'), 'codex://threads/' + id)
    assert.deepEqual(await read(id), [...first, ...expected.slice(2)])
    validateRequests()
    console.log(
      'PASS standalone UI → server → real native thread → independent CLI follow-up → same UI block',
    )
  } catch (error) {
    if (page)
      console.error(
        (
          await page
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(-800),
      )
    throw error
  } finally {
    await browser?.close()
    app.close()
    app.closeAllConnections()
  }
}
try {
  await setup()
  const mode = process.argv[2] || '--cross-only'
  if (
    ![
      '--ui-only',
      '--rpc-only',
      '--sync-only',
      '--cross-only',
      '--projects-only',
      '--hooks-only',
    ].includes(mode)
  )
    throw Error('Unknown test mode')
  if (mode === '--hooks-only') await testHooks()
  if (mode === '--ui-only') await testUI()
  if (mode === '--rpc-only') await testRpc()
  if (mode === '--sync-only') await testLibrary()
  if (mode === '--cross-only') await testInterop()
  if (mode === '--projects-only') await testProject()
} catch (e) {
  console.error(e)
  console.log('loopback fixture count', calls.length)
  console.error((await readFile(log, 'utf8').catch(() => '')).slice(-1000))
  process.exitCode = 1
} finally {
  local.close()
  local.closeAllConnections()
  process.chdir(original)
  await delay(950)
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
