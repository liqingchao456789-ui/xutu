import { useStore, useViewport } from '@xyflow/react'
import { Folder, FolderOpen } from 'lucide-react'
import { useMemo } from 'react'
import type { ChatNode } from '../../types/flow'
import { isRoot, owner } from '../../utils/projectGraph'
import { toggleProjectDisplay, popup } from '../../view'

// Below a quarter of full size even the larger overview type is hard to read.
// Keep the names at screen size, without changing the nodes' saved geometry.
export function ProjectLabels({
  nodes,
  folds,
  current,
}: {
  nodes: ChatNode[]
  folds: string[]
  current: string
}) {
  const { x, y, zoom } = useViewport()
  const width = useStore((s) => s.width),
    height = useStore((s) => s.height)
  const groups = useMemo(() => {
    const totals = new Map<string, number>()
    for (const n of nodes) if (!isRoot(n)) totals.set(owner(n), (totals.get(owner(n)) ?? 0) + 1)
    return nodes
      .filter(isRoot)
      .map((root) => {
        const id = owner(root)
        return { id, root, count: totals.get(id) ?? 0, folded: folds.includes(id) }
      })
      .sort((a, b) => Number(b.id === current) - Number(a.id === current))
  }, [nodes, folds, current])
  const used: { left: number; top: number; size: number }[] = []
  return (
    <div className="project-labels">
      {groups.map(({ id, root, count, folded }) => {
        const cx = x + (root.position.x + 130) * zoom,
          cy = y + (root.position.y + 74) * zoom
        if (cx < 0 || cx > width || cy < 0 || cy > height) return null
        const name = root.data.topic
        const size = Math.min(
          152,
          Math.max(88, Array.from(name).length * 13 + 54 + String(count).length * 6),
        )
        const left = Math.max(
          6,
          Math.min(cx + (folded ? -130 * zoom : 130 * zoom - size), width - size - 6),
        )
        const top = cy - 15
        // Omit a label on very dense, hand-arranged maps instead of obscuring another one.
        if (
          used.some(
            (p) =>
              Math.abs(p.top - top) < 34 && p.left < left + size + 5 && left < p.left + p.size + 5,
          )
        )
          return null
        used.push({ left, top, size })
        const Icon = folded ? Folder : FolderOpen
        return (
          <button
            key={id}
            data-project-label={id}
            aria-label={(folded ? '展开项目' : '折叠项目') + '「' + name + '」'}
            aria-expanded={!folded}
            title={(folded ? '展开' : '折叠') + '「' + name + '」 · ' + count + ' 个块'}
            aria-current={id === current ? 'true' : undefined}
            style={{ left, top, width: size }}
            onClick={() => toggleProjectDisplay(id, 'overview')}
            onContextMenu={(event) => {
              event.preventDefault()
              popup({ x: event.clientX, y: event.clientY, project: id, node: root.id })
            }}
          >
            <Icon size={14} />
            <span>{name}</span>
            <small>{count}</small>
          </button>
        )
      })}
    </div>
  )
}
