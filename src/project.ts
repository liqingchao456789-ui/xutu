import { nanoid } from 'nanoid'
import { useFlowStore } from './stores/flowStore'
import { useChatStore } from './stores/chatStore'
import type { ChatNode, TopicEdge } from './types/flow'
import type { WorkspaceData } from './types/workspace'
import type { ImportedChat } from './utils/importChats'
import { calculateAutoLayoutPositions, calculateMergePosition } from './utils/nodeLayout'
import { bounds, isRoot, owner, projectRoot } from './utils/projectGraph'
import { canWire } from './utils/inheritance'

export const size = { width: 260, height: 148 }
export const flow = useFlowStore.getState
export const chat = useChatStore.getState
export function readBoard(): WorkspaceData {
  return { nodes: flow().nodes, edges: flow().edges, conversations: chat().conversations }
}
export function loadBoard(data: WorkspaceData) {
  useFlowStore.setState({ nodes: data.nodes, edges: data.edges })
  chat().setConversations(data.conversations)
}
export function connect(source: string, target: string) {
  if (!canWire(readBoard(), source, target)) return false
  flow().addEdge(source, target, '')
  return true
}
export function arrange(only?: string) {
  const { nodes, edges } = flow()
  const groups = nodes.filter(isRoot)
  const layout = new Map<string, { x: number; y: number }>()
  let top = 0
  for (const root of groups) {
    const pid = owner(root)
    if (only && pid !== only) continue
    const group = nodes.filter((n) => owner(n) === pid)
    const ids = new Set(group.map((n) => n.id))
    const internal = edges.filter((e) => ids.has(e.source) && ids.has(e.target))
    const positions = calculateAutoLayoutPositions(group, internal, {
      horizontalGap: 98,
      verticalGap: 54,
    })
    const box = bounds(group.map((n) => ({ ...n, position: positions[n.id] })))
    const anchor = only ? bounds(group) : { left: 0, top }
    let y = anchor.top
    // Auto-arranging a single imported project must not move an existing group.
    if (only) {
      for (const n of nodes
        .filter((n) => !ids.has(n.id))
        .sort((a, b) => a.position.y - b.position.y)) {
        if (
          n.position.x + 300 > anchor.left &&
          n.position.x < anchor.left + box.right - box.left + 40 &&
          n.position.y + 190 > y &&
          n.position.y < y + box.bottom - box.top + 42
        )
          y = n.position.y + 260
      }
    }
    for (const n of group)
      layout.set(n.id, {
        x: anchor.left + positions[n.id].x - box.left,
        y: y + positions[n.id].y - box.top,
      })
    top += box.bottom - box.top + 128
  }
  flow().setNodes(nodes.map((n) => (layout.has(n.id) ? { ...n, position: layout.get(n.id)! } : n)))
}
export function newSession(
  parents: string[],
  xy?: { x: number; y: number },
  title = '新会话',
  projectId?: string,
) {
  const base = flow().nodes.filter((n) => parents.includes(n.id))
  const pid = projectId ?? owner(base[0])
  if (!base.length || !projectRoot(flow().nodes, pid)) throw Error('请选择会话所属项目')
  const p = xy ? { ...xy } : calculateMergePosition(base)
  if (!xy) {
    while (
      flow().nodes.some(
        (n) =>
          Math.abs(n.position.x - p.x) < size.width + 18 &&
          Math.abs(n.position.y - p.y) < size.height + 25,
      )
    )
      p.y += 202
  }
  const id = flow().addChatNode(p, {
    topic: title,
    created: Date.now(),
    ...(pid ? { projectId: pid } : {}),
  })
  chat().initConversation(id)
  for (const n of base) flow().addEdge(n.id, id, '')
  return id
}
export function addChats(rows: ImportedChat[], projectId = '') {
  const data = readBoard()
  const { nodes, edges, conversations } = {
    nodes: data.nodes.slice(),
    edges: data.edges.slice(),
    conversations: { ...data.conversations },
  }
  const root = projectRoot(nodes, projectId)!
  const bottom = Math.max(...nodes.map((n) => n.position.y))
  const ids: string[] = []
  rows.forEach((r, i) => {
    const id = nanoid()
    ids.push(id)
    const added = node(id, r.title, root.position.x + 360, bottom + 200 * (i + 1), 'archive')
    if (r.external) added.data.external = r.external
    if (projectId) added.data.projectId = projectId
    nodes.push(added)
    edges.push(edge(root.id, id))
    conversations[id] = { nodeId: id, messages: r.messages, isStreaming: false }
  })
  loadBoard({ nodes, edges, conversations })
  return ids
}
function node(
  id: string,
  topic: string,
  x: number,
  y: number,
  icon?: string,
  brief?: string,
): ChatNode {
  return {
    id,
    type: 'chat',
    data: { topic, created: Date.now(), icon, brief },
    position: { x, y },
    style: { ...size },
  }
}
function edge(source: string, target: string): TopicEdge {
  return {
    id: nanoid(),
    source,
    target,
    sourceHandle: 'right',
    targetHandle: 'left',
    type: 'topic',
    data: { label: '' },
  }
}
export function emptyProject(title: string, brief = ''): WorkspaceData {
  return {
    nodes: [node('root', title, 0, 202, 'root', brief)],
    edges: [],
    conversations: { root: { nodeId: 'root', messages: [], isStreaming: false } },
  }
}
export function example() {
  const data = emptyProject('对话工作台', '把会话放在画布上，用连线选择后续对话能读取的内容。')
  const rows: [string, string, string, number, number, string[], string[]][] = [
    [
      'stay',
      '历史会话导入',
      'archive',
      365,
      0,
      ['root'],
      [
        '之前在 ChatGPT 里聊过很多次，怎么放进同一个项目？',
        '可以从导出记录里选几段相关会话，每段保留原始标题和完整的文本记录。',
        '如果之前的回复重新生成过呢？',
        '导入当前分支的文字。一段会话生成一个块，默认连到项目起点。',
      ],
    ],
    [
      'walk',
      '上下文继承规则',
      'notes',
      365,
      205,
      ['root'],
      [
        '我希望有些聊天只做参考，后面的对话不用读。',
        '可以把那条线改为「仅关联」，保留图上的位置。',
        '如果有两条线都指向相同内容呢？',
        '每次提问时沿连线向前查找。多条路径经过的共同来源只读取一次。',
      ],
    ],
    [
      'taste',
      '会话检索',
      'notes',
      365,
      410,
      ['root'],
      [
        '有时候只记得某句原话，标题早就忘了。',
        '在项目里同时搜索标题和消息正文，选中结果后直接跳到那条消息。',
      ],
    ],
    [
      'plan',
      '合并两段已有对话',
      'notes',
      730,
      98,
      ['stay', 'walk'],
      [
        '怎么把两段已有对话接到一起？',
        '可以先选中这两段会话，再点「合并到新会话」。原来的两段会保留，新会话可以同时读取它们。',
        '共同的背景会给模型发两遍吗？',
        '**共同来源只会发送一次。** 比如两段会话都从同一份项目说明出发，这份说明只会出现一次。\n\n如果想进一步缩小范围，可以点开其中一条连线，选择「指定消息」，只勾选你需要的几条回复。\n\n发送前，点「预览」就能看到模型这次会读到的内容。',
      ],
    ],
    [
      'local',
      '定位一条历史消息',
      'notes',
      730,
      312,
      ['walk', 'taste'],
      [
        '找到了上周关于记忆的讨论，怎么回到当时的上下文？',
        '点搜索结果打开原文，画布会同时标出这段会话用到了哪些来源。',
      ],
    ],
  ]
  for (const [id, name, icon, x, y, parents, texts] of rows) {
    data.nodes.push(node(id, name, x, y, icon))
    parents.forEach((p) => data.edges.push(edge(p, id)))
    data.conversations[id] = {
      nodeId: id,
      isStreaming: false,
      messages: texts.map((content, i) => ({
        id: nanoid(),
        role: i % 2 ? 'assistant' : 'user',
        content,
        timestamp: Date.now() - (texts.length - i) * 60000,
        triggeredBy: '示例',
      })),
    }
  }
  return data
}

export function newPosition(point?: { x: number; y: number }, nodes = flow().nodes) {
  if (!point) return
  const left = point.x - size.width / 2,
    top = point.y - size.height / 2
  // If the click was right next to a card, put the new one beside it.
  const free = (x: number, y: number) =>
    nodes.every(
      (n) =>
        Math.abs(n.position.x - x) >= size.width + 20 ||
        Math.abs(n.position.y - y) >= size.height + 20,
    )
  if (free(left, top)) return { x: left, y: top }
  const options = nodes.flatMap((n) => [
    { x: n.position.x + size.width + 50, y: top },
    { x: n.position.x - size.width - 50, y: top },
    { x: left, y: n.position.y + size.height + 40 },
    { x: left, y: n.position.y - size.height - 40 },
  ])
  const distance = (p: { x: number; y: number }) => Math.hypot(p.x - left, p.y - top)
  return options.sort((a, b) => distance(a) - distance(b)).find((p) => free(p.x, p.y))
}
