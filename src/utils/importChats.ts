import { nanoid } from 'nanoid';
import type { ChatMessage } from '../types/chat';
import type { ChatNodeData } from '../types/flow';

export type External = NonNullable<ChatNodeData['external']>;

export interface ImportedChat {
  title: string;
  external?: External;
  projectTitle?: string;
  /** An unverified gizmo_id could also identify a custom GPT. */
  candidateId?: string;
  /** Multiple project references disagree. Never use these to infer a project automatically. */
  membershipConflict?: boolean;
  sourceConflict?: boolean;
  messages: ChatMessage[];
  /** Ignored blocks or attachments (not system messages or alternate branches). */
  skipped: number;
}

type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function string(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function timestamp(value: unknown): number | undefined {
  if (value == null) return;
  if (typeof value === 'string' && value.trim() && !Number.isFinite(Number(value))) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return;
  const parsed = Number(value);
  const ms = Math.round(Math.abs(parsed) < 1e11 ? parsed * 1000 : parsed);
  return Number.isFinite(new Date(ms).getTime()) ? ms : undefined;
}

function messageTime(message: Row): number | undefined {
  return timestamp(message.create_time ?? message.created_at ?? message.timestamp);
}

// Never concatenate siblings. A missing cursor is unambiguous only on a linear chain.
function activeBranch(mapping: Row, current: unknown): Row[] {
  let cursor = string(current);
  if (!cursor) {
    const leaves = new Set(Object.keys(mapping));
    for (const node of Object.values(mapping)) {
      if (isRow(node)) leaves.delete(string(node.parent));
    }
    if (leaves.size !== 1) return [];
    cursor = [...leaves][0];
  }
  const seen = new Set<string>();
  const messages: Row[] = [];
  while (cursor) {
    if (seen.has(cursor) || !Object.hasOwn(mapping, cursor)) return [];
    seen.add(cursor);
    const node = mapping[cursor];
    if (!isRow(node)) return [];
    if (isRow(node.message)) messages.push(node.message);
    cursor = string(node.parent);
  }
  return messages.reverse();
}

function rows(chat: Row): Row[] {
  if (isRow(chat.mapping)) return activeBranch(chat.mapping, chat.current_node);
  const raw = chat.messages ?? chat.chat_messages;
  if (!Array.isArray(raw)) return [];
  const messages = raw.filter(isRow);
  if (messages.every((m) => messageTime(m) !== undefined)) {
    messages.sort((a, b) => messageTime(a)! - messageTime(b)!);
  }
  return messages;
}

function extractText(message: Row, metadata: Row) {
  const content = message.content;
  const parts =
    isRow(content) &&
    Array.isArray(content.parts) &&
    (!content.content_type || ['text', 'multimodal_text'].includes(String(content.content_type)))
      ? content.parts
      : Array.isArray(content)
        ? content
        : [content];
  const text: string[] = [];
  const attachments = message.attachments ?? metadata.attachments;
  let skipped = Array.isArray(attachments) ? attachments.length : 0;
  for (const part of parts) {
    if (typeof part === 'string') text.push(part);
    else if (
      isRow(part) &&
      ['text', 'input_text', 'output_text'].includes(string(part.type ?? part.content_type)) &&
      typeof part.text === 'string'
    )
      text.push(part.text);
    else if (part != null) skipped++;
  }
  // Claude exports may contain both a block array and a plain text duplicate.
  const joined = text.join('\n');
  const body = joined.trim() ? joined : typeof message.text === 'string' ? message.text : '';
  return { body, skipped };
}

function parseChat(chat: Row): ImportedChat | undefined {
  const seen = new Set<string>();
  const messages: ChatMessage[] = [];
  let skipped = 0;
  let time = messageTime(chat) ?? Date.now();
  for (const message of rows(chat)) {
    const author = isRow(message.author) ? message.author : {};
    const metadata = isRow(message.metadata) ? message.metadata : {};
    const name = author.role ?? message.role ?? message.sender;
    const role = name === 'human' ? 'user' : name;
    if (role !== 'user' && role !== 'assistant') continue;
    if (metadata.is_visually_hidden_from_conversation || metadata.is_hidden) continue;
    if (message.recipient && message.recipient !== 'all') continue;

    const id = string(message.id) || string(message.uuid);
    if (id && seen.has(id)) continue;
    const { body, skipped: ignored } = extractText(message, metadata);
    skipped += ignored;
    if (!body.trim()) continue;
    if (id) seen.add(id);
    time = messageTime(message) ?? time;
    messages.push({ id: nanoid(), role, content: body, timestamp: time });
    time++;
  }
  if (!messages.length) return;
  const first = messages.find((m) => m.role === 'user') ?? messages[0];
  const title =
    string(chat.title) ||
    string(chat.name) ||
    [...first.content.trim().replace(/\s+/g, ' ').slice(0, 80)].slice(0, 40).join('');
  return { title, messages, skipped };
}

function identifier(...values: unknown[]) {
  return values.map(string).find((v) => /^[a-zA-Z0-9_-]{1,256}$/.test(v));
}

type ProjectInfo = { id: string; name: string; conflicting: boolean };
function projectInfo(row: Row, standalone = false): ProjectInfo | undefined {
  const project = isRow(row.project) ? row.project : {};
  const direct = identifier(row.project_id, row.project_uuid);
  const nested = identifier(project.id, project.uuid, project.project_id, project.project_uuid);
  const id = direct ?? nested ?? (standalone && identifier(row.id, row.uuid, row.gizmo_id));
  if (!id) return;
  const name =
    string(row.project_name) ||
    string(project.name) ||
    string(project.title) ||
    (standalone ? string(row.name) || string(row.title) : '');
  return { id, name, conflicting: !!(direct && nested && direct !== nested) };
}

export function samePrefix(first: ChatMessage[], second: ChatMessage[]) {
  return (
    first.length <= second.length &&
    first.every((m, index) => m.role === second[index].role && m.content === second[index].content)
  );
}

type ConversationRow = { row: Row; project?: ProjectInfo; parentId?: string; legacy: boolean };

/** Read one or more local JSON files. A project's explicit metadata can be in a different file. */
export function parseChatExports(inputs: unknown[], host?: External): ImportedChat[] {
  const records: ConversationRow[] = [];
  const catalog = new Map<string, string>();
  // Some archives place membership in the project list instead of on the
  // conversation. Suppress conflicting memberships rather than guessing.
  const membership = new Map<string, string | null>();
  const remember = (p?: ProjectInfo) => {
    if (!p) return;
    const key = p.id;
    if (p.name || !catalog.has(key)) catalog.set(key, p.name);
  };
  function collect(value: unknown, isProject = false) {
    if (!Array.isArray(value) && !isRow(value))
      throw new Error('无法识别文件，请选择解压后的 conversations.json 或单段对话 JSON。');
    const wrapper = isRow(value) ? value : {};
    if (Array.isArray(wrapper.projects)) {
      for (const p of wrapper.projects) if (isRow(p)) collect(p, true);
    }
    const nested = Array.isArray(wrapper.conversations) ? wrapper.conversations : undefined;
    const parent =
      nested || isProject
        ? projectInfo(wrapper, isProject || !!(wrapper.name || wrapper.title))
        : undefined;
    remember(parent);
    if (parent) {
      const refs = Array.isArray(wrapper.conversation_ids) ? wrapper.conversation_ids : (nested ?? []);
      for (const ref of refs) {
        const key = isRow(ref) ? identifier(ref.conversation_id, ref.uuid, ref.id) : identifier(ref);
        if (!key) continue;
        const conflict = parent.conflicting || (membership.has(key) && membership.get(key) !== parent.id);
        membership.set(key, conflict ? null : parent.id);
      }
    }
    const entries = nested ?? (Array.isArray(value) ? value : [wrapper]);
    const flat = entries.some(
      (item) =>
        isRow(item) &&
        ('role' in item || 'sender' in item || 'author' in item) &&
        !item.messages &&
        !item.mapping &&
        !item.chat_messages,
    );
    for (const row of flat ? [{ messages: entries }] : entries) {
      if (!isRow(row)) continue;
      if (!row.messages && !row.mapping && !row.chat_messages) {
        if (Array.isArray(row.conversations) && row !== wrapper) collect(row, true);
        continue;
      }
      const legacy =
        !!row.chat_messages || string(row.provider || wrapper.provider).toLowerCase() === 'claude';
      const project = legacy ? undefined : (projectInfo(row) ?? parent);
      remember(project);
      records.push({ row, project, parentId: parent?.id, legacy });
    }
  }
  for (const input of inputs) collect(input);
  const result: ImportedChat[] = [];
  const seen = new Map<string, ImportedChat>();
  const legacyIds = new Set<string>();
  for (const { row, project, parentId, legacy } of records) {
    const chat = parseChat(row);
    if (!chat) continue;
    const id = identifier(row.conversation_id, row.uuid, row.id);
    if (legacy) {
      if (!id || !legacyIds.has(id)) result.push(chat);
      if (id) legacyIds.add(id);
      continue;
    }
    const candidate = identifier(row.gizmo_id);
    const verified =
      candidate &&
      (catalog.has(candidate) || (host?.provider === 'chatgpt' && host.projectId === candidate));
    const linked = id ? membership.get(id) : undefined;
    // Keep manual import's existing precedence, but expose disagreement to
    // the stricter page-to-archive matcher before a fallback conceals it.
    if (
      project?.conflicting ||
      linked === null ||
      (linked && project && linked !== project.id) ||
      (parentId && project && parentId !== project.id)
    )
      chat.membershipConflict = true;
    const projectId = project?.id ?? linked ?? (verified ? candidate : undefined);
    if (projectId || id) {
      chat.external = {
        provider: 'chatgpt',
        ...(projectId ? { projectId } : {}),
        ...(id ? { conversationId: id, importedCount: chat.messages.length } : {}),
      };
    }
    if (projectId) chat.projectTitle = catalog.get(projectId);
    else if (candidate) chat.candidateId = candidate;
    if (id) {
      const old = seen.get(id);
      if (old) {
        if (chat.membershipConflict) old.membershipConflict = true;
        // A split export may contain the same thread twice. Never concatenate
        // sibling versions or silently move a thread between source projects.
        const left = old.external?.projectId ?? old.candidateId;
        const right = projectId ?? chat.candidateId;
        if (
          (left && right && left !== right) ||
          (!samePrefix(old.messages, chat.messages) && !samePrefix(chat.messages, old.messages))
        ) {
          old.sourceConflict = true;
        } else {
          if (!left && right) {
            if (old.external && projectId) old.external.projectId = projectId;
            old.projectTitle = chat.projectTitle;
            old.candidateId = chat.candidateId;
          }
          if (old.messages.length < chat.messages.length) {
            old.messages = chat.messages;
            old.skipped = chat.skipped;
            if (old.external) old.external.importedCount = chat.messages.length;
          }
        }
        continue;
      }
      seen.set(id, chat);
    }
    result.push(chat);
  }
  if (!result.length) {
    throw new Error(
      '没有可导入的文字对话。请检查文件是否包含完整的当前分支，或使用带 role 和 content 的消息列表。',
    );
  }
  return result;
}

/** Parse locally. One output session per source conversation, with fresh IDs. */
export function parseChats(input: unknown): ImportedChat[] {
  return parseChatExports([input]);
}
