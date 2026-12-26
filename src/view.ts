import { inline } from './inline'
import { create } from 'zustand'
import { widget, saveHostFile } from './host'
import { chat, flow, newSession, readBoard } from './project'
import { useModel } from './model'
import {
  isMemory,
  isRoot,
  neighborhood,
  owner,
  projectRoot,
  singleProject,
  type Direction,
} from './utils/projectGraph'
import { dbState, activeRoot, switchProject } from './storage'
import { mapFolds, setMapFold } from './folds'
import { isTreeFolded, setTreeFolded, toggleTreeProject } from './projectTree'
import { encodeBackup, encodeCanvas } from './utils/backup'
import type { WorkspaceData } from './types/workspace'
import type { Viewport } from '@xyflow/react'
// Temporary camera shared only across chat visits within one focus session.
export const focusCamera: { current?: Viewport } = {}
export type Dialog =
  | 'handoff'
  | 'copyBackup'
  | 'memory'
  | 'bridges'
  | 'split'
  | 'insert'
  | 'reverse'
  | 'after'
  | 'new'
  | 'edit'
  | 'edge'
  | 'projectLink'
  | 'sources'
  | 'import'
  | 'model'
  | 'help'
  | 'delete'
  | 'delProject'
  | 'preview'
  | 'codexContext'
  | ''
export type Popup = {
  x: number
  y: number
  project: string
  node?: string
  edge?: string
  point?: { x: number; y: number }
  canvasPoint?: { x: number; y: number }
  tree?: boolean
}
type Visual = {
  focusId: string
  direction: Direction
  reveal: string
  center: string
  codexHere: string
  popup: Popup | null
  edgeFocus: string
  projectFocus: string
  projectPeek: string
  newPoint?: Popup['point']
  splitFocus: string[]
  lastSplit: { ids: string[]; before: WorkspaceData; after: WorkspaceData } | null
  selected: string
  side: 'left' | 'right' | 'top' | 'bottom'
  active: string
  multi: string[]
  choosing: boolean
  list: boolean
  modal: Dialog
  item: string
  linkTarget: string
  toast: string
  fit: number
  focus: number
  locate: string
  message: string
  drafts: Record<string, string>
  menu: string
  search: boolean
  query: string
}
const defaults: Visual = {
  focusId: '',
  direction: 'both',
  reveal: '',
  center: '',
  codexHere: '',
  popup: null,
  edgeFocus: '',
  projectFocus: '',
  projectPeek: '',
  newPoint: undefined,
  splitFocus: [],
  lastSplit: null,
  selected: '',
  side: 'right',
  active: '',
  multi: [],
  choosing: false,
  list: false,
  modal: '',
  item: '',
  linkTarget: '',
  toast: '',
  fit: 0,
  focus: 0,
  locate: '',
  message: '',
  drafts: {},
  menu: '',
  search: false,
  query: '',
}
export const view = create<Visual>(() => defaults)
export const show = view.setState
export const see = view.getState
export const nodeById = (id: string) => flow().nodes.find((n) => n.id === id)
export const home = (id: string) => owner(nodeById(id))
export const projectName = (id: string) => projectRoot(flow().nodes, home(id))?.data.topic || ''
export function focusProject(id: string) {
  switchProject(id)
  if (projectRoot(flow().nodes, id)?.data.catalog) setMapFold(id, false)
  const { codexHere } = see()
  resetView()
  show({ projectFocus: id, codexHere })
}

// A project name is a disclosure control. Keep the two small arrows available
// for people who want to change just the tree or just the map.
export function toggleProjectDisplay(id: string, source: 'tree' | 'map' | 'header' | 'overview') {
  const { active, list, focusId, choosing, menu } = see()
  const current = dbState.getState().id
  if (!activeRoot(id)) return
  if (active || list || focusId || choosing || (useModel.getState().busy && current !== id)) {
    if (source === 'tree') toggleTreeProject(id)
    return
  }
  const folded = source === 'tree' ? isTreeFolded(id) : mapFolds.getState().ids.includes(id)
  // Making a project current must not collapse another open directory.
  if (current !== id && !isTreeFolded(current)) setTreeFolded(current, false)
  setTreeFolded(id, !folded)
  setMapFold(id, !folded, true)
  switchProject(id)
  closePanel()
  show({
    menu: source === 'tree' && menu === 'tree' ? 'tree' : '',
    projectPeek: source === 'tree' || source === 'header' ? id : '',
    popup: null,
    splitFocus: [],
    edgeFocus: '',
    reveal: '',
    center: '',
    projectFocus: '',
  })
}

export function locateProject(id: string) {
  if (!activeRoot(id)) return
  setTreeFolded(id, false)
  setMapFold(id, false)
  focusProject(id)
}
export function popup(target: Popup) {
  show({ menu: 'context', popup: target, search: false, query: '', toast: '' })
}
let timer = 0
export function say(toast: string) {
  clearTimeout(timer)
  show({ toast })
  timer = window.setTimeout(() => show({ toast: '' }), 3200)
}
export function dialog(modal: Dialog, item = '', linkTarget = '') {
  if (modal === 'edit' && isMemory(nodeById(item))) modal = 'memory'
  show({
    modal,
    item,
    linkTarget,
    menu: '',
    search: false,
    newPoint:
      (modal === 'new' || modal === 'memory') && see().menu === 'context'
        ? modal === 'new'
          ? (see().popup?.canvasPoint ?? see().popup?.point)
          : see().popup?.point
        : undefined,
  })
}
export function resetView() {
  if (history.state?.conversation) history.replaceState(null, '', location.href)
  show({
    ...defaults,
    drafts: Object.fromEntries(Object.entries(see().drafts).filter(([key]) => !!nodeById(key))),
    fit: see().fit + 1,
  })
}
export function reframe() {
  show({ fit: see().fit + 1 })
}
export function closePanel() {
  show({
    active: '',
    selected: '',
    message: '',
    menu: '',
    search: false,
    choosing: false,
    multi: [],
    modal: '',
    query: '',
  })
}
export function toggleFocus(id: string) {
  const next = see().focusId === id ? '' : id
  if (next && !nodeById(next)) return
  if (next) switchProject(home(next))
  focusCamera.current = undefined
  if (see().active) backToMap()
  closePanel()
  show({
    focusId: next,
    direction: 'both',
    list: false,
    reveal: '',
    splitFocus: [],
    edgeFocus: '',
    projectFocus: '',
  })
}
export function revealNode(id: string) {
  if (!nodeById(id)) return
  switchProject(home(id))
  setMapFold(home(id), false)
  if (see().active) backToMap()
  closePanel()
  show({ focusId: '', list: false, reveal: id })
}
// Native entry is a navigation, not a new chat visit. Preserve drafts and
// unwritten notes, without pushing a second browser history entry.
export function showDesktopCard(id: string) {
  if (!nodeById(id)) return
  if (history.state?.conversation) history.replaceState(null, '', location.href)
  switchProject(home(id))
  setMapFold(home(id), false)
  focusCamera.current = undefined
  closePanel()
  show({
    focusId: '',
    edgeFocus: '',
    projectFocus: '',
    splitFocus: [],
    reveal: '',
    list: false,
    codexHere: id,
    projectPeek: '',
    center: id,
    toast: '',
    popup: null,
  })
}
export function openSource(id: string) {
  const memory = nodeById(id)?.data.memory
  const source = memory?.sourceId && nodeById(memory.sourceId)
  if (!source || isMemory(source) || isRoot(source)) {
    say('原会话已不存在，摘录仍保存在记忆块里。')
    return
  }
  openChat(source.id, memory?.sourceMessageId)
}
export function inspect(id: string, x = 0, y = 0) {
  switchProject(home(id))
  if (isRoot(nodeById(id))) {
    dialog('edit', id)
    return
  }
  const side =
    window.innerWidth < 740
      ? y < window.innerHeight * 0.53
        ? 'bottom'
        : 'top'
      : x > window.innerWidth * 0.5
        ? 'left'
        : 'right'
  show({ selected: id, side, menu: '', query: '', search: false })
}
export function backToMap() {
  if (history.state?.conversation) history.back()
  show({ active: '', message: '', list: false, modal: '', search: false, query: '', menu: '' })
}
export function restorePage(state: { project?: string; conversation?: string } | null) {
  if (
    state?.conversation &&
    state.project === home(state.conversation) &&
    !!nodeById(state.conversation) &&
    !isRoot(nodeById(state.conversation)) &&
    !isMemory(nodeById(state.conversation))
  ) {
    switchProject(state.project)
    show({
      active: state.conversation,
      selected: state.conversation,
      message: '',
      list: false,
      modal: '',
      menu: '',
      search: false,
      choosing: false,
      multi: [],
    })
  } else
    show({ active: '', message: '', list: false, modal: '', search: false, query: '', menu: '' })
}
export function openChat(id: string, message = '') {
  if (isRoot(nodeById(id)) || isMemory(nodeById(id))) {
    dialog('edit', id)
    return
  }
  if (!flow().nodes.some((n) => n.id === id)) return
  const { focusId, direction } = see()
  if (focusId && !neighborhood(flow().edges, focusId, direction).has(id)) {
    if (neighborhood(flow().edges, focusId).has(id)) {
      focusCamera.current = undefined
      show({ direction: 'both' })
    } else show({ focusId: '' })
  }
  switchProject(home(id))
  const state = { project: dbState.getState().id, conversation: id }
  if (!widget && !inline) {
    if (see().active || history.state?.conversation) history.replaceState(state, '', location.href)
    else history.pushState(state, '', location.href)
  }
  show({
    active: id,
    selected: id,
    toast: '',
    focus: see().focus + 1,
    locate: id,
    multi: [],
    choosing: false,
    menu: '',
    search: false,
    modal: '',
    query: '',
    item: '',
    list: false,
    message,
  })
}
export function toggle(id: string) {
  const multi = see().multi
  show({
    selected: '',
    multi: multi.includes(id) ? multi.filter((x) => x !== id) : [...multi, id],
    choosing: true,
    active: '',
    menu: '',
    search: false,
  })
}
export function branch(parents = [activeRoot()], position?: { x: number; y: number }) {
  const pid = home(parents[0])
  if (!pid) return
  if (parents.every((key) => isMemory(nodeById(key)))) parents = [activeRoot(pid), ...parents]
  const id = newSession(parents, position, '新会话', pid)
  openChat(id)
  if (!see().focusId) setMapFold(pid, false)
}
export function remove(id: string) {
  if (useModel.getState().busy === id || isRoot(nodeById(id))) return
  const memory = isMemory(nodeById(id))
  if (see().focusId === id) show({ focusId: '' })
  if (see().active === id && history.state?.conversation)
    history.replaceState(null, '', location.href)
  flow().removeNode(id)
  chat().removeConversation(id)
  if (!see().active || see().active === id) closePanel()
  dialog('')
  say(memory ? '记忆块和连线已删除，原会话保留。' : '会话和相关连线已删除，已摘录的记忆保留。')
}
export function saveBackup() {
  download(false)
}
export function saveCanvas() {
  download(true)
}
export function backupText(all: boolean) {
  const graph = readBoard()
  return all
    ? encodeCanvas(graph, mapFolds.getState().ids)
    : encodeBackup(singleProject(graph, dbState.getState().id))
}
async function download(all: boolean) {
  show({ menu: '' })
  try {
    const graph = readBoard()
    const project = dbState.getState().id
    const text = backupText(all)
    const name = all ? '全部项目' : projectRoot(graph.nodes, project)!.data.topic
    const filename =
      (name.slice(0, 80).replace(/[^\w\u4e00-\u9fa5.-]/g, '_') || '项目') + '-叙图.json'
    if (widget) {
      if (!(await saveHostFile(filename, text, 'application/json').catch(() => false)))
        dialog('copyBackup', all ? 'all' : 'single')
      return
    }
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 6000)
    if (
      !all &&
      graph.edges.some(
        (e) =>
          home(e.source) !== home(e.target) &&
          (home(e.source) === project || home(e.target) === project),
      )
    )
      say('已导出当前项目。要保留跨项目连线，请选「导出整个画布」。')
  } catch (e) {
    say((e as Error).message)
  }
}
export const modes = {
  full: '动态全文',
  summary: '手写摘要',
  selected: '指定消息',
  snapshot: '固定快照',
  reference: '仅关联',
}
// Disambiguate duplicate titles for the UI only. Keep original titles in model inputs and backups.
let labelsFor: ReturnType<typeof flow>['nodes'] | undefined
let labels = new Map<string, string>()
export function names(id: string) {
  const nodes = flow().nodes
  if (nodes !== labelsFor) {
    const counts = new Map<string, number>()
    for (const { data } of nodes) counts.set(data.topic, (counts.get(data.topic) ?? 0) + 1)
    const order = new Map<string, number>()
    const roots = nodes.filter(isRoot)
    labels = new Map(
      nodes.map((n) => {
        const title = n.data.topic
        const pid = owner(n)
        const key = (isMemory(n) ? 'memory/' : 'chat/') + pid
        const index = (order.get(key) ?? 0) + 1
        if (!isRoot(n)) order.set(key, index)
        const prefix = isRoot(n)
          ? '项目 ' + (roots.indexOf(n) + 1)
          : (isMemory(n) ? '记忆 ' : '') + String(index).padStart(2, '0')
        return [n.id, counts.get(title)! > 1 ? prefix + ' · ' + title : title]
      }),
    )
    labelsFor = nodes
  }
  return labels.get(id) || '未命名会话'
}
