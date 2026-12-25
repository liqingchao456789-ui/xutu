import { describe, expect, it } from 'vitest';
import { parseChats } from '../importChats';

const turn = (role: string, text: string, time: number) => ({
  author: { role }, content: { content_type: 'text', parts: [text] }, create_time: time,
});

const conversation = {
  title: '项目组', conversation_id: 'c1', current_node: 'b',
  mapping: {
    b: { parent: 'u', message: turn('assistant', '当前回复', 1740000042.25) },
    root: { parent: null, message: null },
    system: { parent: 'root', message: turn('system', '不要导入', 1740000000) },
    u: { parent: 'system', message: turn('user', '需求', 1740000001) },
    a: { parent: 'u', message: turn('assistant', '另一个版本', 1740000010) },
    c: { parent: 'b', message: turn('user', '游标后的消息', 1740000050) },
  },
};

describe('parseChats', () => {
  it('restores only the active branch and never trusts source identifiers', () => {
    const [chat] = parseChats(conversation);
    expect(chat.title).toBe('项目组');
    expect(chat.skipped).toBe(0);
    expect(chat.messages).toMatchObject([
      { role: 'user', content: '需求', timestamp: 1740000001000 },
      { role: 'assistant', content: '当前回复', timestamp: 1740000042250 },
    ]);
    expect(chat.messages[1].id).not.toEqual(parseChats(conversation)[0].messages[1].id);
  });

  it('deduplicates sessions and messages by id, while retaining repeated text', () => {
    const message = { role: 'user', content: '继续', id: 'a' };
    const pair = { messages: [message, message, { ...message, id: 'b' }] };
    const chats = parseChats({ conversations: [conversation, conversation, pair, null] });
    expect(chats).toHaveLength(2);
    expect(chats[1].messages).toHaveLength(2);
    expect(chats[1].title).toBe('继续');
  });

  it('counts unsupported media but never imports hidden, tool or reasoning content', () => {
    const [chat] = parseChats([
      { role: 'assistant', recipient: 'python', content: 'tool call' },
      { role: 'assistant', content: { content_type: 'thoughts', parts: ['internal'] } },
      { role: 'user', metadata: { is_visually_hidden_from_conversation: true }, content: 'hidden' },
      { role: 'user', content: { content_type: 'multimodal_text', parts: ['请看', { asset_pointer: 'opaque' }] } },
      { role: 'assistant', content: [{ type: 'text', text: '  A\n  B' }] },
    ]);
    expect(chat.messages.map(m => m.content)).toEqual(['请看', '  A\n  B']);
    expect(chat.skipped).toBe(2);
  });

  it('handles Claude chat_messages and flat mixed time formats in chronological order', () => {
    const [chat] = parseChats({ name: '研究', chat_messages: [
      { sender: 'assistant', text: '答案', timestamp: 1740000000000 },
      { sender: 'human', text: '你好', content: [{ type: 'text', text: '你好' }], created_at: '2024-01-01T00:00:00Z', attachments: [{}] },
    ] });
    expect(chat.title).toBe('研究');
    expect(chat.messages).toMatchObject([
      { role: 'user', content: '你好', timestamp: 1704067200000 },
      { role: 'assistant', content: '答案', timestamp: 1740000000000 },
    ]);
    expect(chat.skipped).toBe(1);
  });

  it('rejects loops, ambiguous or missing parents, and malformed inputs', () => {
    const root = { message: turn('user', '问题', 123) };
    const cycle = { current_node: 'a', mapping: { a: { ...root, parent: 'a' } } };
    const broken = { current_node: 'a', mapping: { a: { ...root, parent: 'constructor' } } };
    expect(() => parseChats([cycle, broken, { ...conversation, current_node: null }])).toThrow('没有可导入');
    expect(() => parseChats('not JSON')).toThrow('无法识别');
    expect(() => parseChats({ messages: [{ role: 'tool', content: '输出' }] })).toThrow('没有可导入');
    expect(parseChats({ mapping: { a: root } })[0].messages[0].content).toBe('问题');
  });
});
