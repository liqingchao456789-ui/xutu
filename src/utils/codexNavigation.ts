import type { ChatNode } from '../types/flow'
import { isMemory, isRoot } from './projectGraph'
import { sessionRef } from './catalogGraph'

export function desktopId(value: unknown): string {
  return typeof value === 'string' && /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value)
    ? value.toLowerCase()
    : ''
}

export function localThread(n?: ChatNode) {
  if (!n || isMemory(n) || isRoot(n) || n.data.catalog?.missing) return ''
  return desktopId(sessionRef(n))
}

// A local copy and a managed block may point to the same original. Prefer the
// managed block. Never pick among several equally plausible local copies.
export function findDesktopCard(nodes: ChatNode[], id: string) {
  const thread = desktopId(id)
  if (!thread) return
  const hits = nodes.filter((n) => localThread(n) === thread)
  for (const group of [
    hits.filter((n) => n.data.catalog),
    hits.filter((n) => n.data.codexSync === 'live'),
    hits,
  ]) {
    if (group.length === 1) return group[0]
    if (group.length > 1) return
  }
}

export function returnThread(
  node: ChatNode | undefined,
  known: Set<string> | undefined,
  verified: boolean,
) {
  const id = localThread(node)
  if (!node || !id) return ''
  if (known?.has(id) || (verified && node.data.codexSync === 'live')) return id
  // Auto-discovery may be paused. A managed card is created locally; external
  // JSON backups cannot set that field or trigger a jump on their own.
  if (!known && node.data.catalog) return id
  return ''
}
