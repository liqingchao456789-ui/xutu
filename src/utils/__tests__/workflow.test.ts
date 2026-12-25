import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  addChats, arrange, chat, connect, emptyProject, example, flow,
  loadBoard, newSession, readBoard, size,
} from '../../project';
import { decodeBackup, encodeBackup } from '../backup';
import { parseChats } from '../importChats';
import { resolveContext, snapshotSource } from '../inheritance';
import { searchNodes } from '../canvasSearch';
import type { Config } from '../../model';

const config: Config = {
  provider: 'compatible', model: 'test-model', apiKey: 'test-only-key', endpoint: 'https://example.invalid/v1',
};
const storage = new Map<string, string>();
const request = vi.fn<typeof fetch>();
let model: typeof import('../../model');

beforeAll(async () => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
  });
  vi.stubGlobal('fetch', request);
  request.mockResolvedValueOnce(Response.json({ name: 'threadmap', codex: false }));
  // model.ts checks the local server at module initialization.
  model = await import('../../model');
});

afterAll(() => vi.unstubAllGlobals());

beforeEach(() => {
  request.mockReset().mockImplementation(async () => Response.json({ content: '模型回信' }));
  storage.clear();
  model.setConfig({ ...config, provider: 'notes', apiKey: '' });
  loadBoard(emptyProject('工作项目', '项目约束：只用中文'));
});

function lastBody() {
  const [url, options] = request.mock.calls.at(-1)!;
  expect(url).toBe('/api/chat');
  expect(options?.method).toBe('POST');
  expect(new Headers(options?.headers).get('X-Threadmap')).toBe('1');
  return JSON.parse(String(options?.body)) as Config & {
    messages: Array<{ role: string; content: string }>;
  };
}

function find(query: string) {
  const { nodes, conversations } = readBoard();
  return searchNodes(query, nodes.map(n => ({ id: n.id, topic: n.data.topic })), conversations);
}

describe('conversation map workflows', () => {
  it('reflows the example without losing sessions, overlapping cards or changing upstream content', () => {
    loadBoard(example());
    const merged = newSession(['plan', 'local']);
    const initial = resolveContext(readBoard(), merged);
    expect(initial.sources.map(s => s.id)).toEqual(['root', 'stay', 'walk', 'taste', 'plan', 'local']);
    expect(connect('plan', 'stay')).toBe(false);
    expect(connect('walk', 'plan')).toBe(false);
    expect(connect(merged, 'root')).toBe(false);
    flow().onNodesChange([{ type: 'position', id: 'plan', position: { x: 0, y: 0 } }]);
    arrange();
    const { nodes, edges } = readBoard();
    const positions = new Map(nodes.map(n => [n.id, n.position]));
    for (const { source, target } of edges) {
      expect(positions.get(target)!.x).toBeGreaterThan(positions.get(source)!.x + size.width);
    }
    for (const [i, { position: p }] of nodes.entries()) {
      for (const { position: q } of nodes.slice(0, i)) {
        expect(Math.abs(p.x - q.x) >= size.width || Math.abs(p.y - q.y) >= size.height).toBe(true);
      }
    }
    expect(resolveContext(readBoard(), merged)).toEqual(initial);
    expect(find('共同来源').map(r => r.nodeId)).toEqual(['walk', 'plan']);
  });

  it('submits exactly the previewed context, then re-reads edited, muted and removed parents', async () => {
    const first = newSession(['root']);
    const second = newSession(['root']);
    const target = newSession([first]);
    await model.submit(first, '第一条素材');
    await model.submit(second, '另一条素材');
    await model.submit(target, '当前会话的私有笔记');
    expect(request).not.toHaveBeenCalled();
    expect(flow().nodes.find(n => n.id === target)?.data.topic).toBe('当前会话的私有笔记');
    expect(connect(second, target)).toBe(true);
    const extra = flow().edges.find(e => e.source === second && e.target === target)!;
    model.setConfig(config);
    const preview = resolveContext(readBoard(), target);
    await model.submit(target, '请合并');
    const body = lastBody();
    expect(body.messages).toEqual([...preview.messages, { role: 'user', content: '请合并' }]);
    expect(body.messages[0].content).toContain('只用中文');
    expect(body.messages[1].content).toContain('第一条素材');
    expect(body.messages[1].content).toContain('另一条素材');
    expect(chat().getMessages(target).map(m => m.content)).toEqual(['当前会话的私有笔记', '请合并', '模型回信']);
    expect(chat().getMessages(first)).toHaveLength(1);

    const old = chat().getMessages(first)[0];
    chat().addOrUpdateMessage(first, { ...old, content: '替换之后的素材' });
    flow().updateNodeData(first, { topic: '更新的标题' });
    flow().setEdges(flow().edges.map(e => e.id === extra.id
      ? { ...e, data: { label: '', mode: 'reference' } } : e));
    await model.submit(target, '再来一次');
    expect(lastBody().messages[1].content).toContain('替换之后的素材');
    expect(lastBody().messages[1].content).not.toMatch(/第一条素材|另一条素材/);
    expect(lastBody().messages.slice(-2)).toEqual([
      { role: 'assistant', content: '模型回信' }, { role: 'user', content: '再来一次' },
    ]);
    flow().onEdgesChange(flow().edges.filter(e => e.target === target).map(e => ({ type: 'remove', id: e.id })));
    await model.submit(target, '独立问题');
    expect(resolveContext(readBoard(), target).sources).toHaveLength(0);
    expect(JSON.stringify(lastBody().messages)).not.toMatch(/素材|只用中文/);
    expect(chat().getMessages(target)).toHaveLength(7);
    expect(model.useModel.getState().busy).toBe('');
  });

  it('round-trips imported conversations, selected messages and a frozen branch through a backup', async () => {
    const [a, b] = addChats(parseChats([
      { title: '旧会话', current_node: 'visible', mapping: {
        start: { parent: null, message: { author: { role: 'user' }, content: { parts: ['内部问题'] } } },
        visible: { parent: 'start', message: { author: { role: 'assistant' }, content: { parts: ['可用结论'] } } },
        alt: { parent: 'start', message: { author: { role: 'assistant' }, content: { parts: ['未选的分支'] } } },
      } },
      { name: '另一个会话', chat_messages: [{ sender: 'human', text: '快照原文' }] },
    ]));
    expect(flow().edges.map(e => [e.source, e.target])).toEqual([['root', a], ['root', b]]);
    const hit = find('可用结论')[0];
    expect(hit.nodeId).toBe(a);
    expect(hit.messageIds).toHaveLength(1);
    expect(find('未选的分支')).toHaveLength(0);
    const target = newSession([a, b], { x: 982, y: 450 }, '合并结果');
    const frozen = snapshotSource(readBoard(), b);
    flow().setEdges(flow().edges.map(e => {
      if (e.target !== target) return e;
      if (e.source === a) return { ...e, data: { label: '', mode: 'selected', messageIds: hit.messageIds } };
      return { ...e, data: { label: '', mode: 'snapshot', snapshot: frozen } };
    }));
    await model.submit(b, '快照之后的补充');
    model.setConfig(config);
    const preview = resolveContext(readBoard(), target);
    const backup = encodeBackup(readBoard());
    expect(backup).not.toContain(config.apiKey);
    expect(storage.get('xutu.model')).toBeTruthy();
    expect(storage.get('xutu.model')).not.toContain(config.apiKey);
    loadBoard(emptyProject('其他项目'));
    expect(find('可用结论')).toHaveLength(0);
    loadBoard(decodeBackup(backup));
    expect(find('可用结论')[0]).toEqual(hit);
    expect(flow().nodes.find(n => n.id === target)?.position).toEqual({ x: 982, y: 450 });
    expect(resolveContext(readBoard(), target)).toEqual(preview);
    await model.submit(target, '整合吧');
    const sent = JSON.stringify(lastBody().messages);
    expect(sent).toContain('可用结论');
    expect(sent).toContain('快照原文');
    expect(sent).not.toMatch(/内部问题|未选的分支|快照之后的补充|其他项目/);
  });

  it('keeps the transcript unmodified when a request fails, then accepts a retry', async () => {
    const target = newSession(['root']);
    model.setConfig(config);
    request.mockResolvedValueOnce(Response.json({ error: '模型不可用' }, { status: 503 }));
    await expect(model.submit(target, '重试问题')).rejects.toThrow('模型不可用');
    expect(chat().getMessages(target)).toEqual([]);
    expect(model.useModel.getState().busy).toBe('');
    await model.submit(target, '重试问题');
    expect(lastBody().messages.filter(m => m.content === '重试问题')).toHaveLength(1);
    expect(chat().getMessages(target).map(m => m.content)).toEqual(['重试问题', '模型回信']);
  });

  it('aborts an in-flight request without saving a partial exchange or starting a duplicate', async () => {
    const target = newSession(['root']);
    model.setConfig(config);
    request.mockImplementationOnce((_, opts) => new Promise<Response>((_, reject) => {
      opts!.signal!.addEventListener('abort', () => reject(new Error('cancelled')), { once: true });
    }));
    const sending = model.submit(target, '停止测试');
    expect(model.useModel.getState().busy).toEqual(target);
    await expect(model.submit(target, '重复请求')).rejects.toThrow();
    expect(request).toHaveBeenCalledTimes(1);
    model.useModel.getState().controller?.abort();
    await expect(sending).rejects.toThrow('已停止');
    expect(chat().getMessages(target)).toEqual([]);
    expect(model.useModel.getState().busy).toBe('');
  });
});
