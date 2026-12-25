import { describe, expect, it } from 'vitest'
import { parseChatExports, type External } from '../importChats'
import { matchProjectArchive } from '../projectArchive'

const page: External = { provider: 'chatgpt', projectId: 'g-p-1' }
const chat: External = { provider: 'chatgpt', conversationId: 'current' }
const both: External = { ...page, ...chat }
const turn = (content: string) => ({ role: 'user', content })
const row = (conversation_id: string, project_id?: string) => ({
  conversation_id,
  project_id,
  title: '同名会话',
  messages: [turn('提问')],
})
const first = row('current', page.projectId)
const other = row('other', 'g-p-2')

describe('page-aware local archive preview', () => {
  it('matches a project or a linked conversation across files, independent of duplicate titles', () => {
    const inputs = [
      [other, first],
      [row('extra'), { ...row('linked'), gizmo_id: page.projectId }],
      {
        projects: [
          { id: page.projectId, name: '同名', conversation_ids: ['extra'] },
          { id: other.project_id, name: '同名' },
        ],
      },
    ]
    for (const host of [page, chat, both]) {
      const match = matchProjectArchive(inputs, host)
      expect(match).toMatchObject({
        matched: true,
        kind: 'project',
        group: { key: 'chatgpt/g-p-1', title: '同名', candidate: false },
        indexes: [1, 2, 3],
      })
      expect(match.rows).toHaveLength(4)
    }
  })

  it('retains the longest consistent snapshot and leaves the input untouched', () => {
    const inputs = [[first], [{ ...first, messages: [turn('提问'), turn('追问')] }]]
    const before = structuredClone(inputs)
    const match = matchProjectArchive(inputs, both)
    expect(match.indexes).toEqual([0])
    expect(match.rows[0].messages.map((m) => m.content)).toEqual(['提问', '追问'])
    expect(inputs).toEqual(before)
  })

  it('does not select a single available project without a matching page', () => {
    for (const host of [
      undefined,
      { provider: 'chatgpt' } as const,
      { ...page, provider: 'claude' } as const,
      { ...chat, conversationId: 'missing' },
      { ...page, projectId: 'missing' },
    ]) {
      expect(matchProjectArchive([[first]], host)).toMatchObject({
        matched: false,
        kind: 'none',
        indexes: [],
        reason: expect.any(String),
      })
    }
  })

  it('keeps gizmo-only groups untrusted even on a matching project URL', () => {
    const inputs = [
      [
        row('unrelated'),
        ...['current', 'second'].map((id) => ({
          ...row(id),
          gizmo_id: page.projectId,
        })),
      ],
    ]
    const match = matchProjectArchive(inputs, page)
    expect(match).toMatchObject({ kind: 'none', matched: false, indexes: [] })
    expect(match.reason).toContain('gizmo_id')
    expect(match.rows[1].candidateId).toBe(page.projectId)
    for (const host of [chat, both]) {
      expect(matchProjectArchive(inputs, host)).toMatchObject({
        kind: 'conversation',
        indexes: [1],
        matched: false,
      })
    }
    // Explicit manual import still supports its original hint-based matching.
    expect(parseChatExports(inputs, page)[1].external?.projectId).toBe(page.projectId)
  })

  it('allows only an exact conversation when its project cannot be confirmed', () => {
    const match = matchProjectArchive([[other, row('current'), row('third')]], chat)
    expect(match).toMatchObject({ kind: 'conversation', matched: false, indexes: [1] })
    expect(match.group).toBeUndefined()
  })

  it('does not infer a project from a conflicted conversation or contradictory URL', () => {
    for (const inputs of [
      [[first, { ...first, messages: [turn('另一版')] }, row('extra', page.projectId)]],
      [[first, { ...first, project_id: 'g-p-2' }]],
      [[{ ...first, project: { id: 'g-p-2' } }]],
      [[first], { projects: [{ id: 'g-p-2', conversation_ids: ['current'] }] }],
      [
        [row('current')],
        {
          projects: [
            { id: page.projectId, conversations: ['current'] },
            { id: 'g-p-2', conversation_ids: ['current'] },
          ],
        },
      ],
      [{ projects: [{ id: 'g-p-2', conversations: [first], conversation_ids: [] }] }],
    ]) {
      expect(matchProjectArchive(inputs, chat)).toMatchObject({
        kind: 'conflict',
        matched: false,
        indexes: [],
      })
    }
    expect(
      matchProjectArchive([[first, other]], { ...both, projectId: other.project_id }),
    ).toMatchObject({ kind: 'conflict', matched: false, indexes: [] })
  })

  it('excludes conflicting and unidentified siblings without losing verified conversations', () => {
    const duplicate = row('duplicate', page.projectId)
    const inputs = [
      [first, duplicate, { ...duplicate, messages: [turn('别的版本')] }, row('', page.projectId)],
    ]
    const match = matchProjectArchive(inputs, page)
    expect(match).toMatchObject({ kind: 'project', matched: true, indexes: [0] })
    expect(match.reason).toContain('2 段')
    expect(matchProjectArchive([[row('', page.projectId)]], page).kind).toBe('none')
    expect(
      matchProjectArchive([[duplicate, { ...duplicate, messages: [turn('不同')] }]], page).kind,
    ).toBe('conflict')
  })

  it('preserves parser errors when no messages can be imported', () => {
    expect(() => matchProjectArchive([[]], page)).toThrow('没有可导入')
  })
})
