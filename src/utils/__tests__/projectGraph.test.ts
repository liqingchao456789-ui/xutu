import { describe, expect, it } from 'vitest'
import type { WorkspaceData } from '../../types/workspace'
import { decodeBackup, decodeCanvas, encodeBackup, encodeCanvas } from '../backup'
import { resolveContext } from '../inheritance'
import {
  appendGraph,
  bounds,
  emptyBoard,
  isRoot,
  owner,
  projectRoot,
  singleProject,
  visibleGraph,
  withoutProject,
} from '../projectGraph'

// Intentionally reuse every ID across two independently authored v1 files.
function legacy(name: string): WorkspaceData {
  return {
    nodes: ['root', 'a', 'b'].map((id, i) => ({
      id,
      type: 'chat',
      position: { x: i * 360 - 50, y: i * 12 },
      data: { topic: name + id, brief: name + '说明', apiKey: '不应导出' },
    })),
    edges: [
      { id: 'first', source: 'root', target: 'a', type: 'topic' },
      {
        id: 'pick',
        source: 'a',
        target: 'b',
        type: 'topic',
        data: { label: '', mode: 'selected', messageIds: ['reply'] },
      },
    ],
    conversations: {
      a: {
        nodeId: 'a',
        isStreaming: false,
        messages: [
          { id: 'query', role: 'user', content: name + '问题', timestamp: 1 },
          { id: 'reply', role: 'assistant', content: name + '回复', timestamp: 2 },
        ],
      },
      b: {
        nodeId: 'b',
        isStreaming: false,
        messages: [{ id: 'follow', role: 'user', content: name + '追问', timestamp: 3 }],
      },
    },
  }
}

function mixed() {
  const first = appendGraph(emptyBoard(), legacy('甲'), 'p').data
  const data = appendGraph(first, legacy('乙'), 'q').data
  const [qRoot, qSource, qDest] = data.nodes.filter((n) => owner(n) === 'q').map((n) => n.id)
  data.edges.push(
    {
      id: 'shared',
      source: 'a',
      target: qDest,
      targetHandle: 'left',
      data: { label: '', mode: 'selected', messageIds: ['reply'] },
    },
    {
      id: 'paused',
      source: qSource,
      target: 'b',
      targetHandle: 'left',
      data: { label: '', mode: 'full', enabled: false },
    },
    {
      id: 'frozen',
      source: 'root',
      target: qSource,
      targetHandle: 'left',
      data: { label: '', mode: 'snapshot', snapshot: '跨项目副本' },
    },
  )
  return { data, qRoot, qSource, qDest }
}

function checkIds(data: WorkspaceData) {
  const nodeIds = new Set(data.nodes.map((n) => n.id))
  expect(nodeIds.size).toBe(data.nodes.length)
  expect(new Set(data.edges.map((e) => e.id)).size).toBe(data.edges.length)
  const messages = Object.values(data.conversations).flatMap((c) => c.messages.map((m) => m.id))
  expect(new Set(messages).size).toBe(messages.length)
  for (const [id, c] of Object.entries(data.conversations)) {
    expect(c.nodeId).toBe(id)
    expect(nodeIds.has(id)).toBe(true)
  }
  for (const e of data.edges) {
    expect(nodeIds.has(e.source) && nodeIds.has(e.target)).toBe(true)
    if (e.data?.mode !== 'selected') continue
    const selected = data.conversations[e.source].messages.filter((m) =>
      e.data?.messageIds?.includes(m.id),
    )
    expect(selected.map((m) => m.content)).toEqual([expect.stringMatching(/回复$/)])
  }
}

describe('combining independent project graphs', () => {
  it('remaps IDs and selection ownership when the project, chat, edge and message IDs all collide', () => {
    const first = appendGraph(emptyBoard(), legacy('甲'), 'p').data
    const incoming = legacy('乙')
    const original = structuredClone([first, incoming])
    const { data, projects } = appendGraph(first, incoming, 'p')
    const copy = projects.get('p')!
    expect(copy).toBeTruthy()
    expect(copy).not.toBe('p')
    expect([first, incoming]).toEqual(original)
    expect(data.nodes.slice(0, 3)).toEqual(first.nodes)
    expect(projectRoot(data.nodes, copy)?.data.topic).toBe('乙root')
    expect(projectRoot(data.nodes, 'p')?.data.topic).toBe('甲root')
    expect(data.nodes.filter(isRoot)).toHaveLength(2)
    checkIds(data)
    const added = data.nodes.filter((n) => owner(n) === copy)
    expect(bounds(added).top).toBeGreaterThan(bounds(first.nodes).bottom)
    expect(added[1].position.x - added[0].position.x).toBe(360)
    expect(added[1].position.y - added[0].position.y).toBe(12)
    const prompt = JSON.stringify(resolveContext(data, added[2].id).messages)
    expect(prompt).toContain('乙回复')
    expect(prompt).not.toMatch(/甲|乙问题/)
  })

  it('places an import at the chosen point only if the entire group fits', () => {
    const first = appendGraph(emptyBoard(), legacy('甲'), 'p').data
    const point = { x: 2000, y: -1000 }
    const at = (p: typeof point) => bounds(appendGraph(first, legacy('乙'), 'q', p).data.nodes.slice(3))
    const box = at(point)
    expect((box.left + box.right) / 2).toBe(point.x)
    expect((box.top + box.bottom) / 2).toBe(point.y)
    expect(at(first.nodes[1].position).top).toBeGreaterThan(bounds(first.nodes).bottom)
  })

  it('appends a whole second canvas without linking its selections to the first copy', () => {
    const { data } = mixed()
    const saved = decodeCanvas(encodeCanvas(data, ['q']))
    const copy = appendGraph(data, saved.data)
    checkIds(copy.data)
    expect(copy.projects.size).toBe(2)
    const moved = saved.folded.map((id) => copy.projects.get(id)!)
    expect(moved[0]).not.toBe('q')
    const q = copy.data.nodes.filter((n) => owner(n) === moved[0])
    const incoming = copy.data.edges.filter((e) => e.target === q[2].id)
    expect(incoming).toHaveLength(2)
    const originalIds = new Set(data.nodes.map((n) => n.id))
    expect(incoming.every((e) => !originalIds.has(e.source))).toBe(true)
    expect(() => encodeCanvas(copy.data, moved)).not.toThrow()
  })
})

describe('projection and deletion', () => {
  it('folds one or both endpoints, retaining edge IDs and real settings without editing the graph', () => {
    const { data, qRoot, qDest } = mixed()
    const original = structuredClone(data)
    const context = resolveContext(data, qDest)
    const folded = visibleGraph(data.nodes, data.edges, ['q'])
    expect(folded.nodes.map((n) => n.id)).toEqual(['root', 'a', 'b', qRoot])
    expect(folded.edges.find((e) => e.id === 'shared')).toMatchObject({
      source: 'a',
      target: qRoot,
      targetHandle: 'folded',
      data: { mode: 'selected', messageIds: ['reply'], cross: true, proxy: true },
    })
    expect(folded.edges.find((e) => e.id === 'paused')).toMatchObject({
      source: qRoot,
      target: 'b',
      targetHandle: 'left',
      data: { enabled: false, proxy: true },
    })
    const both = visibleGraph(data.nodes, data.edges, ['p', 'q'])
    expect(both.nodes.map((n) => n.id)).toEqual(['root', qRoot])
    expect(both.edges.map((e) => e.id)).toEqual(['shared', 'paused', 'frozen'])
    expect(both.edges.map((e) => e.data?.bundled)).toEqual([3, -1, -1])
    expect(data.edges.every((e) => e.data?.bundled === undefined)).toBe(true)
    expect(
      both.edges.every((e) => [e.source, e.target].every((id) => id === 'root' || id === qRoot)),
    ).toBe(true)
    const open = visibleGraph(data.nodes, data.edges, [])
    expect(open.edges.find((e) => e.id === 'shared')).toMatchObject({
      target: qDest,
      data: { proxy: false },
    })
    expect(data).toEqual(original)
    expect(resolveContext(data, qDest)).toEqual(context)
  })

  it.each(['p', 'q'])(
    'removes %s, all incident wires and stored messages, preserving the other project',
    (id) => {
      const { data } = mixed()
      const retained = id === 'p' ? 'q' : 'p'
      const remaining = withoutProject(data, id)
      expect(remaining.nodes).toHaveLength(3)
      expect(remaining.nodes.every((n) => owner(n) === retained)).toBe(true)
      expect(remaining.edges).toHaveLength(2)
      expect(Object.keys(remaining.conversations)).toHaveLength(2)
      expect(encodeCanvas(remaining, [id])).not.toMatch(/跨项目副本|shared|paused|frozen/)
      expect(withoutProject(remaining, retained)).toEqual(emptyBoard())
      expect(data.nodes).toHaveLength(6)
      expect(data.edges).toHaveLength(7)
      checkIds(remaining)
    },
  )
})

describe('standalone and whole-canvas backups', () => {
  it('rejects an accidental multi-project export through the single-project writer', () => {
    const { data } = mixed()
    expect(() => encodeBackup(data)).toThrow()
  })

  it.each(['p', 'q'])('limits a single %s backup to its own nodes, conversations and wires', (id) => {
    const { data } = mixed()
    const original = structuredClone(data)
    const json = encodeBackup(singleProject(data, id))
    expect(json).not.toMatch(/projectRoot|projectId|不应导出|跨项目副本|shared|paused|frozen/)
    expect(json).not.toContain(id === 'p' ? '乙' : '甲')
    const restored = decodeBackup(json)
    expect(restored.nodes.filter(isRoot).map((n) => n.id)).toEqual(['root'])
    expect(restored.nodes.map(owner)).toEqual(['', '', ''])
    expect(restored.edges.some((e) => e.source === 'root')).toBe(true)
    expect(restored.edges).toHaveLength(2)
    checkIds(restored)
    expect(data).toEqual(original)
    expect(() => singleProject(data, 'unknown')).toThrow()
    expect(() => decodeCanvas(json)).toThrow()
  })

  it('round-trips real cross-project endpoints, snapshots, switches and valid folded project IDs only', () => {
    const { data, qDest } = mixed()
    const json = encodeCanvas(data, ['q', 'deleted'])
    expect(json).not.toMatch(/不应导出|deleted|proxy|isStreaming/)
    const restored = decodeCanvas(json)
    expect(restored.folded).toEqual(['q'])
    checkIds(restored.data)
    expect(restored.data.edges.find((e) => e.id === 'shared')?.target).toBe(qDest)
    expect(restored.data.edges.find((e) => e.id === 'frozen')?.data?.snapshot).toBe('跨项目副本')
    expect(restored.data.edges.find((e) => e.id === 'paused')?.data?.enabled).toBe(false)
    expect(resolveContext(restored.data, qDest)).toEqual(resolveContext(data, qDest))
    expect(decodeCanvas(encodeCanvas(restored.data, restored.folded))).toEqual(restored)
    expect(() => decodeBackup(json)).toThrow()
  })

  it('rejects invalid canvas membership, missing and duplicate roots, stale folds and unsafe IDs', () => {
    const invalid = (edit: (data: WorkspaceData) => void) => {
      const { data } = mixed()
      edit(data)
      expect(() => decodeCanvas({ type: 'xutu-canvas', version: 1, data })).toThrow()
    }
    invalid((d) => {
      delete d.nodes[1].data.projectId
    })
    invalid((d) => {
      d.nodes[1].data.projectId = 'unknown'
    })
    invalid((d) => {
      d.nodes[1].data.projectRoot = true
    })
    invalid((d) => {
      d.nodes[0].data.projectRoot = false
    })
    invalid((d) => {
      d.nodes[3].data.projectRoot = false
    })
    invalid((d) => {
      d.nodes.forEach((n) => {
        n.data.projectId = '__proto__'
      })
    })
    expect(() =>
      decodeCanvas({ type: 'xutu-canvas', version: 1, data: mixed().data, folded: ['unknown'] }),
    ).toThrow()
    expect(() => decodeCanvas('not JSON')).toThrow()
    expect(() => encodeCanvas(emptyBoard(), [])).toThrow()
  })

  it('rejects cross-project selection leaks, duplicate message IDs, cycles and links into a second root', () => {
    const { data, qRoot, qSource, qDest } = mixed()
    const check = (edit: (copy: WorkspaceData) => void) => {
      const copy = structuredClone(data)
      edit(copy)
      expect(() => encodeCanvas(copy, [])).toThrow()
    }
    check((d) => {
      d.edges.find((e) => e.id === 'shared')!.data!.messageIds = [
        d.conversations[qSource].messages[1].id,
      ]
    })
    check((d) => {
      d.conversations[qSource].messages[0].id = 'query'
    })
    check((d) => {
      d.edges.push({ id: 'loop', source: qDest, target: 'a', data: { enabled: false, label: '' } })
    })
    check((d) => {
      d.edges.push({ id: 'incoming', source: 'b', target: qRoot })
    })
    check((d) => {
      d.edges.push({ id: 'dangling', source: 'unknown', target: qDest })
    })
  })
})
