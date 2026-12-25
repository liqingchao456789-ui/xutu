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
  const next = new Set(mapFolds.getState().ids)
  if (next.has(id) === folded) return
  if (folded) next.add(id)
  else next.delete(id)
  const ids = [...next]
  mapFolds.setState({ ids })
  try {
    localStorage.setItem('xutu.foldedMaps', JSON.stringify(ids))
  } catch {
    /* current session only */
  }
}
