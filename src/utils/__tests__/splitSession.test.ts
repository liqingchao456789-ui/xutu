import { describe, expect, it } from 'vitest'
import type { WorkspaceData } from '../../types/workspace'
import { decodeBackup, encodeBackup } from '../backup'
import { resolveContext } from '../inheritance'
import { splitSession } from '../splitSession'

function fixture(): WorkspaceData {
  const names = ['root', 'a', 'live', 'paused', 'pick', 'pickOff', 'brief', 'frozen', 'ref']
  return {
    nodes: names.map((id, i) => ({
      id,
      type: 'chat',
      position: { x: Math.min(i, 2) * 360, y: Math.max(0, i - 2) * 202 },
      data: { topic: id, brief: id === 'a' ? '手写要点' : '共同背景', created: 10 },
    })),
    conversations: {
      a: {
        nodeId: 'a',
        isStreaming: false,
        messages: Array.from({ length: 6 }, (_, i) => ({
          id: 'm' + i,
          role: i % 2 ? 'assistant' : 'user',
          timestamp: 50 + i,
          triggeredBy: '测试',
          content: '第' + i + '条消息',
        })),
      },
    },
    edges: [
      { id: 'in', source: 'root', target: 'a', data: { label: '项目说明' } },
      { id: 'out', source: 'a', target: 'live' },
      { id: 'off', source: 'a', target: 'paused', data: { label: '', mode: 'full', enabled: false } },
      {
        id: 'pick',
        source: 'a',
        target: 'pick',
        data: {
          label: '片段',
          mode: 'selected',
          messageIds: ['m5', 'm1', 'm4'],
        },
      },
      {
        id: 'pickOff',
        source: 'a',
        target: 'pickOff',
        data: {
          label: '',
          mode: 'selected',
          messageIds: ['m2', 'm5'],
          enabled: false,
        },
      },
      { id: 'brief', source: 'a', target: 'brief', data: { label: '', mode: 'summary' } },
      {
        id: 'frozen',
        source: 'a',
        target: 'frozen',
        data: { label: '', mode: 'snapshot', snapshot: '旧副本' },
      },
      { id: 'ref', source: 'a', target: 'ref', data: { label: '', mode: 'reference' } },
    ],
  }
}

const text = (data: WorkspaceData, id: string) =>
  resolveContext(data, id)
    .messages.map((m) => m.content)
    .join('\n')

describe('splitSession', () => {
  it('does not split memory blocks, even with stale messages', () => {
    const source = fixture()
    source.nodes[1].data.memory = { text: '独立副本' }
    expect(() => splitSession(source, 'a', [1], ['新段'])).toThrow('记忆块')
  })

  it('redirects memory provenance only for messages that changed session', () => {
    const source = fixture()
    const entries = [
      ['a', 'm1'], ['a', 'm2'], ['a', 'm5'], ['a', 'missing'], ['live', 'm2'], ['a'],
    ]
    for (const [i, [sourceId, sourceMessageId]] of entries.entries()) {
      source.nodes.push({
        id: 'memory' + i, type: 'chat', position: { x: 0, y: 300 * (i + 1) },
        data: {
          topic: '记忆' + i,
          memory: { text: '独立副本', sourceTitle: '原始标题', sourceId, sourceMessageId },
        },
      })
    }
    const original = structuredClone(source)
    const { data, ids } = splitSession(source, 'a', [4, 2], ['末段', '中段'])
    expect(source).toEqual(original)
    const expected = [ids[0], ids[1], ids[2], 'a', 'live', 'a']
    for (const [i, sourceId] of expected.entries()) {
      const node = data.nodes.find((n) => n.id === 'memory' + i)!
      expect(node.data.memory).toEqual({
        text: '独立副本', sourceTitle: '原始标题', sourceId, sourceMessageId: entries[i][1],
      })
      if (i < 3) expect(data.conversations[sourceId].messages.map((m) => m.id)).toContain(entries[i][1])
    }
  })

  it('sorts boundaries with titles and keeps the original session and message records intact', () => {
    const original = fixture()
    const before = structuredClone(original)
    const cuts = [4, 2]
    const { data, ids } = splitSession(original, 'a', cuts, ['末段', ' 中段 '])
    expect(original).toEqual(before)
    expect(cuts).toEqual([4, 2])
    expect(ids[0]).toBe('a')
    expect(new Set(ids).size).toBe(3)
    expect(new Set(data.edges.map((e) => e.id)).size).toBe(data.edges.length)
    expect(ids.map((id) => data.nodes.find((n) => n.id === id)?.data.topic)).toEqual([
      'a',
      '中段',
      '末段',
    ])
    expect(ids.map((id) => data.conversations[id].messages.length)).toEqual([2, 2, 2])
    expect(ids.flatMap((id) => data.conversations[id].messages)).toEqual(before.conversations.a.messages)
    expect(data.edges.find((e) => e.id === 'in')).toEqual(before.edges[0])
    expect(data.nodes.slice(0, before.nodes.length)).toEqual(before.nodes)
    expect(data.nodes.find((n) => n.id === ids[1])?.data.brief).toBeUndefined()
    expect(data.edges.find((e) => e.id === 'out')?.source).toBe(ids[2])
    expect(resolveContext(data, 'live').sources.map((s) => s.id)).toEqual(['root', ...ids])
    const merged = text(data, 'live')
    expect(merged.match(/第\d条消息/g)).toEqual(before.conversations.a.messages.map((m) => m.content))
    expect(merged).toContain('共同背景')
    expect(text(data, ids[1])).not.toContain('第4条消息')
    expect(text(data, ids[0])).not.toContain('第2条消息')
  })

  it('spreads selections across owners without granting adjacent messages or upstream history', () => {
    const { data, ids } = splitSession(fixture(), 'a', [2, 4], ['中段', '末段'])
    const links = data.edges.filter((e) => e.target === 'pick')
    expect(links.map((e) => [e.source, e.data?.messageIds])).toEqual([
      ['a', ['m1']],
      [ids[2], ['m5', 'm4']],
    ])
    expect(links.every((e) => e.data?.mode === 'selected' && e.data.label === '片段')).toBe(true)
    expect(text(data, 'pick').match(/第\d条消息/g)).toEqual(['第1条消息', '第4条消息', '第5条消息'])
    expect(text(data, 'pick')).not.toMatch(/共同背景|手写要点|末段/)
    const restored = decodeBackup(encodeBackup(data))
    for (const target of ['live', 'paused', 'pick', 'pickOff', 'brief', 'frozen', 'ref']) {
      expect(resolveContext(restored, target)).toEqual(resolveContext(data, target))
    }
  })

  it('retains all paused outputs across backup and resumes only their previous grants', () => {
    const split = splitSession(fixture(), 'a', [2, 4], ['中段', '末段'])
    const data = decodeBackup(encodeBackup(split.data))
    const outputs = data.edges.filter((e) => e.target === 'paused' || e.target === 'pickOff')
    expect(outputs.map((e) => e.source)).toEqual([split.ids[2], split.ids[1], split.ids[2]])
    expect(outputs.every((e) => e.data?.enabled === false)).toBe(true)
    for (const target of ['paused', 'pickOff']) expect(resolveContext(data, target).sources).toEqual([])
    for (const e of outputs) e.data!.enabled = true
    expect(text(data, 'paused').match(/第\d条消息/g)).toHaveLength(6)
    expect(text(data, 'pickOff').match(/第\d条消息/g)).toEqual(['第2条消息', '第5条消息'])
  })

  it('leaves summary, snapshot and reference on the first block and preserves its isolation', () => {
    const original = fixture()
    original.nodes[1].data.localOnly = true
    const { data, ids } = splitSession(original, 'a', [1, 5], ['中段', '末段'])
    for (const target of ['brief', 'frozen', 'ref']) {
      expect(resolveContext(data, target)).toEqual(resolveContext(original, target))
      expect(data.edges.find((e) => e.target === target)?.source).toBe('a')
    }
    expect(resolveContext(data, 'live').sources.map((s) => s.id)).toEqual(ids)
    expect(text(data, 'live')).not.toContain('共同背景')
    expect(text(data, 'live').match(/第\d条消息/g)).toHaveLength(6)
  })

  it('avoids overlapping existing cards and leaves a clear corridor for a retained wire', () => {
    const original = fixture()
    const { data, ids } = splitSession(original, 'a', [2, 3, 4], ['二', '三', '四'])
    const cards = ids.map((id) => data.nodes.find((n) => n.id === id)!)
    for (const [i, n] of cards.entries()) {
      if (i) expect(n.position.x).toBeGreaterThan(cards[i - 1].position.x + 260)
      for (const other of data.nodes.filter((o) => o.id !== n.id)) {
        expect(
          Math.abs(n.position.x - other.position.x) >= 260 ||
            Math.abs(n.position.y - other.position.y) >= 148,
        ).toBe(true)
      }
    }
    original.nodes.slice(2).forEach((n) => {
      n.position.x = 2000
    })
    original.nodes.find((n) => n.id === 'ref')!.position.y = 0
    const beside = splitSession(original, 'a', [2], ['二'])
    expect(beside.data.nodes.at(-1)!.position.y).toBeGreaterThan(74)
  })

  it('rejects invalid selections, roots and empty or malformed splits without partial edits', () => {
    const source = fixture()
    const original = structuredClone(source)
    for (const cuts of [[], [0], [-1], [6], [2, 2], [0.5], [NaN], [Infinity]]) {
      expect(() =>
        splitSession(
          source,
          'a',
          cuts,
          cuts.map(() => '标题'),
        ),
      ).toThrow()
    }
    expect(() => splitSession(source, 'root', [1], ['不能拆分'])).toThrow('起点')
    expect(() => splitSession(source, 'missing', [1], ['找不到'])).toThrow('找不到')
    expect(() => splitSession(source, 'a', [1], [])).toThrow()
    expect(() => splitSession(source, 'a', [1], ['   '])).toThrow('标题')
    expect(source).toEqual(original)
    source.edges[3].data!.messageIds = ['不存在']
    expect(() => splitSession(source, 'a', [1], ['末段'])).toThrow('指定消息')
  })
})

it('keeps all split segments in their source project while retaining cross-project outputs', () => {
  const original = fixture()
  for (const n of original.nodes) n.data.projectId = n.id === 'live' ? 'target' : 'source'
  original.nodes[0].id = 'sourceRoot'
  original.nodes[0].data.projectRoot = true
  original.edges[0].source = 'sourceRoot'
  expect(() => splitSession(original, 'sourceRoot', [1], ['新段'])).toThrow('起点')
  const { data, ids } = splitSession(original, 'a', [1, 3], ['中段', '末段'])
  for (const id of ids) {
    const segment = data.nodes.find(n => n.id === id)!
    expect(segment.data.projectId).toBe('source')
    expect(segment.data.projectRoot).not.toBe(true)
  }
  const ctx = resolveContext(data, 'live')
  expect(ctx.sources.map(s => s.id)).toEqual(['sourceRoot', ...ids])
  expect(ctx.messages[0].content).not.toContain('共同背景')
  expect(ctx.messages[1].content).toContain('共同背景')
  expect(resolveContext(data, ids[2]).messages[0].content).toContain('共同背景')
})
