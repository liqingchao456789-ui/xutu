import { describe, it, expect } from 'vitest'
import demo from '../../../examples/项目共享示例.json?raw'
import type { WorkspaceData } from '../../types/workspace'
import type { ChatNode, TopicEdge, TopicEdgeData } from '../../types/flow'
import { nativePrompt, referenceDivider } from '../../nativeThreads'
import { loadBoard, flow } from '../../project'
import { decodeCanvas, encodeCanvas, encodeBackup } from '../backup'
import { mergeCatalog, pendingSources } from '../catalogGraph'
import { canWire, resolveContext, upstreamText, desktopSources } from '../inheritance'
import { recentDesktopText } from '../desktopExcerpt'
import {
  appendGraph,
  emptyBoard,
  owner,
  projectRoot,
  singleProject,
  visibleGraph,
  withoutProject,
} from '../projectGraph'
import { splitSession } from '../splitSession'
import { reverseWire, spliceSession } from '../wiring'

function wire(source: string, target: string, opts: Partial<TopicEdgeData> = {}): TopicEdge {
  return { id: source + '-' + target, source, target, data: { label: '', ...opts } }
}
const link = (items: string[] = []) => wire('a', 'b', { projectItems: items })
function fixture(...more: TopicEdge[]): WorkspaceData {
  const nodes: ChatNode[] = []
  const data: WorkspaceData = { nodes, edges: [], conversations: {} }
  for (const p of ['a', 'b', 'c']) {
    const make = (id: string, fields = {}) =>
      nodes.push({
        id,
        type: 'chat',
        position: { x: 90 * nodes.length, y: 0 },
        data: { topic: 'title-' + id, projectId: p, ...fields },
      })
    make(p, { projectRoot: true, brief: 'brief-' + p })
    for (const id of [p + '1', p + '2']) {
      make(id)
      data.edges.push(wire(p, id))
      data.conversations[id] = {
        nodeId: id,
        isStreaming: false,
        messages: (['user', 'assistant'] as const).map((role, i) => ({
          id: id + i,
          timestamp: i,
          role,
          content: role + '-' + id,
        })),
      }
    }
    make(p + '3', {
      memory: { text: 'note-' + p, sourceId: p + '1', sourceTitle: 'private-origin' },
    })
  }
  data.edges.push(wire('a1', 'a2'), ...more)
  return data
}
const ids = (d: WorkspaceData, to = 'b1') => resolveContext(d, to).sources.map((s) => s.id)

describe('Codex submit background', () => {
  it('sends only explicit upstream grants, omitting bare local roots and the target itself', () => {
    const d = fixture(link(['a2', 'a3']))
    d.nodes.find((n) => n.id === 'b')!.data.brief = ''
    const entries = () => desktopSources(d, 'b1')
    expect(entries().map((s) => s.id)).toEqual(['a', 'a2', 'a3'])
    const text = entries()
      .map((s) => s.text)
      .join('\n')
    expect(text).toContain('brief-a')
    expect(text).toContain('assistant-a2')
    expect(text).toContain('note-a')
    expect(text).not.toMatch(/user-a1|user-b1|title-b|private-origin/)
    for (const key of ['b1', 'a2'])
      d.nodes.find((n) => n.id === key)!.data.external = {
        provider: 'codex',
        conversationId: 'same-thread',
      }
    expect(entries().map((s) => s.id)).toEqual(['a', 'a3'])
    d.nodes.find((n) => n.id === 'b1')!.data.localOnly = true
    expect(entries()).toEqual([])
  })
  it('offers an explicit recent excerpt while preserving grants, Unicode and complete fixed sources', () => {
    const d = fixture(
      link(['a2', 'a3']),
      wire('c1', 'b1', { mode: 'selected', messageIds: ['c11'] }),
    )
    d.conversations.a2.messages[0].content = 'oldest' + '🎋<>\n'.repeat(40000)
    const full = desktopSources(d, 'b1')
    const recent = recentDesktopText(full)
    expect(recent).not.toContain('oldest')
    expect(recent).not.toContain('user-c1')
    expect(recent).not.toContain('title-c1')
    for (const included of [
      '最近片段',
      'assistant-a2',
      'assistant-c1',
      'note-a',
      'brief-a',
      'brief-b',
    ])
      expect(recent).toContain(included)
    expect(decodeURIComponent(encodeURIComponent(recent))).toEqual(recent)
    expect(
      new TextEncoder().encode(JSON.stringify(recent).replace(/[<>]/g, '\\u003c')).length,
    ).toBeLessThanOrEqual(47 * 1024)
    expect(full.find((s) => s.id === 'a2')!.text).toContain('oldest')
    d.conversations.c1.messages[1].content = '需完整保留'.repeat(8000)
    expect(recentDesktopText(desktopSources(d, 'b1'))).toBe('')
  })
  it('keeps paused project edges and disconnected memories out of direct delivery', () => {
    const grant = link(['a2', 'a3'])
    const d = fixture(grant)
    grant.data!.enabled = false
    expect(desktopSources(d, 'b1').map((s) => s.id)).toEqual(['b'])
    d.nodes.find((n) => n.id === 'b')!.data.brief = ''
    expect(desktopSources(d, 'b1')).toEqual([])
  })
})

describe('directed project sharing', () => {
  it('keeps the public example importable with one explicitly shared conversation and one memory', () => {
    const d = decodeCanvas(demo).data
    expect(ids(d, 'walk')).toEqual(['city', 'market', 'note', 'guide'])
    expect(ids(d, 'opening')).toEqual(['guide', 'film'])
    expect(upstreamText(d, 'walk')).not.toContain('录音设备预算')
  })
  it('allows distinct project roots only, rejects cycles even through paused links', () => {
    const d = fixture(link(), wire('b', 'c', { enabled: false }))
    expect(canWire(d, 'a', 'c')).toBe(true)
    for (const [from, to] of [
      ['a', 'b'],
      ['b', 'a'],
      ['c', 'a'],
      ['c', 'c'],
      ['a1', 'c'],
      ['a3', 'c'],
      ['a', 'b3'],
    ])
      expect(canWire(d, from, to)).toBe(false)
  })
  it('shares just the upstream name and brief by default, never as system instructions', () => {
    const d = fixture(link())
    const result = resolveContext(d, 'b1')
    expect(ids(d)).toEqual(['a', 'b'])
    expect(result.messages[0].content).toContain('brief-b')
    expect(result.messages[0].content).not.toContain('brief-a')
    expect(result.messages[1].content).toContain('brief-a')
    expect(result.sources[0].projectLink).toBe('a-b')
    expect(upstreamText(d, 'b2')).not.toMatch(/note-a|user-a|title-a\d/)
    expect(upstreamText(d, 'a2')).not.toContain('brief-b')
  })
  it('includes selected live bodies once without the shared chat’s parents or the excerpt’s origin', () => {
    const d = fixture(link(['a2', 'a3']))
    expect(ids(d)).toEqual(['a', 'a2', 'a3', 'b'])
    const prompt = nativePrompt(d, 'b1', 'next')
    for (const text of ['title-a2', 'user-a2', 'assistant-a2', 'note-a', 'brief-a', 'brief-b'])
      expect(prompt).toContain(text)
    expect(prompt).not.toMatch(/a1|private-origin|user-b1|note-b/)
    d.conversations.a2.messages[1].content = 'new-answer'
    d.edges.push(wire('a2', 'b1', { mode: 'selected', messageIds: ['a20'] }))
    expect(upstreamText(d, 'b1').match(/new-answer/g)).toHaveLength(1)
    d.edges.find((e) => e.id === 'a-b')!.data!.enabled = false
    expect(upstreamText(d, 'b1')).toContain('user-a2')
    expect(upstreamText(d, 'b1')).not.toMatch(/new-answer|note-a|brief-a/)
  })
  it('does not relay project grants through another project, including previously attached native references', () => {
    const d = fixture(link(['a2', 'a3']), wire('b', 'c', { projectItems: ['b1'] }))
    const previous = nativePrompt(d, 'b1', 'user-b1')
    expect(previous).toContain('assistant-a2')
    d.conversations.b1.messages[0].content = previous
    d.edges.push(wire('b1', 'c1'))
    const text = nativePrompt(d, 'c1', 'question')
    expect(text).toContain('user-b1')
    expect(text).toContain('brief-b')
    expect(text).not.toMatch(/assistant-a2|brief-a|note-a/)
    expect(d.conversations.b1.messages[0].content).toBe(previous)
    d.conversations.b1.messages[0].content = 'example' + referenceDivider + 'ordinary text'
    expect(upstreamText(d, 'c1')).toContain('ordinary text')
  })
  it('respects local-only, paused, partial, disconnected and missing sources', () => {
    const d = fixture(link(['a2', 'a3', 'c1', 'c3', 'missing', 'b1', 'c']))
    expect(ids(d)).toEqual(['a', 'a2', 'a3', 'b'])
    d.nodes.find((n) => n.id === 'a2')!.data.catalog = { name: 'absent', missing: true }
    expect(ids(d)).toEqual(['a', 'a3', 'b'])
    d.nodes.find((n) => n.id === 'b2')!.data.localOnly = true
    expect(ids(d, 'b2')).toEqual([])
    d.edges.find((e) => e.id === 'b-b1')!.data!.mode = 'summary'
    expect(ids(d)).toEqual(['b'])
    d.edges = d.edges.filter((e) => e.id !== 'b-b1')
    expect(ids(d)).toEqual([])
  })
  it('loads only a chosen pending thread and respects the grant for newly discovered receiving sessions', () => {
    const catalog = {
      grouping: 'projects' as const,
      projects: ['p', 'q'].map((id) => ({ id, name: id })),
      threads: ['p0', 'p1', 'q0'].map((id) => ({
        id,
        title: id,
        projectId: id[0],
        projectName: id[0],
      })),
    }
    const { data } = mergeCatalog(emptyBoard(), catalog)
    const key = (title: string) => data.nodes.find((n) => n.data.topic === title)!.id
    const item = key('p1')
    data.edges.push(wire(key('p'), key('q'), { projectItems: [item] }))
    const next = mergeCatalog(data, {
      ...catalog,
      threads: [
        ...catalog.threads,
        { id: 'q1', title: 'new target', projectId: 'q', projectName: 'q' },
        { id: 'p2', title: 'new private', projectId: 'p', projectName: 'p' },
      ],
    })
    for (const id of [key('q0'), next.data.nodes.find((n) => n.data.topic === 'new target')!.id]) {
      const result = resolveContext(next.data, id)
      expect(pendingSources(next.data.nodes, result.sources)).toEqual([item])
    }
  })

  it('retains choices through collapse, backup, and reimport without aliasing the originals', () => {
    const d = fixture(link(['a2', 'a3']))
    const folded = visibleGraph(d.nodes, d.edges, ['a', 'b', 'c'])
    expect(folded.edges).toHaveLength(1)
    expect(folded.edges[0].data?.proxy).toBe(false)
    const saved = decodeCanvas(encodeCanvas(d, ['a', 'b']))
    expect(ids(saved.data)).toEqual(ids(d))
    const copy = appendGraph(d, saved.data)
    const root = projectRoot(copy.data.nodes, copy.projects.get('b')!)!
    const copied = copy.data.edges.find((e) => e.target === root.id)!
    const keys = copied.data!.projectItems!
    expect(keys).toHaveLength(2)
    for (const key of keys) {
      expect(['a2', 'a3']).not.toContain(key)
      expect(owner(copy.data.nodes.find((n) => n.id === key))).toBe(copy.projects.get('a'))
    }
    expect(encodeBackup(singleProject(d, 'b'))).not.toMatch(/projectItems|note-a|user-a2/)
    expect(ids(withoutProject(d, 'a'))).toEqual(['b'])
  })

  it('refuses malformed grant lists, wrong modes and unrelated item IDs', () => {
    for (const edge of [
      link(['a1', 'a1']),
      link(['a']),
      link(['b1']),
      link(['c3']),
      link(['ghost']),
      wire('a', 'b', { mode: 'summary' }),
      wire('a', 'b', { messageIds: ['a11'] }),
      wire('a', 'b', { snapshot: 'old' }),
      wire('a1', 'b1', { projectItems: ['a1'] }),
    ]) {
      expect(() => encodeCanvas(fixture(edge), [])).toThrow()
    }
  })

  it('clears old grants on direction change and new legs, keeping independently chosen existing grants', () => {
    const d = fixture(link(['a2', 'a3']))
    const reverse = reverseWire(d, 'a-b')
    expect(ids(reverse, 'a1')).toEqual(['b', 'a'])
    expect(ids(reverse)).toEqual(['b'])
    const next = spliceSession(d, 'a-b', 'c')
    expect(ids(next)).toEqual(['c', 'b'])
    expect(ids(next, 'c1')).toEqual(['a', 'c'])
    d.edges.push(wire('a', 'c', { projectItems: ['a1'] }))
    const existing = spliceSession(d, 'a-b', 'c')
    expect(ids(existing, 'c1')).toEqual(['a', 'a1', 'c'])
    expect(() => spliceSession(d, 'a-b', 'c1')).toThrow()
    expect(() => spliceSession(d, 'a1-a2', 'c')).toThrow()
    expect(ids(d)).toEqual(['a', 'a2', 'a3', 'b'])
  })

  it('a split grants only the original card, deletion removes the saved selection', () => {
    const d = fixture(link(['a2', 'a3']))
    const split = splitSession(d, 'a2', [1], ['private tail'])
    expect(upstreamText(split.data, 'b1')).toContain('user-a2')
    expect(upstreamText(split.data, 'b1')).not.toContain('assistant-a2')
    loadBoard(split.data)
    flow().removeNode('a2')
    expect(flow().edges.find((e) => e.id === 'a-b')!.data!.projectItems).toEqual(['a3'])
    loadBoard(emptyBoard())
  })
})
