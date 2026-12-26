import type { TopicEdge } from '../types/flow';
import type { WorkspaceData } from '../types/workspace';
import { canWire, isTransmitting } from './inheritance';
import { isMemory, isRoot, projectPair } from './projectGraph';

function requireFull(data: WorkspaceData, edge: TopicEdge) {
  const target = data.nodes.find(n => n.id === edge.target);
  const source = data.nodes.find(n => n.id === edge.source);
  if (!target || !source) {
    throw new Error('连线对应的会话已不存在。');
  }
  if (isRoot(target) && !projectPair(source, target)) throw new Error('项目起点只能连接其他项目起点。');
  if (isMemory(target)) throw new Error('记忆块不能接收连线。');
  if (target.data.localOnly) throw new Error('目标会话已暂停接收上下文，请先恢复接收。');
  if (!isTransmitting(edge, target, source) || (edge.data?.mode ?? 'full') !== 'full') {
    throw new Error('只能使用已启用的「动态全文」连线，原有的继承设置已保留。');
  }
}

function editable(data: WorkspaceData, edgeId: string) {
  const matches = data.edges.filter(edge => edge.id === edgeId);
  if (!matches.length) throw new Error('这条连线已不存在。');
  if (matches.length !== 1) throw new Error('连线标识重复，无法确定要修改的连线。');
  const edge = matches[0];
  requireFull(data, edge);
  if (edge.source === edge.target || data.edges.some(e =>
    e !== edge && e.source === edge.source && e.target === edge.target)) {
    throw new Error('原连线重复或指向自身，无法修改。');
  }
  return edge;
}

/** Replace A → B with A → X → B, preserving any equivalent direct links. */
export function spliceSession(data: WorkspaceData, edgeId: string, middleId: string): WorkspaceData {
  const old = editable(data, edgeId);
  const middle = data.nodes.find(n => n.id === middleId);
  const projects = isRoot(data.nodes.find(n => n.id === old.target));
  if (middle && projects && !isRoot(middle)) throw new Error('两个项目之间只能插入项目。');
  if (!projects && isRoot(middle)) throw new Error('项目起点不能插入会话之间。');
  if (isMemory(middle)) throw new Error('记忆块不能插入会话之间。');
  if (middleId === old.source || middleId === old.target) throw new Error('请选择连线两端以外的会话。');
  if (!middle) throw new Error('要插入的会话已不存在。');

  // Stage both legs on a private copy. A failed second leg leaves the original untouched.
  const next = { ...data, edges: data.edges.filter(edge => edge !== old) };
  const ids = new Set(data.edges.map(e => e.id));
  let serial = 1;
  for (const [source, target] of [[old.source, middleId], [middleId, old.target]]) {
    const existing = next.edges.filter(e => e.source === source && e.target === target);
    if (existing.length > 1) throw new Error('要复用的连线重复，无法插入。');
    if (existing.length) {
      requireFull(data, existing[0]);
      continue;
    }
    if (!canWire(next, source, target)) throw new Error('插入后会形成循环引用，请选择其他' + (projects ? '项目。' : '会话。'));
    while (ids.has('wire-' + serial)) serial++;
    const edge: TopicEdge = {
      id: 'wire-' + serial++, source, target, type: 'topic',
      sourceHandle: 'right', targetHandle: 'left', data: { label: '', mode: 'full' },
    };
    requireFull(data, edge);
    next.edges.push(edge);
  }
  return next;
}

/** Check for a second path between the endpoints before changing direction. */
export function reverseWire(data: WorkspaceData, edgeId: string): WorkspaceData {
  const old = editable(data, edgeId);
  const source = data.nodes.find(n => n.id === old.source);
  const projects = projectPair(source, data.nodes.find(n => n.id === old.target));
  if (isRoot(source) && !projects) throw new Error('项目起点发出的连线不能反向。');
  if (isMemory(source)) throw new Error('记忆块发出的连线不能反向。');
  const reversed = { ...old, source: old.target, target: old.source, sourceHandle: 'right', targetHandle: 'left' };
  // Consent belongs to one direction and one pair of projects.
  if (projects) reversed.data = { label: '', mode: 'full' };
  requireFull(data, reversed);
  const edges = data.edges.filter(e => e !== old);
  if (!canWire({ ...data, edges }, reversed.source, reversed.target)) {
    throw new Error('反向后会形成循环引用或重复连线，原方向已保留。');
  }
  return { ...data, edges: data.edges.map(e => e === old ? reversed : e) };
}
