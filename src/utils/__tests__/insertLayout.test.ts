import { describe, expect, it } from 'vitest'
import type { ChatNode } from '../../types/flow'
import { placeInsertion } from '../insertLayout'

function card(id: string, x: number, y: number): ChatNode {
  return {
    id,
    type: 'chat',
    position: { x, y },
    data: { topic: id, brief: '保留原内容' },
    style: { width: 260, height: 148 },
    dragging: id === 'b',
  }
}

function insert(nodes: ChatNode[]) {
  const before = structuredClone(nodes)
  const placed = placeInsertion(nodes, 'a', 'b', 'c')
  expect(nodes).toEqual(before)
  expect(placed.map((n) => n.id)).toEqual(before.map((n) => n.id))
  for (const [i, n] of placed.entries()) {
    expect(n.data).toBe(nodes[i].data)
    if (n.id === 'b') expect(n.dragging).toBe(false)
    if (n.id === 'a') expect(n).toBe(nodes[i])
    for (const other of placed.slice(0, i)) {
      expect(
        Math.abs(n.position.x - other.position.x) >= 260 ||
          Math.abs(n.position.y - other.position.y) >= 148,
      ).toBe(true)
    }
  }
  return Object.fromEntries(placed.map((n) => [n.id, n.position]))
}

describe('placeInsertion', () => {
  it('centers the dragged card between two original positions without shifting a spacious row', () => {
    const row = [card('c', 740, 100), card('a', 20, -100), card('next', 1100, 100)]
    const p = insert([...row, card('b', 9999, -500)])
    expect(p.b).toEqual({ x: 380, y: 0 })
    for (const n of row) expect(p[n.id]).toEqual(n.position)
    expect(insert([...row, card('b', 20, -100)])).toEqual(p)
  })

  it('shifts only colliding successors by a shared offset, even when stored out of order', () => {
    const p = insert([
      card('far', 2100, 0),
      card('f', 1060, 15),
      card('d', 700, 0),
      card('a', 0, 0),
      card('c', 360, 0),
      card('b', 500, 8),
      card('other', 720, 210),
    ])
    expect([p.a.x, p.b.x, p.c.x]).toEqual([0, 360, 720])
    expect(p.d.x - p.c.x).toBe(340)
    expect(p.f).toEqual({ x: 1420, y: 15 })
    expect(p.other).toEqual({ x: 720, y: 210 })
    expect(p.far.x).toBe(2100)
  })

  it('makes only a small adjustment for a gap barely short of the needed width', () => {
    const p = insert([card('a', 0, 0), card('b', 500, 50), card('c', 540, 0)])
    expect(p.c.x).toBe(560)
    expect(p.b.x).toBe(280)
  })

  it('uses free room on the same row before choosing another lane', () => {
    const p = insert([card('a', 0, 0), card('b', 0, 200), card('c', 1440, 0), card('block', 720, 0)])
    expect(p.block.x).toBe(720)
    expect(p.c.x).toBe(1440)
    expect(p.b.y).toBe(0)
    expect(p.b.x).toBeGreaterThan(p.a.x)
    expect(p.b.x).toBeLessThan(p.c.x)
  })

  it('finds a clear nearby lane when the midpoint is occupied', () => {
    const p = insert([
      card('a', 0, 0),
      card('b', -400, 0),
      card('c', 720, 0),
      card('block', 360, 0),
      card('below', 360, 190),
    ])
    expect(p.b.x).toBe(360)
    expect(p.b.y).toBeLessThan(-148)
    expect(p.c.x).toBe(720)
    expect(p.block.y).toBe(0)
    expect(p.below.y).toBe(190)
  })

  it('mirrors horizontal insertion for a right-to-left edge', () => {
    const p = insert([card('a', 200, 0), card('b', 0, 0), card('c', -160, 0), card('d', -520, 0)])
    expect([p.a.x, p.b.x, p.c.x, p.d.x]).toEqual([200, -160, -520, -880])
  })

  it.each([1, -1])('inserts vertically with no changes to an adjacent column (sign %s)', (sign) => {
    const p = insert([
      card('a', 60, 0),
      card('b', 500, 500),
      card('c', 80, 200 * sign),
      card('d', 80, 420 * sign),
      card('side', 440, 400 * sign),
    ])
    expect(p.b).toEqual({ x: 70, y: 200 * sign })
    expect(p.c).toEqual({ x: 80, y: 400 * sign })
    expect(p.d).toEqual({ x: 80, y: 620 * sign })
    expect(p.side).toEqual({ x: 440, y: 400 * sign })
  })

  it('leaves the board alone for missing or repeated IDs', () => {
    const nodes = [card('a', 0, 0), card('c', 360, 0)]
    expect(placeInsertion(nodes, 'a', 'missing', 'c')).toBe(nodes)
    expect(placeInsertion(nodes, 'a', 'c', 'c')).toBe(nodes)
  })
})
