import { describe, expect, it } from 'vitest';
import type { ChatMessage } from '../../types/chat';
import type { TopicEdge, TopicEdgeData } from '../../types/flow';
import type { WorkspaceData } from '../../types/workspace';
import { canWire, isTransmitting, resolveContext, snapshotSource } from '../inheritance';

function wire(source: string, target: string, opts: Partial<TopicEdgeData> = {}): TopicEdge {
  return { id: source + '-' + target, source, target, data: { label: '', ...opts } };
}

function fixture(...edges: TopicEdge[]): WorkspaceData {
  const ids = ['root', 'a', 'b', 'c', 'd', 'empty', 'unused'];
  return {
    nodes: ids.map((id, i) => ({
      id, type: 'chat', position: { x: i, y: 0 },
      data: { topic: id === 'root' ? '项目名称' : '标题 ' + id, brief: id + ' 的说明' },
    })),
    conversations: Object.fromEntries(['a', 'b', 'c', 'd', 'unused'].map(nodeId => ({
      nodeId,
      messages: (['system', 'user', 'assistant', 'user', 'assistant'] as const).map(
        (role, i): ChatMessage => ({
          id: nodeId + i, role, timestamp: i, content: i === 4 ? '  ' : nodeId + '-消息' + i,
        }),
      ),
      isStreaming: false,
    })).map(c => [c.nodeId, c])),
    edges,
  };
}

function prompt(data: WorkspaceData, id: string) {
  return resolveContext(data, id).messages.map(m => m.content).join('\n');
}

describe('canWire', () => {
  it('includes paused wires and locally isolated chats in structural checks', () => {
    const data = fixture(wire('a', 'b', { enabled: false }), wire('b', 'c'));
    data.nodes.find(n => n.id === 'c')!.data.localOnly = true;
    expect(canWire(data, 'a', 'b')).toBe(false);
    expect(canWire(data, 'c', 'a')).toBe(false);
    expect(canWire(data, 'd', 'c')).toBe(true);
  });

  it('rejects unsafe connections, including cycles through visual-only links', () => {
    const data = fixture(wire('root', 'a'), wire('a', 'b', { mode: 'reference' }), wire('b', 'c'));
    expect(canWire(data, 'c', 'a')).toBe(false);
    expect(canWire(data, 'b', 'a')).toBe(false);
    expect(canWire(data, 'a', 'b')).toBe(false);
    expect(canWire(data, 'a', 'a')).toBe(false);
    expect(canWire(data, 'unused', 'root')).toBe(false);
    expect(canWire(data, 'a', 'missing')).toBe(false);
    expect(canWire(data, 'missing', 'a')).toBe(false);
    expect(canWire(data, 'a', 'c')).toBe(true);
    expect(canWire(data, 'root', 'b')).toBe(true);
  });
});

describe('resolveContext', () => {
  it('excludes a paused wire from both prompts and highlighting, then resumes live reads', () => {
    const data = fixture(wire('root', 'a'), wire('a', 'b', { enabled: false }), wire('b', 'c'));
    const paused = data.edges[1];
    const b = data.nodes.find(n => n.id === 'b')!;
    expect(isTransmitting(paused, b)).toBe(false);
    expect(isTransmitting(wire('a', 'b'), undefined)).toBe(false);
    expect(isTransmitting(wire('a', 'b', { enabled: true, mode: 'reference' }), b)).toBe(false);
    expect(resolveContext(data, 'c').edgeIds).toEqual(['b-c']);
    expect(prompt(data, 'c')).not.toMatch(/root 的说明|a-消息/);
    expect(snapshotSource(data, 'c')).not.toMatch(/root 的说明|a-消息/);
    data.conversations.a.messages[1].content = '暂停期间补充';
    paused.data!.enabled = true;
    expect(isTransmitting(paused, b)).toBe(true);
    expect(resolveContext(data, 'c').edgeIds).toEqual(['root-a', 'a-b', 'b-c']);
    expect(prompt(data, 'c')).toContain('暂停期间补充');
  });

  it('isolates a node from all inputs without muting its own history or downstream access', () => {
    const data = fixture(
      wire('root', 'a'), wire('a', 'b'), wire('c', 'b', {mode: 'snapshot', snapshot: '上游快照'}),
      wire('unused', 'b', {enabled: false}), wire('b', 'd'),
    );
    const b = data.nodes.find(n => n.id === 'b')!;
    const before = resolveContext(data, 'd');
    b.data.localOnly = true;
    expect(isTransmitting(data.edges[1], b)).toBe(false);
    const self = resolveContext(data, 'b');
    expect(self.sources).toEqual([]);
    expect(self.edgeIds).toEqual([]);
    expect(self.messages[1].content).toBe('b-消息1');
    expect(resolveContext(data, 'd').sources.map(s => s.id)).toEqual(['b']);
    expect(resolveContext(data, 'd').edgeIds).toEqual(['b-d']);
    for (const text of [prompt(data, 'b'), prompt(data, 'd'), snapshotSource(data, 'b')]) {
      expect(text).toContain('b-消息2');
      expect(text).not.toMatch(/root 的说明|a-消息|上游快照|unused/);
    }
    b.data.localOnly = false;
    expect(resolveContext(data, 'd')).toEqual(before);
    expect(prompt(data, 'd')).toContain('上游快照');
    expect(prompt(data, 'd')).not.toContain('unused');
  });

  it('holds a disabled full path closed while another branch still grants selected messages', () => {
    const data = fixture(
      wire('root', 'a'), wire('a', 'b', {mode: 'selected', messageIds: ['a2']}),
      wire('a', 'c', {enabled: false}), wire('b', 'd'), wire('c', 'd'),
    );
    const ctx = resolveContext(data, 'd');
    expect(ctx.edgeIds).not.toContain('a-c');
    expect(ctx.sources[0].mode).toBe('selected');
    expect(prompt(data, 'd')).toContain('a-消息2');
    expect(prompt(data, 'd')).not.toMatch(/a-消息1|root 的说明/);
    data.edges[2].data!.enabled = true;
    expect(prompt(data, 'd')).toContain('root 的说明');
  });

  it('walks the live graph in upstream-first order once per ancestor regardless of edge order', () => {
    const data = fixture(
      wire('c', 'd'), wire('a', 'b'), wire('a', 'c'), wire('b', 'd'), wire('root', 'a'),
      wire('unused', 'd', { mode: 'reference' }),
    );
    const result = resolveContext(data, 'd');
    expect(result.sources.map(s => s.id)).toEqual(['root', 'a', 'b', 'c']);
    expect(result.edgeIds).toEqual(['root-a', 'a-b', 'a-c', 'b-d', 'c-d']);
    expect(result.messages.map(m => m.role)).toEqual(['system', 'user', 'user', 'assistant', 'user']);
    expect(result.messages[0].content).toContain('root 的说明');
    expect(result.messages[1].content).toContain('项目名称');
    expect(result.messages[1].content).not.toContain('root 的说明');
    expect(result.messages[1].content).not.toContain('d-消息');
    expect(result.messages[1].content).toContain('标题 c');
    expect(prompt(data, 'd').match(/a-消息1/g)).toHaveLength(1);
    expect(prompt(data, 'd')).not.toMatch(/消息0|unused/);
    expect(result.messages.at(-1)).toEqual({ role: 'user', content: 'd-消息3' });
    data.edges.reverse();
    expect(resolveContext(data, 'd')).toEqual(result);
    const long = '后续消息'.repeat(1000);
    data.conversations.a.messages[3].content = long;
    expect(prompt(data, 'd')).toContain(long);
    data.edges = data.edges.filter(w => w.source !== 'a');
    expect(prompt(data, 'd')).not.toContain(long);
    expect(prompt(data, 'd')).not.toContain('root 的说明');
  });

  it('keeps empty sources selectable and does not invent a user prompt', () => {
    const data = fixture(wire('empty', 'a'));
    expect(resolveContext(data, 'a').sources).toEqual([{ id: 'empty', mode: 'full', content: '' }]);
    expect(resolveContext(data, 'empty').messages.map(m => m.role)).toEqual(['system']);
    expect(resolveContext(data, 'missing')).toEqual({ sources: [], edgeIds: [], messages: [] });
  });

  it('unions selections in transcript order and does not traverse behind partial links', () => {
    const data = fixture(
      wire('root', 'a'), wire('a', 'b', { mode: 'selected', messageIds: ['a3', 'a0'] }),
      wire('a', 'c', { mode: 'selected', messageIds: ['a1', 'a3'] }), wire('b', 'd'), wire('c', 'd'),
    );
    const ctx = resolveContext(data, 'd');
    expect(ctx.sources[0]).toEqual({ id: 'a', mode: 'selected', content: '用户：a-消息1\n\n用户：a-消息3' });
    expect(ctx.edgeIds).not.toContain('root-a');
    expect(prompt(data, 'd')).not.toMatch(/a-消息2|项目名称|root 的说明/);
    data.edges.push(wire('a', 'd'));
    expect(resolveContext(data, 'd').sources.map(s => s.mode)).toEqual(['full', 'full', 'full', 'full']);
    expect(prompt(data, 'd')).toContain('a-消息2');
    expect(prompt(data, 'd')).toContain('root 的说明');
  });

  it('honors missing selections and manual summaries without broadening access', () => {
    const data = fixture(
      wire('root', 'a'), wire('a', 'b', { mode: 'summary' }),
      wire('c', 'b', { mode: 'selected', messageIds: ['gone'] }),
    );
    expect(prompt(data, 'b')).toContain('a 的说明');
    expect(prompt(data, 'b')).not.toMatch(/a-消息|c-消息|root 的说明/);
    expect(resolveContext(data, 'b').messages[0].content).not.toContain('a 的说明');
    data.nodes[1].data.brief = '';
    expect(prompt(data, 'b')).not.toMatch(/a-消息|a 的说明/);
  });

  it.each(['selected', 'summary'] as const)('keeps auto-titles private in %s prompts and later snapshots', mode => {
    const data = fixture(wire('a', 'b', { mode, messageIds: ['a2'] }), wire('b', 'c'));
    const secret = '不应共享的第一条提问';
    data.conversations.a.messages[1].content = secret;
    data.nodes[1].data.topic = secret;
    for (const text of [prompt(data, 'b'), prompt(data, 'c'), snapshotSource(data, 'b')]) {
      expect(text).not.toContain(secret);
      expect(text).toContain(mode === 'selected' ? 'a-消息2' : 'a 的说明');
    }
    expect(resolveContext(data, 'b').sources[0]).not.toHaveProperty('modes');
  });

  it('reports distinct partial grants together while a full path takes precedence', () => {
    const data = fixture(
      wire('a', 'b', { mode: 'snapshot', snapshot: '已冻结内容' }),
      wire('a', 'c', { mode: 'summary' }),
      wire('a', 'd', { mode: 'selected', messageIds: ['a2'] }),
      wire('b', 'd'), wire('c', 'd'),
    );
    const result = resolveContext(data, 'd');
    expect(result.sources[0]).toMatchObject({
      id: 'a', mode: 'selected', modes: ['selected', 'summary', 'snapshot'],
    });
    const text = prompt(data, 'd');
    expect(text).toContain('a-消息2');
    expect(text).toContain('a 的说明');
    expect(text).toContain('已冻结内容');
    expect(text).not.toMatch(/标题 a|a-消息1/);
    data.edges.reverse();
    expect(resolveContext(data, 'd')).toEqual(result);
    data.edges.push(wire('a', 'empty'), wire('empty', 'd'));
    const full = resolveContext(data, 'd').sources[0];
    expect(full.mode).toBe('full');
    expect(full).not.toHaveProperty('modes');
    expect(prompt(data, 'd')).toContain('标题 a');
    expect(prompt(data, 'd')).not.toContain('已冻结内容');
  });

  it('uses only frozen text on a snapshot edge after edits, renaming, or rewiring', () => {
    const data = fixture(wire('root', 'a'), wire('a', 'b'));
    const snapshot = snapshotSource(data, 'b');
    expect(snapshot).toContain('root 的说明');
    expect(snapshot).toContain('a-消息2');
    expect(snapshot).toContain('b-消息3');
    data.edges = [wire('b', 'd', { mode: 'snapshot', snapshot })];
    data.nodes[2].data.topic = '后来改名';
    data.conversations.b.messages[1].content = '后来补充';
    const ctx = resolveContext(data, 'd');
    expect(ctx.sources).toEqual([{ id: 'b', mode: 'snapshot', content: snapshot }]);
    expect(prompt(data, 'd')).toContain('标题 b');
    expect(prompt(data, 'd')).not.toContain('后来');
    expect(ctx.messages[0].content).not.toContain('root 的说明');
    expect(snapshotSource(data, 'missing')).toBe('');
  });

  it('handles a deep chain without recursion', () => {
    const data = fixture();
    let previous = 'root';
    for (let i = 0; i < 12_000; i++) {
      const id = 'block' + i;
      data.nodes.push({ id, type: 'chat', position: { x: 0, y: 0 }, data: { topic: id } });
      data.edges.push(wire(previous, id));
      previous = id;
    }
    expect(canWire(data, previous, 'block0')).toBe(false);
    expect(resolveContext(data, previous).sources).toHaveLength(12_000);
  });
});

describe('multiple projects on one canvas', () => {
  function projects(...edges: TopicEdge[]) {
    const data = fixture(...edges);
    for (const node of data.nodes) {
      node.data.projectId = ['a', 'b'].includes(node.id) ? 'P' : 'Q';
    }
    data.nodes[0].id = 'originP';
    Object.assign(data.nodes[0].data, { projectRoot: true, projectId: 'P', topic: '甲项目', brief: '甲方指令' });
    data.nodes.push(
      { id: 'originQ', type: 'chat', position: { x: 0, y: 1 },
        data: { projectId: 'Q', projectRoot: true, topic: '乙项目', brief: '乙方指令' } },
      { id: 'originX', type: 'chat', position: { x: 0, y: 2 },
        data: { projectId: 'X', projectRoot: true, topic: '无关项目', brief: '未连接的指令' } },
    );
    return data;
  }

  it('promotes only the connected destination project brief and quotes foreign roots once', () => {
    const data = projects(wire('originP', 'a'), wire('a', 'b'), wire('originQ', 'c'),
      wire('b', 'd'), wire('a', 'c'), wire('c', 'd'));
    const ctx = resolveContext(data, 'd');
    expect(ctx.sources.map(s => s.id)).toEqual(['originP', 'originQ', 'a', 'b', 'c']);
    expect(ctx.messages[0].content).toContain('乙方指令');
    expect(ctx.messages[0].content).not.toContain('甲方指令');
    expect(ctx.messages[1].content).toContain('甲方指令');
    expect(ctx.messages[1].content).not.toContain('乙方指令');
    for (const text of [prompt(data, 'd'), snapshotSource(data, 'd')]) {
      expect(text.match(/甲方指令/g)).toHaveLength(1);
      expect(text.match(/乙方指令/g)).toHaveLength(1);
      expect(text.match(/a-消息1/g)).toHaveLength(1);
      expect(text).not.toMatch(/无关项目|未连接的指令|unused/);
    }
    expect(resolveContext(data, 'b').messages[0].content).toContain('甲方指令');
    expect(prompt(data, 'b')).not.toMatch(/乙项目|乙方指令/);
    data.edges.find(e => e.id === 'originQ-c')!.data!.enabled = false;
    expect(prompt(data, 'd')).not.toMatch(/乙项目|乙方指令/);
    expect(resolveContext(data, 'd').messages[0].content).not.toContain('甲方指令');
    expect(prompt(data, 'd')).toContain('甲方指令');
  });

  it('quotes an independent memory once across branches without following provenance or stale inputs', () => {
    const data = projects(wire('originP', 'a'), wire('a', 'b'), wire('b', 'c'),
      wire('b', 'empty'), wire('empty', 'd'), wire('c', 'd'));
    const block = data.nodes.find(n => n.id === 'b')!;
    block.data.topic = '手写标题';
    block.data.memory = { text: '独立摘录', sourceId: 'a', sourceMessageId: 'a1',
      sourceTitle: '原会话', sourceProject: '原项目' };
    expect(canWire(data, 'b', 'd')).toBe(true);
    expect(canWire(data, 'unused', 'b')).toBe(false);
    expect(isTransmitting(wire('a', 'b'), block)).toBe(false);
    expect(resolveContext(data, 'b')).toEqual({ sources: [], messages: [], edgeIds: [] });
    const ctx = resolveContext(data, 'd');
    expect(ctx.sources.filter(s => s.id === 'b')).toEqual([{ id: 'b', mode: 'full', content: '独立摘录' }]);
    expect(ctx.edgeIds.sort()).toEqual(['b-c', 'b-empty', 'c-d', 'empty-d']);
    expect(ctx.messages[0].content).not.toMatch(/手写标题|独立摘录/);
    expect(snapshotSource(data, 'b')).toBe('【手写标题】\n独立摘录');
    for (const text of [prompt(data, 'd'), snapshotSource(data, 'd')]) {
      expect(text.match(/手写标题/g)).toHaveLength(1);
      expect(text.match(/独立摘录/g)).toHaveLength(1);
      expect(text).not.toMatch(/甲项目|甲方指令|乙项目|原项目|原会话|b 的说明|[ab]-消息/);
    }
  });

  it('keeps frozen memory labels and text independent of live edits, pause and reference links', () => {
    const data = fixture(wire('empty', 'a'), wire('empty', 'b', { mode: 'reference' }),
      wire('empty', 'c', { mode: 'full', enabled: false }));
    const block = data.nodes.find(n => n.id === 'empty')!;
    block.data.topic = '旧标题';
    block.data.memory = { text: '旧正文' };
    const snapshot = snapshotSource(data, 'empty');
    data.edges.push(wire('empty', 'd', { mode: 'snapshot', snapshot }));
    block.data.topic = '新标题';
    block.data.memory.text = '新正文';
    expect(prompt(data, 'a')).toMatch(/新标题.*新正文/);
    expect(prompt(data, 'a')).not.toMatch(/旧标题|旧正文/);
    expect(prompt(data, 'd')).toMatch(/旧标题.*旧正文/);
    expect(prompt(data, 'd')).not.toMatch(/新标题|新正文/);
    for (const id of ['b', 'c']) expect(resolveContext(data, id).sources).toEqual([]);
    data.edges[2].data!.enabled = true;
    expect(prompt(data, 'c')).toMatch(/新标题.*新正文/);
  });

  it('ignores unsupported memory grants even if stale messages and a brief still exist', () => {
    const data = fixture(wire('a', 'b', { mode: 'summary' }),
      wire('a', 'c', { mode: 'selected', messageIds: ['a1'] }));
    data.nodes.find(n => n.id === 'a')!.data.memory = { text: '只读记忆' };
    for (const id of ['b', 'c']) {
      expect(resolveContext(data, id).edgeIds).toEqual([]);
      expect(prompt(data, id)).not.toMatch(/只读记忆|a 的说明|a-消息/);
    }
  });

  it('enforces partial, paused and local-only boundaries across projects', () => {
    const data = projects(wire('originP', 'a'), wire('a', 'c', { mode: 'selected', messageIds: ['a2'] }),
      wire('a', 'd', { enabled: false }), wire('originP', 'd', { mode: 'reference' }), wire('c', 'd'));
    expect(prompt(data, 'd')).toContain('a-消息2');
    expect(prompt(data, 'd')).not.toMatch(/a-消息1|甲方指令|乙方指令|甲项目|乙项目/);
    expect(resolveContext(data, 'd').edgeIds).toEqual(['a-c', 'c-d']);
    data.nodes.find(n => n.id === 'c')!.data.localOnly = true;
    expect(resolveContext(data, 'd').edgeIds).toEqual(['c-d']);
    expect(prompt(data, 'd')).not.toContain('a-消息2');
    expect(prompt(data, 'd')).toContain('c-消息1');
    expect(canWire(data, 'd', 'a')).toBe(false);
    expect(canWire(data, 'b', 'd')).toBe(true);
  });

  it('freezes root text without reading newer instructions or elevating a frozen copy', () => {
    const data = projects();
    const frozen = snapshotSource(data, 'originP');
    expect(frozen).toContain('甲项目');
    expect(frozen).toContain('甲方指令');
    data.nodes[0].data.brief = '新指令';
    data.edges.push(wire('originP', 'a', { mode: 'snapshot', snapshot: frozen }), wire('a', 'c'));
    for (const target of ['a', 'c']) {
      expect(resolveContext(data, target).messages[0].content).not.toMatch(/甲方指令|新指令/);
      expect(prompt(data, target)).toContain('甲方指令');
      expect(prompt(data, target)).not.toContain('新指令');
    }
  });

  it('forbids any project root as a target and ignores invalid old links to it', () => {
    const data = projects(wire('b', 'originQ'), wire('originQ', 'd'));
    for (const root of data.nodes.filter(n => n.data.projectRoot)) {
      expect(canWire(data, 'a', root.id)).toBe(false);
      expect(isTransmitting(wire('a', root.id), root)).toBe(false);
      expect(canWire(data, root.id, 'c')).toBe(true);
    }
    expect(prompt(data, 'd')).not.toContain('b-消息');
    expect(resolveContext(data, 'd').edgeIds).toEqual(['originQ-d']);
  });
});
