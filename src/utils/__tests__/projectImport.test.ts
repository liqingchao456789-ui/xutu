import { describe, it, expect } from 'vitest'
import { addChats, emptyProject, loadBoard, readBoard } from '../../project'
import { appendGraph, emptyBoard } from '../projectGraph'
import { splitSession } from '../splitSession'
import { encodeCanvas, decodeCanvas } from '../backup'
import { parseChatExports, parseChats, type External } from '../importChats'
import {
  applyUpdates,
  matchingTargets,
  planImport,
  sourceGroups,
  initialSelection,
} from '../projectImport'
const projectId = 'g-p-notes'
const host: External = { provider: 'chatgpt', projectId }
const text = (content: string, role = 'user') => ({ content, role })
const raw = (id = 'topic-1', project = projectId) => ({
  conversation_id: id,
  project_id: project,
  title: '同名',
  messages: [text('问题'), text('回答', 'assistant')],
})
const extended = { ...raw(), messages: [...raw().messages, text('下一问')] }
function setup() {
  const p = appendGraph(emptyBoard(), emptyProject('甲'), 'a').data
  const both = appendGraph(p, emptyProject('乙'), 'b').data
  loadBoard(both)
  const [id] = addChats(parseChats(raw()), 'a')
  return { id, board: readBoard() }
}
describe('Import project groups', () => {
  it('associates split JSON files and independent project catalogs by ID, never by name', () => {
    const rows = parseChatExports([
      [raw(), raw('topic-2', 'p2')],
      [
        { id: 'topic-3', title: '同名', messages: [text('单独')] },
        { ...raw('topic-4'), project_id: undefined, gizmo_id: projectId },
      ],
      {
        projects: [
          { id: projectId, name: '课程' },
          { id: 'p2', name: '课程' },
        ],
      },
    ])
    const groups = sourceGroups(rows)
    expect(groups).toHaveLength(2)
    expect(groups.map((g) => g.title)).toEqual(['课程', '课程'])
    expect(initialSelection(rows, host)).toMatchObject({ matched: true, indexes: [0, 3] })
    expect(initialSelection(rows, { provider: 'chatgpt', conversationId: 'topic-2' }).indexes).toEqual([
      1,
    ])
    expect(initialSelection(rows, { provider: 'chatgpt', conversationId: 'topic-3' }).indexes).toEqual([
      2,
    ])
    expect(initialSelection(rows, { ...host, projectId: 'not-present' }).indexes).toEqual([])
    expect(initialSelection(rows).indexes).toEqual([])
  })
  it('honors opt-in project membership lists and leaves ambiguous entries ungrouped', () => {
    const rows = parseChatExports([
      [raw('first'), raw('both'), raw('other')].map((c) => ({ ...c, project_id: undefined })),
      {
        projects: [
          { id: projectId, name: '第一组', conversation_ids: ['first', 'both'] },
          { id: 'p2', name: '第二组', conversations: [{ conversation_id: 'both' }, 'other'] },
        ],
      },
    ])
    expect(rows.map((c) => c.external?.projectId)).toEqual([projectId, undefined, 'p2'])
    expect(initialSelection(rows, host).indexes).toEqual([0])
  })

  it('reads explicit project objects, nested conversations and ordered duplicate snapshots', () => {
    const a = { ...raw(), project_id: undefined }
    const rows = parseChatExports([
      { projects: [{ id: projectId, title: '甲', conversations: [a] }] },
      {
        conversations: [{ ...extended, project_id: undefined, project: { id: projectId, name: '甲' } }],
      },
      [{ ...raw('other'), project_id: undefined, project_uuid: projectId }],
    ])
    expect(rows).toHaveLength(2)
    expect(rows[0].external).toEqual({ ...host, conversationId: 'topic-1', importedCount: 3 })
    expect(rows[0].projectTitle).toBe('甲')
    expect(initialSelection(rows).indexes).toEqual([0, 1])
    expect(rows[0].messages.at(-1)?.content).toBe('下一问')
  })
  it('leaves unverified gizmo IDs as unselected candidates until a project link or catalog confirms them', () => {
    const fixture = [{ ...raw(), project_id: undefined, gizmo_id: projectId }]
    const rows = parseChats(fixture)
    expect(rows[0].external?.projectId).toBeUndefined()
    expect(sourceGroups(rows)[0].candidate).toBe(true)
    expect(initialSelection(rows).indexes).toEqual([])
    const confirmed = parseChatExports([fixture], host)
    expect(confirmed[0].external?.projectId).toBe(projectId)
    expect(initialSelection(confirmed, host).indexes).toEqual([0])
  })
  it('does not conflate malformed IDs or conflicting versions of a source', () => {
    const rows = parseChatExports([
      [raw(), raw('id?x=1', 'unsafe/path')],
      [{ ...raw(), messages: [text('另一版')] }],
    ])
    expect(rows).toHaveLength(2)
    expect(rows[1].external).toBeUndefined()
    expect(initialSelection(rows, host).indexes).toEqual([])
    const plan = planImport(emptyBoard(), undefined, rows)
    expect(plan.conflicts).toBe(1)
    expect(plan.added).toEqual([rows[1]])
    expect(plan.unidentified).toBe(1)
  })
})
describe('Incremental imports', () => {
  it('appends only new text, retaining local IDs, layout, title and attached edges across backup', () => {
    const { id, board } = setup()
    const local = board.nodes.find((n) => n.id === id)!
    local.data.topic = '本地标题'
    board.edges[0].data = { label: '', mode: 'reference' }
    const copy = decodeCanvas(encodeCanvas(board, [])).data
    const input = parseChats([extended, raw('topic-2')])
    expect(matchingTargets(copy, input, sourceGroups(input)[0])).toEqual(['a'])
    const plan = planImport(copy, 'a', input)
    expect(plan.updates.size).toBe(1)
    expect(plan.added).toEqual([input[1]])
    const next = applyUpdates(copy, plan)
    expect(next.edges).toBe(copy.edges)
    expect(next.nodes.find((n) => n.id === id)).toMatchObject({
      position: local.position,
      data: { topic: '本地标题', external: { importedCount: 3 } },
    })
    expect(next.conversations[id].messages).toEqual([
      ...copy.conversations[id].messages,
      input[0].messages[2],
    ])
    expect(copy.conversations[id].messages).toHaveLength(2)
    expect(planImport(next, 'a', input).unchanged).toBe(1)
    expect(planImport(next, 'b', input).added).toHaveLength(2)
  })
  it('never overwrites changed, locally extended, split, or shortened histories', () => {
    const { id, board } = setup()
    const altered = parseChats([
      { ...extended, messages: [text('别的用户问题'), ...extended.messages.slice(1)] },
    ])
    const plan = planImport(board, 'a', altered)
    expect(plan.conflicts).toBe(1)
    expect(applyUpdates(board, plan)).toBe(board)
    const split = splitSession(board, id, [1], ['第二段'])
    expect(planImport(split.data, 'a', parseChats(extended)).conflicts).toBe(1)
    expect(planImport(board, 'a', parseChats({ ...raw(), messages: [text('问题')] })).conflicts).toBe(1)
    board.conversations[id].messages.push({
      ...board.conversations[id].messages[0],
      id: 'local',
      content: '下一问',
    })
    expect(planImport(board, 'a', parseChats(extended)).conflicts).toBe(1)
  })
  it('refuses ambiguous duplicate bindings in one destination and differentiates local project copies', () => {
    setup()
    const rows = parseChats([raw()])
    addChats(rows, 'a')
    addChats(rows, 'b')
    const board = readBoard()
    expect(matchingTargets(board, rows, sourceGroups(rows)[0])).toEqual(['a', 'b'])
    expect(planImport(board, 'a', rows).conflicts).toBe(1)
    expect(planImport(board, 'b', rows).unchanged).toBe(1)
  })
})
