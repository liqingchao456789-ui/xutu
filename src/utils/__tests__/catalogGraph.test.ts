import { describe, it, expect, vi, afterEach } from 'vitest'
import { emptyBoard, isRoot, owner } from '../projectGraph'
import {
  mergeCatalog,
  ignoreKey,
  sessionRef,
  projectRef,
  pendingSources,
  type Catalog,
} from '../catalogGraph'
import { decodeCanvas, encodeCanvas } from '../backup'
import { resolveContext } from '../inheritance'
import { flow, loadBoard, readBoard, newSession, emptyProject } from '../../project'
import { reconcile, setNativeMode, sendNative } from '../../nativeThreads'
import { submit } from '../../model'

const projects = [
  { id: 'a', name: '图书馆' },
  { id: 'b', name: '图书馆' },
  { id: 'c', name: '空项目' },
  { id: 'codex-recent', name: '最近' },
]
const row = (id: string, projectId = 'a', updatedAt = 10) => ({
  id,
  projectId,
  projectName: projects.find((p) => p.id === projectId)!.name,
  title: '策划草案',
  updatedAt,
})
const list: Catalog = {
  projects,
  threads: [row('aa'), row('bb', 'b'), row('cc', 'codex-recent')],
  grouping: 'projects',
}
const fresh = () => {
  const seed = emptyProject('Codex')
  seed.nodes[0].data.catalog = { name: 'Codex', placeholder: true }
  return mergeCatalog(seed, list)
}
afterEach(() => {
  vi.unstubAllGlobals()
  loadBoard(emptyBoard())
})
describe('Codex catalog', () => {
  it('creates only metadata and stable links including same-title roots, empty groups and recent', () => {
    const { data, first, initial } = fresh()
    expect(initial).toBe(true)
    expect(data.nodes.filter(isRoot).map(projectRef)).toEqual(['a', 'b', 'codex-recent', 'c'])
    expect(data.nodes).toHaveLength(7)
    expect(data.edges).toHaveLength(3)
    expect(owner(data.nodes[0])).toBe(first)
    for (const e of data.edges) {
      const a = data.nodes.find((n) => n.id === e.source)!,
        b = data.nodes.find((n) => n.id === e.target)!
      expect(owner(a)).toBe(owner(b))
      expect(projectRef(a)).toBe(projectRef(b))
      expect(b.data.catalog?.pending).toBe(true)
      expect(data.conversations[e.target].messages).toEqual([])
    }
    expect(mergeCatalog(data, list).data).toBe(data)
  })
  it('preserves manually edited names, position, paused sync, history and deleted wires', () => {
    const { data } = fresh(),
      node = data.nodes.find((n) => sessionRef(n) === 'aa')!
    node.data.topic = '私人标题'
    node.data.codexSync = 'off'
    node.position = { x: 52, y: 1050 }
    data.conversations[node.id].messages = [
      { id: 'ask', role: 'user', content: '笔记', timestamp: 1 },
    ]
    data.edges = []
    const next = mergeCatalog(data, {
      ...list,
      threads: [{ ...row('aa'), title: '更改后的标题' }, row('new', 'a', 20)],
    })
    expect(next.added).toHaveLength(1)
    const found = next.data.nodes.find((n) => n.id === node.id)!
    expect(found.data.topic).toBe('私人标题')
    expect(found.position).toEqual(node.position)
    expect(found.data.codexSync).toBe('off')
    expect(next.data.conversations[node.id]).toEqual(data.conversations[node.id])
    expect(next.data.edges.map((e) => e.target)).toEqual(next.added)
    expect(next.data.nodes.find((n) => sessionRef(n) === 'bb')?.data.catalog?.missing).toBe(true)
    expect(
      mergeCatalog(next.data, list).data.nodes.find((n) => sessionRef(n) === 'bb')?.data.catalog
        ?.missing,
    ).toBe(false)
  })
  it('respects hidden projects and threads, never enrolls external backups', () => {
    const { data } = mergeCatalog(
      emptyBoard(),
      list,
      new Set([ignoreKey('thread', 'aa'), ignoreKey('project', 'b')]),
    )
    expect(data.nodes.map(sessionRef).filter(Boolean)).toEqual(['cc'])
    const restored = decodeCanvas(encodeCanvas(data, [])).data
    expect(restored.nodes.some((n) => n.data.catalog || n.data.codexSync)).toBe(false)
    const extra = mergeCatalog(restored, list)
    expect(extra.data.nodes.filter((n) => sessionRef(n) === 'cc')).toHaveLength(1)
    expect(extra.data.nodes.find((n) => sessionRef(n) === 'cc')?.data.codexSync).toBeUndefined()
  })
  it('rejects duplicate thread ids and dangling project ids without changing the live board', () => {
    const { data } = fresh()
    expect(() => mergeCatalog(data, { ...list, threads: [row('x'), row('x')] })).toThrow()
    expect(() =>
      mergeCatalog(data, { ...list, threads: [row('x'), { ...row('y'), projectId: 'absent' }] }),
    ).toThrow()
    expect(data.nodes).toHaveLength(7)
  })
  it('adds a new conversation near its root even with hundreds of rows', () => {
    const threads = Array.from({ length: 267 }, (_, i) => row('t' + i, 'a', i))
    const old = mergeCatalog(emptyBoard(), { ...list, threads })
    expect(old.fold.length).toBe(1)
    const next = mergeCatalog(old.data, { ...list, threads: [...threads, row('next', 'a', 500)] })
    expect(next.initial).toBe(false)
    expect(next.fold).toHaveLength(0)
    const n = next.data.nodes.find((n) => sessionRef(n) === 'next')!
    expect(Math.abs(n.position.y - old.data.nodes[0].position.y)).toBeLessThan(600)
    expect(new Set(next.data.nodes.map((n) => JSON.stringify(n.position))).size).toBe(
      next.data.nodes.length,
    )
  })
  it('blocks sending incomplete inherited history and respects pauses, snapshots and references', async () => {
    const { data } = fresh()
    loadBoard(data)
    const old = data.nodes.find((n) => sessionRef(n) === 'aa')!
    const child = newSession([old.id])
    setNativeMode(child, true)
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    const pending = () => pendingSources(flow().nodes, resolveContext(readBoard(), child).sources)
    expect(pending()).toEqual([old.id])
    await expect(submit(child, '继续')).rejects.toThrow('上游')
    await expect(submit(old.id, '继续')).rejects.toThrow('原会话')
    expect(fetch).not.toHaveBeenCalled()
    const edges = flow().edges
    for (const mode of ['snapshot', 'summary', 'reference'] as const) {
      flow().setEdges(
        edges.map((e) => (e.target === child ? { ...e, data: { label: '', mode } } : e)),
      )
      expect(pending()).toEqual([])
    }
    flow().setEdges(edges)
    expect(
      reconcile(old.id, {
        ...row('aa'),
        busy: false,
        projectId: 'legacy',
        messages: [{ role: 'user', content: '示例记录' }],
      }),
    ).toBe(true)
    expect(pending()).toEqual([])
    expect(projectRef(flow().nodes.find((n) => n.id === old.id)!)).toBe('a')
    expect(JSON.stringify(resolveContext(readBoard(), child))).toContain('示例记录')
  })
  it('starts a conversation in the identified project and never duplicates it on discovery', async () => {
    const { data } = fresh()
    loadBoard(data)
    const child = newSession([data.nodes[0].id])
    setNativeMode(child, true)
    const fetch = vi.fn(
      async (_path: string, _opts: RequestInit) =>
        new Response(JSON.stringify({ thread: { ...row('made'), busy: false, messages: [] } })),
    )
    vi.stubGlobal('fetch', fetch)
    await sendNative(child, '示例', new AbortController().signal)
    expect(JSON.parse(String(fetch.mock.calls[0][1].body))).toMatchObject({
      projectId: 'a',
      prompt: expect.stringContaining('示例'),
    })
    expect(
      mergeCatalog(readBoard(), { ...list, threads: [...list.threads, row('made')] }).added,
    ).toEqual([])
  })
})
