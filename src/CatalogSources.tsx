import { useEffect } from 'react'
import { nativeState, refreshThread } from './nativeThreads'
import { useFlowStore } from './stores/flowStore'
import { pendingSources } from './utils/catalogGraph'

// Resolve full live links only. In particular, a summary, a memory excerpt or a
// snapshot is not permission to fetch the rest of the original conversation.
export function CatalogSources({ ids }: { ids: string[] }) {
  const nodes = useFlowStore((s) => s.nodes)
  const rows = nativeState((s) => s.rows)
  const unavailable = new Set(nodes.filter((n) => n.data.catalog?.missing).map((n) => n.id))
  const next = ids.find((id) => !unavailable.has(id) && !rows[id]?.error)
  useEffect(() => {
    if (next) void refreshThread(next)
  }, [next])
  if (!ids.length) return null
  if (next) return <div className="thread-note">正在载入上游会话，还剩 {ids.length} 段…</div>
  return (
    <div className="error">
      无法读取上游会话，请检查账号或暂停这条连线。
      {ids.some((id) => !unavailable.has(id)) && (
        <button onClick={() => void refreshThread(ids.find((id) => !unavailable.has(id))!)}>
          重试
        </button>
      )}
    </div>
  )
}
export { pendingSources }
