import { create } from 'zustand'
import { dbState } from './storage'

// Only explicit choices are stored. Untouched projects follow the current project.
const treeKey = 'xutu.projectTree'
export const useTreeFolds = create<Record<string, boolean>>(() => {
  try {
    const saved = JSON.parse(localStorage.getItem(treeKey) || '{}')
    if (saved && typeof saved === 'object' && !Array.isArray(saved))
      return Object.fromEntries(
        Object.entries(saved).filter(([, value]) => typeof value === 'boolean'),
      ) as Record<string, boolean>
  } catch {
    /* Browser storage may be unavailable. */
  }
  return {}
})

export function isTreeFolded(id: string) {
  return useTreeFolds.getState()[id] ?? id !== dbState.getState().id
}

export function setTreeFolded(id: string, folded: boolean) {
  setTreeFolds([id], folded)
}

export function setTreeFolds(ids: string[], folded: boolean) {
  const known = new Set(dbState.getState().projects.map((project) => project.id))
  const next = Object.fromEntries(
    Object.entries(useTreeFolds.getState()).filter(([key]) => known.has(key)),
  )
  for (const id of ids) if (known.has(id)) next[id] = folded
  applyTreeFolds(next)
}

export function applyTreeFolds(next: Record<string, boolean>) {
  useTreeFolds.setState(next, true)
  try {
    localStorage.setItem(treeKey, JSON.stringify(next))
  } catch {
    /* Keep the in-memory choice. */
  }
}

export function toggleTreeProject(id: string) {
  setTreeFolded(id, !isTreeFolded(id))
}
