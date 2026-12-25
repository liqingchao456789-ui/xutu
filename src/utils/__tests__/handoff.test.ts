import { describe, expect, it } from 'vitest'
import type { WorkspaceData } from '../../types/workspace'
import type { TopicEdgeData } from '../../types/flow'
import { handoffText } from '../handoff'

function fixture() {
  const data: WorkspaceData = { nodes: [], edges: [], conversations: {} }
  for (const id of ['root', 'one', 'two', 'other', 'hidden', 'note', 'blank', 'end']) {
    const projectId = id === 'other' ? 'B' : 'A'
    data.nodes.push({
      type: 'chat',
      id,
      position: { x: 0, y: 0 },
      data: { projectId, topic: id + ' TITLE', brief: id + ' BRIEF' },
    })
    data.conversations[id] = {
      nodeId: id,
      isStreaming: false,
      messages:
        id === 'blank'
          ? []
          : [
              { id: id + '-sys', role: 'system', content: 'SYSTEM SECRET', timestamp: 1 },
              {
                id: id + '-q',
                role: 'user',
                content: id + ' QUESTION',
                timestamp: 2,
                triggeredBy: 'PRIVATE NAME',
              },
              { id: id + '-a', role: 'assistant', content: id + ' ANSWER', timestamp: 3 },
            ],
    }
  }
  const note = data.nodes.find((n) => n.id === 'note')!
  note.data.memory = { text: 'MEMORY TEXT', sourceId: 'hidden', sourceTitle: 'HIDDEN ATTRIBUTION' }
  function wire(source: string, target: string, mode: Partial<TopicEdgeData> = {}) {
    data.edges.push({ id: source + '--' + target, source, target, data: { label: '', ...mode } })
  }
  wire('root', 'one')
  wire('one', 'end')
  wire('root', 'end')
  wire('other', 'end', { mode: 'selected', messageIds: ['other-a'] })
  wire('two', 'end', { mode: 'summary' })
  wire('note', 'end')
  wire('hidden', 'end', { enabled: false })
  return data
}

describe('handoffText', () => {
  it('supplements the current original chat without repeating its history', () => {
    const board = fixture()
    const scope = { mode: 'upstream', id: 'end' } as const
    const draft = handoffText(board, scope)
    expect(draft).toContain('one QUESTION')
    expect(draft).toContain('other ANSWER')
    expect(draft).toContain('MEMORY TEXT')
    expect(draft.match(/root BRIEF/g)).toHaveLength(1)
    expect(draft).not.toMatch(/end TITLE|end QUESTION|end ANSWER|other QUESTION|hidden|SECRET/)
    board.nodes.find((n) => n.id === 'end')!.data.localOnly = true
    expect(handoffText(board, scope)).toBe('')
  })
  it('resolves enabled grants and a shared project brief, excluding unrelated data and system messages', () => {
    const text = handoffText(fixture(), { mode: 'context', id: 'end' })
    expect(text.match(/root BRIEF/g)).toHaveLength(1)
    expect(text).toContain('one QUESTION')
    expect(text).toContain('other ANSWER')
    expect(text).toContain('two BRIEF')
    expect(text).toContain('MEMORY TEXT')
    expect(text).toContain('end ANSWER')
    expect(text).not.toMatch(
      /other TITLE|other QUESTION|two TITLE|two ANSWER|hidden|HIDDEN|SECRET|PRIVATE|回答当前/,
    )
  })
  it('preserves frozen content without consulting later text or the current source title', () => {
    const data = fixture()
    const wire = data.edges.find((e) => e.source === 'note')!
    wire.data = { label: '', mode: 'snapshot', snapshot: 'PAST VERSION' }
    const text = handoffText(data, { mode: 'context', id: 'end' })
    expect(text).toContain('PAST VERSION')
    expect(text).not.toMatch(/MEMORY TEXT|note TITLE/)
  })
  it('applies local isolation in context mode and never imports additional upstream data in local mode', () => {
    const data = fixture()
    const text = handoffText(data, { mode: 'local', id: 'end' })
    expect(text).toContain('end TITLE')
    expect(text).toContain('end QUESTION')
    expect(text).toContain('end ANSWER')
    expect(text).not.toMatch(/one|MEMORY|other|root|BRIEF|SECRET|PRIVATE/)
    data.nodes.find((n) => n.id === 'end')!.data.localOnly = true
    expect(handoffText(data, { mode: 'context', id: 'end' })).toEqual(text)
  })
  it('exports only a memory title and body even if it has invalid legacy chat messages', () => {
    const data = fixture()
    const text = handoffText(data, { mode: 'local', id: 'note' })
    expect(text).toContain('note TITLE')
    expect(text).toContain('MEMORY TEXT')
    expect(text).not.toMatch(/QUESTION|ANSWER|HIDDEN|BRIEF|SECRET|PRIVATE/)
    expect(handoffText(data, { mode: 'context', id: 'note' })).toEqual(text)
  })
  it('keeps the project scope explicit and excludes every unchecked, foreign and root block', () => {
    const data = fixture()
    const selected = {
      mode: 'project' as const,
      projectId: 'A',
      ids: new Set(['root', 'note', 'end', 'other', 'missing']),
    }
    const text = handoffText(data, selected)
    expect(text).toContain('MEMORY TEXT')
    expect(text).toContain('end QUESTION')
    expect(text).not.toMatch(/other|one|root|hidden|HIDDEN|BRIEF|SECRET|PRIVATE/)
    expect(handoffText(data, { ...selected, ids: new Set() })).toBe('')
  })
  it('disallows empty content but supports a new conversation with usable upstream context', () => {
    const data = fixture()
    for (const id of ['blank', 'root', 'missing', ''])
      expect(handoffText(data, { mode: 'context', id })).toBe('')
    data.edges.push({ id: 'note-blank', source: 'note', target: 'blank' })
    expect(handoffText(data, { mode: 'context', id: 'blank' })).toContain('MEMORY TEXT')
    expect(handoffText(data, { mode: 'local', id: 'blank' })).toBe('')
  })
  it('keeps code blocks and image syntax inside a literal Markdown excerpt', () => {
    const data = fixture()
    data.conversations.end.messages[2].content = '````\n![image](https://example.invalid)\n````'
    const text = handoffText(data, { mode: 'local', id: 'end' })
    expect(text).toContain('\n`````text\n')
    expect(text.endsWith('\n`````')).toBe(true)
  })
})
