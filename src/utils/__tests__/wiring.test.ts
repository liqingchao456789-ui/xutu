import { describe, expect, it } from 'vitest';
import type { TopicEdge, TopicEdgeData } from '../../types/flow';
import type { WorkspaceData } from '../../types/workspace';
import { decodeBackup, encodeBackup } from '../backup';
import { resolveContext } from '../inheritance';
import { reverseWire, spliceSession } from '../wiring';

function wire(source: string, target: string, settings: Partial<TopicEdgeData> = {}): TopicEdge {
  return { id: source + target, source, target, data: { label: '', ...settings } };
}

function graph(...edges: TopicEdge[]): WorkspaceData {
  const ids = ['root', 'a', 'b', 'x', 'y'];
  return {
    nodes: ids.map((id, i) => ({ id, type: 'chat', position: { x: i, y: 0 }, data: { topic: id } })),
    conversations: Object.fromEntries(ids.slice(1).map(nodeId => [nodeId, {
      nodeId, isStreaming: false, messages: [{ id: nodeId, role: 'user', content: '历史 ' + nodeId, timestamp: 0 }],
    }])),
    edges,
  };
}
const sources = (data: WorkspaceData, node: string) => resolveContext(data, node).sources.map(s => s.id);
const restrictions: Partial<TopicEdgeData>[] = [
  { mode: 'reference' }, { mode: 'summary' }, { mode: 'selected', messageIds: ['a'] },
  { mode: 'snapshot', snapshot: '保密' }, { enabled: false }, { mode: 'full', enabled: false },
];

describe('spliceSession', () => {
  it('allows a memory upstream but never reverses into it or inserts it as a session', () => {
    const data = graph(wire('a', 'b'), wire('x', 'y'));
    data.nodes.find(n => n.id === 'a')!.data.memory = { text: '文摘' };
    data.conversations.a.messages = [];
    expect(() => spliceSession(data, 'xy', 'a')).toThrow('记忆块');
    expect(() => reverseWire(data, 'ab')).toThrow('记忆块');
    const result = spliceSession(data, 'ab', 'x');
    expect(sources(result, 'b')).toEqual(['a', 'x']);
    expect(resolveContext(result, 'b').sources[0].content).toBe('文摘');
    data.edges.push(wire('x', 'a'));
    expect(() => spliceSession(data, 'xa', 'b')).toThrow('记忆块');
    expect(() => reverseWire(data, 'xa')).toThrow('记忆块');
  });

  it('inserts a live session, retaining other sources, histories and unique edge IDs', () => {
    const data = graph(wire('root', 'a'), wire('a', 'b'), { ...wire('y', 'x'), id: 'wire-1' });
    const before = structuredClone(data);
    const result = spliceSession(data, 'ab', 'x');
    expect(data).toEqual(before);
    expect(result.nodes).toBe(data.nodes);
    expect(result.conversations).toBe(data.conversations);
    expect(result.edges).toHaveLength(4);
    expect(result.edges.some(e => e.id === 'ab')).toBe(false);
    expect(result.edges[0]).toBe(data.edges[0]);
    expect(sources(result, 'b')).toEqual(['root', 'y', 'a', 'x']);
    expect(sources(decodeBackup(encodeBackup(result)), 'b')).toEqual(sources(result, 'b'));
    expect(spliceSession(data, 'ab', 'x')).toEqual(result);
  });

  it.each([1, 2, 3])('reuses already active legs without duplicate edges (%i)', mask => {
    const legs = [wire('a', 'x', { mode: 'full' }), wire('x', 'b')].filter((_, i) => mask & (1 << i));
    const result = spliceSession(graph(wire('a', 'b'), ...legs), 'ab', 'x');
    expect(result.edges).toHaveLength(2);
    for (const leg of legs) expect(result.edges.find(e => e.id === leg.id)).toBe(leg);
    expect(sources(result, 'b')).toEqual(['a', 'x']);
  });

  it('allows a root source while rejecting a root middle, endpoints and missing sessions', () => {
    const data = graph(wire('root', 'b'));
    expect(sources(spliceSession(data, 'rootb', 'x'), 'b')).toEqual(['root', 'x']);
    for (const id of ['root', 'b', 'missing']) expect(() => spliceSession(data, 'rootb', id)).toThrow();
    expect(() => spliceSession(graph(wire('a', 'b')), 'ab', 'a')).toThrow();
  });

  it.each(restrictions)('never widens a restricted original or reused edge %j', settings => {
    for (const data of [
      graph(wire('a', 'b', settings)),
      graph(wire('a', 'b'), wire('a', 'x', settings)),
      graph(wire('a', 'b'), wire('x', 'b', settings)),
    ]) {
      const before = structuredClone(data);
      expect(() => spliceSession(data, 'ab', 'x')).toThrow(/动态全文/);
      expect(data).toEqual(before);
    }
  });

  it('rejects cycles on either leg, including a path through disabled links', () => {
    for (const other of [wire('x', 'a'), wire('b', 'x', { enabled: false })]) {
      const data = graph(wire('a', 'b'), other);
      expect(() => spliceSession(data, 'ab', 'x')).toThrow(/循环/);
      expect(data.edges).toHaveLength(2);
    }
  });
});

describe('reverseWire', () => {
  it('reverses an active edge in place in the sequence without modifying its input', () => {
    const data = graph(wire('root', 'a'), wire('a', 'b'), wire('y', 'b'));
    const before = structuredClone(data);
    const result = reverseWire(data, 'ab');
    expect(data).toEqual(before);
    expect(result.nodes).toBe(data.nodes);
    expect(result.conversations).toBe(data.conversations);
    expect(result.edges[1]).toMatchObject({ id: 'ab', source: 'b', target: 'a', sourceHandle: 'right', targetHandle: 'left' });
    expect(sources(result, 'b')).toEqual(['y']);
    expect(sources(result, 'a')).toEqual(['root', 'y', 'b']);
  });

  it.each(restrictions)('does not turn restricted links into active sources %j', settings => {
    expect(() => reverseWire(graph(wire('a', 'b', settings)), 'ab')).toThrow(/动态全文/);
  });

  it('blocks reversal into root and alternative paths including reference-only edges', () => {
    expect(() => reverseWire(graph(wire('root', 'a')), 'roota')).toThrow(/项目起点/);
    const data = graph(wire('a', 'b'), wire('a', 'x', { mode: 'reference' }), wire('x', 'b'));
    expect(() => reverseWire(data, 'ab')).toThrow(/循环/);
  });
});

it('preserves a local-only session on either side of an edit', () => {
  for (const id of ['a', 'b', 'x']) {
    const data = graph(wire('a', 'b'));
    data.nodes.find(n => n.id === id)!.data.localOnly = true;
    if (id !== 'x') expect(() => reverseWire(data, 'ab')).toThrow(/暂停/);
    if (id !== 'a') expect(() => spliceSession(data, 'ab', 'x')).toThrow(/暂停/);
  }
});

it('rejects missing or ambiguous wires and dangling endpoints', () => {
  for (const data of [graph(), graph(wire('a', 'b'), wire('a', 'b')), graph({ ...wire('none', 'b'), id: 'ab' })]) {
    expect(() => reverseWire(data, 'ab')).toThrow();
    expect(() => spliceSession(data, 'ab', 'x')).toThrow();
  }
});

describe('cross-project edits', () => {
  function joined(...edges: TopicEdge[]) {
    const data = graph(...edges);
    for (const n of data.nodes) n.data.projectId = ['x', 'y'].includes(n.id) ? 'east' : 'west';
    data.nodes.push({ id: 'eastRoot', type: 'chat', position: { x: 0, y: 1 },
      data: { projectId: 'east', projectRoot: true, topic: '东', brief: '东侧说明' } });
    return data;
  }

  it('allows cross-project insertion and reversal but protects all roots', () => {
    const data = joined(wire('eastRoot', 'x'), wire('a', 'b'));
    const inserted = spliceSession(data, 'ab', 'x');
    expect(sources(inserted, 'b')).toEqual(['a', 'eastRoot', 'x']);
    expect(resolveContext(inserted, 'b').messages[0].content).not.toContain('东侧说明');
    expect(resolveContext(inserted, 'b').messages[1].content).toContain('东侧说明');
    const crossing = inserted.edges.find(e => e.source === 'a')!;
    expect(sources(reverseWire(inserted, crossing.id), 'a')).toEqual(['eastRoot', 'x']);
    expect(() => spliceSession(data, 'ab', 'eastRoot')).toThrow('起点');
    expect(() => reverseWire(data, 'eastRootx')).toThrow('起点');
    expect(() => reverseWire(joined(wire('a', 'eastRoot')), 'aeastRoot')).toThrow('起点');
  });

  it('checks alternate paths across project boundaries even through a disabled edge', () => {
    const data = joined(wire('a', 'b'), wire('a', 'x'), wire('x', 'b', { enabled: false }));
    expect(() => reverseWire(data, 'ab')).toThrow('循环');
    expect(() => spliceSession(data, 'ax', 'b')).toThrow('循环');
  });
});
