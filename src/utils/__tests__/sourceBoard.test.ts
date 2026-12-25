import { describe, it, expect, beforeEach } from 'vitest'
import { addSources, agentItems, webItems } from '../../sourceBoard'
import { addProject, dbState } from '../../storage'
import { emptyBoard, isRoot, owner } from '../projectGraph'
import { loadBoard, readBoard, emptyProject, connect } from '../../project'
import { resolveContext } from '../inheritance'
import { encodeCanvas, decodeCanvas } from '../backup'
import { planImport, applyUpdates } from '../projectImport'
import { parseChats } from '../importChats'
const page = { title: '来自标签页', conversationId: 'first' }
const selected = {
  id: 'threadA',
  title: '会话一',
  projectId: 'codex-12',
  projectName: '项目一',
  messages: [
    { role: 'user' as const, content: 'q' },
    { role: 'assistant' as const, content: 'a' },
  ],
}
beforeEach(() => {
  loadBoard(emptyBoard())
  dbState.setState({ projects: [], id: '' })
  addProject(emptyProject('目标'))
})
describe('existing conversations', () => {
  it('stores a link once, accepts a manual excerpt, and keeps independent project boundaries', () => {
    const { nodeId } = addSources(webItems([page]), '')
    expect(readBoard().conversations[nodeId].messages).toHaveLength(0)
    expect(addSources(webItems([page]), '').skipped).toBe(1)
    expect(addSources(webItems([{ ...page, text: '选中段落' }]), '').updated).toBe(1)
    expect(addSources(webItems([{ ...page, text: '选中段落' }]), '').skipped).toBe(1)
    expect(readBoard().conversations[nodeId].messages.map((x) => x.content)).toEqual(['选中段落'])
    const dest = addProject(emptyProject('第二个项目'))
    expect(addSources(webItems([page]), dest).added).toBe(1)
    const before = readBoard()
    expect(() => addSources(webItems([{ ...page, conversationId: 'new' }, page]), '')).toThrow(
      /多个位置/,
    )
    expect(readBoard()).toEqual(before)
  })
  it('allows archive text to populate an empty linked chat without changing its ID', () => {
    const { nodeId: id, focus } = addSources(webItems([page]), '')
    const next = parseChats([
      {
        conversation_id: 'first',
        title: '文本版',
        messages: [{ role: 'user', content: '第一句' }],
      },
    ])
    const b = readBoard()
    const plan = planImport(b, focus, next)
    expect(plan.updates.has(id)).toBe(true)
    expect(applyUpdates(b, plan).conversations[id].messages[0].content).toBe('第一句')
  })
  it('groups Codex by stable ID and preserves nodes and links while appending new messages', () => {
    const result = addSources(
      agentItems([selected, { ...selected, id: 'threadB', title: '会话二' }]),
      '',
    )
    const b = readBoard()
    expect(result.projects).toBe(1)
    expect(b.nodes.filter((n) => isRoot(n))).toHaveLength(2)
    const target = b.nodes.find((n) => n.data.external?.conversationId === 'threadB')!
    expect(owner(target)).toEqual(result.focus)
    expect(connect(result.nodeId, target.id)).toBe(true)
    const patch = agentItems([
      { ...selected, messages: [...selected.messages, { role: 'assistant', content: '新话题' }] },
    ])
    expect(addSources(patch, '').updated).toBe(1)
    expect(addSources(patch, '').skipped).toBe(1)
    const restored = decodeCanvas(encodeCanvas(readBoard(), [])).data
    expect(
      resolveContext(restored, target.id).sources.some((s) => s.content.includes('新话题')),
    ).toBe(true)
    expect(restored.nodes.find((n) => n.id === target.id)?.data.external?.provider).toBe('codex')
  })
  it('keeps the browser project root separate from a same-named Codex project', () => {
    const web = addSources(
      webItems([
        { projectId: 'g-p-test', title: selected.projectName },
        { ...page, projectId: 'g-p-test' },
      ]),
      '',
    )
    const local = addSources(agentItems([selected]), '')
    expect(web.focus).not.toEqual(local.focus)
    expect(web.projects).toBe(1)
    expect(web.added).toBe(1)
  })
})
