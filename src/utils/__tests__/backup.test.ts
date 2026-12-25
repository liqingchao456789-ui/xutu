import { describe, expect, it } from 'vitest';
import { decodeBackup, decodeCanvas, encodeBackup, encodeCanvas } from '../backup';
import { resolveContext } from '../inheritance';
import type { WorkspaceData } from '../../types/workspace';

function fixture(): WorkspaceData {
  return {
    nodes: ['root', 'b', 'a', 'solo'].map((id, i) => ({
      id, type: 'chat', position: { x: i * 123.5, y: -50 },
      style: { width: 999 }, selected: true,
      data: { topic: id, brief: '摘要', created: 42, icon: 'book', apiKey: 'secret' },
    })),
    edges: [
      { id: 'e1', source: 'root', target: 'a' },
      { id: 'e2', source: 'a', target: 'b', data: {
        mode: 'selected', label: '引用', messageIds: ['m1'], snapshot: 'secret',
      } },
      { id: 'e3', source: 'root', target: 'b', data: { mode: 'snapshot', snapshot: '保存的内容', label: '' } },
    ],
    conversations: {
      a: { nodeId: 'a', isStreaming: true, messages: [
        { id: 'm1', role: 'assistant', timestamp: 56, triggeredBy: 'gpt', content: '文字',
          images: [{ base64: 'secret', mimeType: 'image/png' }] },
      ] },
    },
  };
}

const envelope = (data: WorkspaceData) => ({ type: 'xutu-project', version: 1, data });

describe('memory backups', () => {
  const copy = {
    text: ' 第一行\n 第二行 ', sourceId: 'outside', sourceMessageId: 'm2',
    sourceTitle: '原会话标题', sourceProject: '归档项目',
  };

  function withMemory() {
    const data = fixture();
    data.nodes[3].data.memory = { ...copy };
    data.edges.push({ id: 'm', source: 'solo', target: 'a' });
    return data;
  }

  function canvas(data: WorkspaceData) {
    const result = structuredClone(data);
    for (const n of result.nodes) {
      n.data.projectId = 'P';
      if (n.id === 'root') n.data.projectRoot = true;
    }
    return result;
  }

  it('retains standalone text, display provenance and valid memory links in both formats', () => {
    const data = withMemory();
    Object.assign(data.nodes[3].data.memory!, { privateData: 'secret' });
    data.nodes.push({ id: 'other', type: 'chat', position: { x: 0, y: 0 },
      data: { topic: '手写记忆', memory: { text: '手写正文' } } });
    data.conversations.other = { nodeId: 'other', messages: [], isStreaming: false };
    data.edges.push(
      { id: 'paused', source: 'solo', target: 'b',
        data: { label: '', mode: 'snapshot', snapshot: '旧副本', enabled: false } },
      { id: 'ref', source: 'other', target: 'a', data: { label: '', mode: 'reference' } },
    );
    const v1 = encodeBackup(data);
    const board = encodeCanvas(canvas(data), ['P']);
    for (const json of [v1, board]) expect(json).not.toMatch(/secret|privateData/);
    for (const restored of [decodeBackup(v1), decodeCanvas(board).data]) {
      const block = restored.nodes[3];
      expect(block.data.memory).toEqual(copy);
      expect(block.data.brief).toBeUndefined();
      expect(restored.conversations.solo.messages).toEqual([]);
      expect(restored.nodes[4].data.memory).toEqual({ text: '手写正文' });
      expect(resolveContext(restored, 'a').sources).toContainEqual({ id: 'solo', mode: 'full', content: copy.text });
      expect(resolveContext(restored, 'a').sources.map(s => s.id)).not.toContain('other');
      expect(resolveContext(restored, 'b').sources.map(s => s.id)).not.toContain('solo');
      restored.edges.find(e => e.id === 'paused')!.data!.enabled = true;
      expect(resolveContext(restored, 'b').sources).toContainEqual({ id: 'solo', mode: 'snapshot', content: '旧副本' });
    }
  });

  function invalid(data: WorkspaceData) {
    expect(() => decodeBackup(envelope(data))).toThrow();
    expect(() => decodeCanvas({ type: 'xutu-canvas', version: 1, data: canvas(data) })).toThrow();
  }

  it('rejects malformed or empty memory data and unsafe provenance IDs in both formats', () => {
    for (const value of [
      null, {}, { text: 2 }, { text: '   ' }, { text: '副本', sourceId: '__proto__' },
      { text: '副本', sourceMessageId: 'invalid id' }, { text: '副本', sourceTitle: 2 },
      { text: '副本', sourceProject: [] },
    ]) {
      const data = withMemory();
      Object.assign(data.nodes[3].data, { memory: value });
      invalid(data);
    }
    const blank = withMemory();
    blank.nodes[3].data.topic = ' ';
    invalid(blank);
    const root = fixture();
    root.nodes[0].data.memory = { ...copy };
    invalid(root);
    const chat = withMemory();
    chat.conversations.solo = { nodeId: 'solo', isStreaming: false,
      messages: [{ id: 'm3', role: 'user', timestamp: 1, content: '历史消息' }] };
    invalid(chat);
  });

  it('rejects incoming or unsupported links even when disabled', () => {
    const incoming = withMemory();
    incoming.edges.push({ id: 'in', source: 'root', target: 'solo',
      data: { label: '', enabled: false, mode: 'reference' } });
    invalid(incoming);
    for (const mode of ['selected', 'summary', 'snapshot'] as const) {
      const data = withMemory();
      data.edges[3].data = { label: '', mode, enabled: false };
      invalid(data);
    }
  });
});

describe('project backup', () => {
  it('retains paused snapshots and selections without reactivating them on restore', () => {
    const data = fixture();
    data.nodes[1].data.localOnly = true;
    data.edges[1].data!.enabled = false;
    data.edges[2].data!.enabled = false;
    const restored = decodeBackup(encodeBackup(data));
    expect(restored.nodes[1].data.localOnly).toBe(true);
    expect(restored.edges[1].data).toMatchObject({ mode: 'selected', messageIds: ['m1'], enabled: false });
    expect(restored.edges[2].data).toMatchObject({ mode: 'snapshot', snapshot: '保存的内容', enabled: false });
    restored.edges[1].data!.enabled = true;
    expect(resolveContext(restored, 'b').sources).toEqual([]);
    restored.nodes[1].data.localOnly = false;
    expect(resolveContext(restored, 'b').sources).toEqual([
      { id: 'a', mode: 'selected', content: '助手：文字' },
    ]);
    restored.edges[2].data!.enabled = true;
    const resumed = decodeBackup(encodeBackup(restored));
    expect(resumed).toEqual(restored);
    expect(resolveContext(resumed, 'b').sources).toContainEqual(
      { id: 'root', mode: 'snapshot', content: '保存的内容' },
    );
  });
  it('rejects cycles hidden by pause switches', () => {
    const data = fixture();
    data.nodes[1].data.localOnly = true;
    data.edges.push({ id: 'back', source: 'b', target: 'a', data: { label: '', enabled: false } });
    expect(() => decodeBackup(envelope(data))).toThrow('循环');
  });
  it('rejects non-boolean switches rather than accidentally activating a paused link', () => {
    const data = fixture();
    Object.assign(data.edges[1].data!, { enabled: 'false' });
    expect(() => decodeBackup(envelope(data))).toThrow('格式');
    data.edges[1].data!.enabled = true;
    Object.assign(data.nodes[1].data, { localOnly: 1 });
    expect(() => decodeBackup(envelope(data))).toThrow('格式');
  });
  it('restores a text-only workspace with stable node order, positions and wire policies', () => {
    const original = fixture();
    const json = encodeBackup(original);
    expect(json).not.toMatch(/secret|isStreaming|"selected":|images/);
    expect(original.edges[1].data?.snapshot).toBe('secret');
    const project = decodeBackup(JSON.parse(json));
    expect(project.nodes.map(n => n.id)).toEqual(['root', 'b', 'a', 'solo']);
    expect(project.nodes[1]).toEqual({
      id: 'b', type: 'chat', position: { x: 123.5, y: -50 }, style: { width: 260, height: 148 },
      data: { topic: 'b', brief: '摘要', created: 42, icon: 'book' },
    });
    expect(project.edges[0]).toMatchObject({
      type: 'topic', sourceHandle: 'right', targetHandle: 'left', data: { mode: 'full' },
    });
    expect(project.edges[1].data?.messageIds).toEqual(['m1']);
    expect(project.edges[2].data?.snapshot).toBe('保存的内容');
    expect(project.conversations.solo.messages).toEqual([]);
    expect(project.conversations.a.isStreaming).toBe(false);
    expect(project.conversations.a.messages[0].triggeredBy).toBe('gpt');
    expect(decodeBackup(encodeBackup(project))).toEqual(project);
  });
  it('rejects unsafe identifiers, mismatched conversation and stale message references', () => {
    const unsafe = fixture();
    unsafe.conversations = JSON.parse('{"__proto__":{"nodeId":"__proto__","messages":[]}}');
    expect(() => decodeBackup(envelope(unsafe))).toThrow('格式');
    for (const key of ['__proto__', 'constructor', 'toString', 'prototype', 'bad"id']) {
      const data = fixture();
      data.nodes[3].id = key;
      expect(() => decodeBackup(envelope(data))).toThrow('格式');
    }
    const data = fixture();
    data.conversations.a.nodeId = 'b';
    expect(() => decodeBackup(envelope(data))).toThrow('不匹配');
    data.conversations.a.nodeId = 'a';
    data.edges[1].data!.messageIds = ['missing'];
    expect(() => decodeBackup(envelope(data))).toThrow('来源');
  });
  it('rejects cycles even in disconnected components and through reference-only edges', () => {
    const data = fixture();
    data.edges = [data.edges[1], { id: 'ref', source: 'b', target: 'a', data: { mode: 'reference', label: '' } }];
    expect(() => decodeBackup(envelope(data))).toThrow('循环');
  });
  it('rejects missing roots and orphaned, duplicate or reversed wires', () => {
    const data = fixture();
    data.nodes.push(data.nodes[0]);
    expect(() => encodeBackup(data)).toThrow('重复');
    data.nodes.pop();
    data.edges.push({ id: 'e4', source: 'root', target: 'a' });
    expect(() => encodeBackup(data)).toThrow('重复');
    data.edges[3].target = 'missing';
    expect(() => encodeBackup(data)).toThrow('不存在');
    data.edges[3].target = 'root';
    expect(() => encodeBackup(data)).toThrow('根节点');
    data.nodes.shift();
    expect(() => encodeBackup(data)).toThrow('缺少');
  });
  it('rejects bad versions and invalid JSON', () => {
    expect(() => decodeBackup('invalid')).toThrow('JSON');
    expect(() => decodeBackup({ ...envelope(fixture()), version: 2 })).toThrow('版本');
  });
});
