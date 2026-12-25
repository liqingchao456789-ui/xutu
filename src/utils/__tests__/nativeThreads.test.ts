import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { agentItems, addSources, bindEmpty, webItems } from '../../sourceBoard'
import { loadBoard, readBoard, emptyProject, chat, flow, newSession } from '../../project'
import { emptyBoard } from '../projectGraph'
import { encodeCanvas, decodeCanvas } from '../backup'
import { addProject, dbState, activeRoot } from '../../storage'
import { splitSession } from '../splitSession'
import { resolveContext } from '../inheritance'
import {
  nativeState,
  nativeMode,
  reconcile,
  refreshThread,
  sendNative,
  setNativeMode,
  nativePrompt,
  separateNative,
} from '../../nativeThreads'

const line = (role: 'assistant' | 'user', content: string) => ({ role, content })
const first = [line('user', '第一问'), line('assistant', '第一答')]
const more = [...first, line('user', '第二问'), line('assistant', '第二答')]
const base = {
  id: 'origin',
  title: '同一段会话',
  projectId: 'codex-a',
  projectName: '设计',
  messages: first,
  busy: false,
  updatedAt: 10,
}
const incoming = { ...base, messages: more, updatedAt: 11 }
const linked = () => addSources(agentItems([base]), '').nodeId
const current = (id: string) => flow().nodes.find((n) => n.id === id)!
const messages = (id: string) => chat().conversations[id].messages
const respond = (result: unknown) => new Response(JSON.stringify(result), { status: 200 })
beforeEach(() => {
  loadBoard(emptyBoard())
  dbState.setState({ projects: [], id: '' })
  addProject(emptyProject('本地', '项目介绍'))
  nativeState.setState({ rows: {} })
})
afterEach(() => vi.unstubAllGlobals())
describe('原会话与画布绑定', () => {
  it('only activates sync for explicitly selected local threads, never a supplied backup', () => {
    const id = linked()
    expect(nativeMode(current(id))).toBe('live')
    const restored = decodeCanvas(encodeCanvas(readBoard(), [])).data
    const copy = restored.nodes.find((n) => n.data.external?.conversationId === 'origin')!
    expect(nativeMode(copy)).toBeUndefined()
    expect(copy.data.external?.conversationId).toBe('origin')
    const local = addSources(agentItems([{ ...base, id: 'copy' }], false), '').nodeId
    expect(nativeMode(current(local))).toBeUndefined()
  })
  it('records the user-confirmed question and excerpted answer on the matching web card once', () => {
    const [item] = webItems([{ title: '网页', conversationId: 'web', text: '手动摘录的回答' }])
    const id = addSources(
      [{ ...item, pairedQuestion: '提问', excerptRole: 'assistant' }],
      '',
    ).nodeId
    const again = addSources([{ ...item, pairedQuestion: '提问', excerptRole: 'assistant' }], '')
    expect(again.skipped).toBe(1)
    expect(messages(id).map((m) => [m.role, m.content])).toEqual([
      ['user', '提问'],
      ['assistant', '手动摘录的回答'],
    ])
  })
  it('binds a blank block without moving it, and rejects overwriting a bound block', () => {
    const id = newSession([activeRoot()])
    const before = readBoard()
    bindEmpty(id, agentItems([base])[0])
    expect(flow().edges).toEqual(before.edges)
    expect(current(id).position).toEqual(before.nodes.find((n) => n.id === id)?.position)
    expect(messages(id)).toHaveLength(2)
    expect(() => bindEmpty(id, webItems([{ title: '网页', conversationId: 'abc' }])[0])).toThrow()
    const web = newSession([activeRoot()])
    setNativeMode(web, true)
    bindEmpty(web, webItems([{ title: '网页', conversationId: 'abc' }])[0])
    expect(current(web).data.external?.provider).toBe('chatgpt')
    expect(nativeMode(current(web))).toBeUndefined()
    expect(messages(web)).toHaveLength(0)
  })
  it('appends once, keeps stable IDs, and transmits changes only over enabled edges', () => {
    const id = linked()
    const old = messages(id)
    const child = newSession([id])
    expect(reconcile(id, incoming)).toBe(true)
    expect(reconcile(id, incoming)).toBe(true)
    expect(messages(id)).toHaveLength(4)
    expect(messages(id).slice(0, 2)).toEqual(old)
    expect(JSON.stringify(resolveContext(readBoard(), child))).toContain('第二答')
    flow().updateNodeData(child, { localOnly: true })
    expect(JSON.stringify(resolveContext(readBoard(), child))).not.toContain('第二答')
    expect(reconcile(id, base)).toBe(false)
    expect(messages(id)).toHaveLength(4)
    expect(nativeState.getState().rows[id].conflict).toBe(true)
  })
  it('does not replay the destination history as a new prompt, and never auto-sends on refresh', async () => {
    const id = linked()
    const requests: { path: string; data: Record<string, unknown> }[] = []
    vi.stubGlobal('fetch', async (path: string, options: RequestInit) => {
      const data = JSON.parse(String(options.body))
      requests.push({ path, data })
      return respond({ thread: path.endsWith('turn') ? incoming : base })
    })
    await refreshThread(id)
    await sendNative(id, '第二问', new AbortController().signal)
    expect(requests[0]).toEqual({ path: '/api/codex/sync', data: { id: base.id } })
    expect(requests[1].data.expected).toEqual(first)
    expect(requests[1].data.prompt).toContain('第二问')
    expect(requests[1].data.prompt).toContain('设计')
    expect(requests[1].data.prompt).not.toContain('第一答')
    expect(messages(id)).toHaveLength(4)
  })
  it('keeps a prior local history only once when starting a persistent native thread', () => {
    const id = newSession([activeRoot()])
    chat().addMessage(id, 'user', '已有的本地文字')
    setNativeMode(id, true)
    expect(nativePrompt(readBoard(), id, '开始')).toContain('已有的本地文字')
    expect(reconcile(id, base, true)).toBe(true)
    expect(reconcile(id, incoming)).toBe(true)
    expect(messages(id)).toHaveLength(5)
    expect(nativePrompt(readBoard(), id, '继续')).not.toContain('已有的本地文字')
    expect(nativeMode(current(id))).toBe('live')
  })
  it('never overwrites divergent local edits, and recovers on a distinct card', async () => {
    const id = linked()
    chat().addMessage(id, 'user', '本地笔记')
    expect(reconcile(id, incoming)).toBe(false)
    vi.stubGlobal('fetch', async () => respond({ thread: incoming }))
    const restored = await separateNative(id)
    expect(restored).not.toBe(id)
    expect(messages(id).at(-1)?.content).toBe('本地笔记')
    expect(current(id).data.external).toBeUndefined()
    expect(nativeMode(current(restored!))).toBe('live')
    expect(messages(restored!)).toHaveLength(4)
  })
  it('ignores late reads after pause or after a local split', async () => {
    const id = linked()
    let finish!: () => void
    vi.stubGlobal(
      'fetch',
      () =>
        new Promise((resolve) => {
          finish = () => resolve(respond({ thread: incoming }))
        }),
    )
    const op = refreshThread(id)
    setNativeMode(id, false)
    finish()
    await op
    expect(messages(id)).toHaveLength(2)
    expect(nativeMode(current(id))).toBeUndefined()
    flow().updateNodeData(id, { codexSync: 'live' })
    const split = splitSession(readBoard(), id, [1], ['后半段'])
    loadBoard(split.data)
    expect(split.ids.map((n) => nativeMode(current(n)))).toEqual([undefined, undefined])
    expect(reconcile(id, incoming)).toBe(false)
    expect(messages(id)).toHaveLength(1)
  })
})
