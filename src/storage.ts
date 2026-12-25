import { create } from 'zustand'
import { widget, codexView } from './host'
import { nanoid } from 'nanoid'
import { useFlowStore } from './stores/flowStore'
import { useChatStore } from './stores/chatStore'
import type { WorkspaceData } from './types/workspace'
import { emptyProject, example, loadBoard, readBoard } from './project'
import {
  appendGraph,
  emptyBoard,
  isRoot,
  owner,
  projectRoot,
  withoutProject,
} from './utils/projectGraph'
import { initializeFoldLayout, makeRoomForArrivals, setMapFold, setMapFolds } from './folds'

type Project = { id: string; name: string; example: boolean; rootId: string }
type Legacy = Omit<Project, 'rootId'> & { data: WorkspaceData; updated: number }
type Saved = { data: WorkspaceData; examples: string[] }
type Status = { id: string; projects: Project[]; error: string; saving: boolean; ready: boolean }
export const dbState = create<Status>(() => ({
  id: '',
  projects: [],
  error: '',
  saving: false,
  ready: false,
}))
let db: IDBDatabase
let pending = false
let writes = 0
let fault = false
const fail = () => {
  fault = true
  dbState.setState({ error: '本地存储失败，请尽快导出整个画布。' })
}
function metadata(data: WorkspaceData, examples: string[]) {
  return data.nodes.filter(isRoot).map((n) => ({
    id: owner(n),
    rootId: n.id,
    name: n.data.topic,
    example: examples.includes(owner(n)),
  }))
}
function currentExamples() {
  return dbState
    .getState()
    .projects.filter((p) => p.example)
    .map((p) => p.id)
}
// Commit graph changes as a single IndexedDB transaction, so both ends of a
// cross-project operation are always restored together. v1 projects are only
// read on first upgrade. Explicit deletion also clears that project's v1 copy.
function flush(deleted?: string) {
  if (!pending || !dbState.getState().ready) return
  pending = false
  const graph = readBoard()
  const examples = currentExamples()
  const projects = metadata(graph, examples)
  const old = dbState.getState().projects
  if (
    projects.length !== old.length ||
    projects.some((p, i) => old[i].name !== p.name || old[i].id !== p.id)
  )
    dbState.setState({ projects })
  if (!db || fault) return
  const data: WorkspaceData = {
    nodes: graph.nodes.map(({ id, type, data, position, style }) => ({
      id,
      type,
      data,
      position,
      style,
    })),
    edges: graph.edges,
    conversations: graph.conversations,
  }
  try {
    const tx = db.transaction(deleted ? ['canvas', 'projects'] : ['canvas'], 'readwrite')
    tx.objectStore('canvas').put({ data, examples } satisfies Saved, 'main')
    if (deleted) tx.objectStore('projects').delete(deleted)
    writes++
    dbState.setState({ saving: true })
    tx.onabort = () => {
      writes--
      fail()
    }
    tx.oncomplete = () => {
      if (!--writes) dbState.setState({ saving: false })
    }
  } catch {
    fail()
  }
}
function schedule() {
  if (pending) return
  pending = true
  queueMicrotask(() => flush())
}
export function activeRoot(id = dbState.getState().id) {
  return projectRoot(useFlowStore.getState().nodes, id)?.id || ''
}
export function switchProject(id: string) {
  if (!dbState.getState().projects.some((p) => p.id === id)) return
  if (id !== dbState.getState().id) dbState.setState({ id })
  if (widget) return
  try {
    localStorage.setItem('xutu.active', id)
  } catch {
    /* memory only */
  }
}
function install(data: WorkspaceData, examples: string[], id: string) {
  loadBoard(data)
  const projects = metadata(data, examples)
  dbState.setState({ projects, ready: true })
  switchProject(projects.some((p) => p.id === id) ? id : projects[0].id)
}
export function updateCatalog(data: WorkspaceData, firstProject?: string) {
  install(data, currentExamples(), firstProject || dbState.getState().id)
}
export function addProject(
  source: WorkspaceData,
  example = false,
  point?: { x: number; y: number },
) {
  const id = nanoid()
  const { data } = appendGraph(readBoard(), source, id, point)
  install(data, example ? [...currentExamples(), id] : currentExamples(), id)
  return id
}
export function addCanvas(source: WorkspaceData, folded: string[]) {
  const { data, projects } = appendGraph(readBoard(), source)
  install(data, currentExamples(), Array.from(projects.values())[0])
  setMapFolds(
    folded.filter((id) => projects.has(id)).map((id) => projects.get(id)!),
    true,
  )
}
export function deleteProject(id: string) {
  if (fault || !activeRoot(id)) return
  let data = withoutProject(readBoard(), id)
  if (!data.nodes.length) data = appendGraph(data, emptyProject('我的项目'), nanoid()).data
  const current = dbState.getState().id
  install(
    data,
    currentExamples().filter((p) => p !== id),
    current === id ? '' : current,
  )
  setMapFold(id, false)
  flush(id)
}
function get<T>(store: string, key?: string) {
  return new Promise<T>((resolve, reject) => {
    const s = db.transaction(store).objectStore(store)
    const req = key ? s.get(key) : s.getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export async function boot() {
  // A hosted iframe has no reliable account-scoped local storage. Never
  // hydrate another user's canvas or write a transcript to widget state.
  if (widget) {
    addProject(example(), true)
    useFlowStore.subscribe((s, b) => {
      if (s.nodes === b.nodes) return
      const projects = metadata(readBoard(), currentExamples())
      const old = dbState.getState().projects
      if (
        projects.length !== old.length ||
        projects.some((p, i) => p.id !== old[i].id || p.name !== old[i].name)
      )
        dbState.setState({ projects })
    })
    return
  }
  let initial = false
  try {
    db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open('xutu.db', 2)
      req.onupgradeneeded = () => {
        for (const name of ['projects', 'canvas'])
          if (!req.result.objectStoreNames.contains(name))
            req.result.createObjectStore(name, name === 'projects' ? { keyPath: 'id' } : undefined)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    let id = ''
    try {
      id = localStorage.getItem('xutu.active') || ''
    } catch {
      /* memory only */
    }
    const saved = await get<Saved | undefined>('canvas', 'main')
    if (saved) {
      install(saved.data, saved.examples, id)
      initializeFoldLayout(dbState.getState().id)
    } else {
      initial = true
      const old = await get<Legacy[]>('projects')
      old.sort((a, b) => Number(b.id === id) - Number(a.id === id) || b.updated - a.updated)
      let data = emptyBoard()
      for (const p of old) data = appendGraph(data, p.data, p.id).data
      if (old.length)
        install(
          data,
          old.filter((p) => p.example).map((p) => p.id),
          id,
        )
      else if (codexView) {
        const start = emptyProject('Codex')
        start.nodes[0].data.catalog = { name: 'Codex', placeholder: true }
        addProject(start)
      } else addProject(example(), true)
    }
  } catch {
    fail()
    addProject(example(), true)
  }
  useChatStore.subscribe((s, b) => {
    if (s.conversations !== b.conversations) schedule()
  })
  useFlowStore.subscribe((s, b) => {
    if (codexView && s.nodes.length > b.nodes.length)
      makeRoomForArrivals(b.nodes, dbState.getState().id)
    if (
      s.edges !== b.edges ||
      s.nodes.length !== b.nodes.length ||
      s.nodes.some(
        (n, i) =>
          n.data !== b.nodes[i].data ||
          (!n.dragging && (b.nodes[i].dragging || n.position !== b.nodes[i].position)),
      )
    )
      schedule()
  })
  window.addEventListener('pagehide', () => flush())
  if (initial) schedule()
}
