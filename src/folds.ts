import { create } from 'zustand'

// A collapsed project is a view preference. Never remove hidden sessions or
// wires from the graph used for search, inheritance, and backup.
function saved(): string[] {
  try {
    const items = JSON.parse(localStorage.getItem('xutu.foldedMaps') || '[]')
    if (Array.isArray(items)) return items.filter((id) => typeof id === 'string')
  } catch {
    /* private browsing */
  }
  return []
}
export const mapFolds = create<{ ids: string[] }>(() => ({ ids: saved() }))
export function setMapFold(id: string, folded: boolean) {
  setMapFolds([id], folded)
}
export function setMapFolds(projects: string[], folded: boolean) {
  const next = new Set(mapFolds.getState().ids)
  const before = next.size
  for (const id of projects) {
    if (folded) next.add(id)
    else next.delete(id)
  }
  if (next.size === before) return
  const ids = [...next]
  mapFolds.setState({ ids })
  try {
    localStorage.setItem('xutu.foldedMaps', JSON.stringify(ids))
  } catch {
    /* current session only */
  }
}
