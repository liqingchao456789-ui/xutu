import { create } from 'zustand'
import { extension } from './host'

const origin = 'http://127.0.0.1:43130'
type Chrome = {
  storage: {
    session: {
      get(key: string): Promise<Record<string, string>>
      set(data: Record<string, string>): Promise<void>
      remove(key: string): Promise<void>
    }
  }
  tabs: { create(opts: { url: string }): Promise<unknown> }
}
const browser = () => (globalThis as typeof globalThis & { chrome?: Chrome }).chrome
const key = 'xutu.helper.session.19'
let token = ''
type Link = { online: boolean; busy: boolean; codex: boolean; error: string }
export const assistantLink = create<Link>(() => ({
  online: !extension,
  busy: false,
  codex: false,
  error: '',
}))
const update = assistantLink.setState
const unavailable =
  '无法连接本机助手。请先在扩展目录双击「启动叙图助手.command」，保留终端窗口，然后重试。'

async function clear() {
  token = ''
  update({ online: false, codex: false })
  await browser()
    ?.storage?.session?.remove(key)
    .catch(() => {})
}

async function request<T>(
  path: string,
  auth: string,
  data: unknown = {},
  signal?: AbortSignal,
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', 'X-Threadmap': '1' }
  if (auth) headers['X-Xutu-Token'] = auth
  let response
  try {
    response = await fetch((extension ? origin : '') + path, {
      method: 'POST',
      headers,
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      body: JSON.stringify(data),
      signal,
    })
  } catch (e) {
    if (signal?.aborted) throw e
    if (extension && auth && token === auth) update({ online: false, error: unavailable })
    throw Error(extension ? unavailable : '无法连接叙图本机服务。')
  }
  if (
    extension &&
    (response.status === 401 || (response.status === 403 && path !== '/api/codex/turn'))
  ) {
    if (auth && token === auth) await clear()
    throw Error('授权已失效，请重新连接本机助手。')
  }
  const result = await response.json().catch(() => null)
  if (!response.ok || !result) throw Error(result?.error || '本机服务未返回有效数据。')
  return result
}

async function check(secret: string) {
  const result = await request<{ name: string; codex: boolean; threadSync: boolean }>(
    '/api/bridge/status',
    secret,
    {},
    AbortSignal.timeout(7000),
  )
  if (result.name !== 'xutu') throw Error(unavailable)
  if (!result.threadSync)
    throw Error('助手版本过旧，请先停止旧助手，再运行新版「启动叙图助手.command」。')
  token = secret
  update({ online: true, error: '', codex: result.codex })
}
export async function restoreAssistant() {
  if (!extension || !browser()?.storage?.session) return
  const saved = await browser()
    ?.storage.session.get(key)
    .catch(() => undefined)
  if (!saved?.[key] || assistantLink.getState().busy) return
  update({ busy: true })
  try {
    await check(saved[key])
  } catch {
    await clear()
  } finally {
    update({ busy: false })
  }
}
export async function connectAssistant() {
  if (!extension || assistantLink.getState().busy) return
  update({ busy: true, error: '' })
  try {
    const session = await request<{ id: string; token: string }>(
      '/api/link/start',
      '',
      {},
      AbortSignal.timeout(5500),
    )
    if (!/^[a-f0-9]{32}$/.test(session.id) || !session.token || !browser()) throw Error(unavailable)
    await browser()!.tabs.create({ url: origin + '/connect#' + session.id })
    const deadline = Date.now() + 120000
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 850))
      const { state } = await request<{ state: string }>(
        '/api/link/status',
        session.token,
        {},
        AbortSignal.timeout(6000),
      )
      if (state === 'denied') throw Error('已取消授权。')
      if (state === 'approved') {
        await check(session.token)
        await browser()
          ?.storage.session.set({ [key]: session.token })
          .catch(() => {})
        return
      }
    }
    throw Error('等待授权超时，请重试。')
  } catch (e) {
    update({ error: e instanceof Error && e.name === 'Error' ? e.message : unavailable })
  } finally {
    update({ busy: false })
  }
}
export async function disconnectAssistant() {
  if (!token || assistantLink.getState().busy) return
  update({ busy: true, error: '' })
  try {
    await request('/api/link/revoke', token, {}, AbortSignal.timeout(5000))
  } catch {
    update({ error: '本页已断开，未能确认助手端状态。可以关闭助手终端撤销授权。' })
  } finally {
    await clear()
    update({ busy: false })
  }
}
export function assistantRequest<T>(
  path:
    | '/api/codex/list'
    | '/api/codex/catalog'
    | '/api/codex/read'
    | '/api/chat'
    | '/api/codex/watch'
    | '/api/codex/sync'
    | '/api/codex/turn',
  data: unknown,
  signal?: AbortSignal,
) {
  if (extension && (!token || !assistantLink.getState().online)) throw Error('请先连接本机助手。')
  return request<T>(path, token, data, signal)
}
