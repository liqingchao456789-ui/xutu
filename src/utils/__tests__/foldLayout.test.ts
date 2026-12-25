import { describe, it, expect } from 'vitest'
import {
  arrivalOverlaps,
  foldLayout,
  placementNodes,
  shiftNodes,
  unproject,
  type Shifts,
} from '../foldLayout'
import { placeVisibleInsertion } from '../insertLayout'
import { capturePlace, placeCamera, validBookmark } from '../canvasPlace'
import { spaceLabels } from '../overviewLabels'
import { owner, isRoot, bounds } from '../projectGraph'
import type { ChatNode } from '../../types/flow'
const card = (projectId: string, id: string, x: number, y: number, root = false): ChatNode => ({
  id,
  type: 'chat',
  position: { x, y },
  data: { projectId, topic: '同名', projectRoot: root },
})
const group = (id: string, x: number, y: number) => [
  card(id, id, x, y, true),
  card(id, id + '-1', x + 352, y - 102),
  card(id, id + '-2', x + 352, y + 102),
]
const original = [...group('a', 0, 0), ...group('b', 800, 0), ...group('c', 1680, 0)]
const at = (rows: ChatNode[], id: string) => rows.find((n) => n.id === id)!.position
const visible = (nodes: ChatNode[], ids: string[]) =>
  nodes.filter((n) => isRoot(n) || !ids.includes(owner(n)))
function separate(nodes: ChatNode[], ids: string[]) {
  const boxes = nodes
    .filter(isRoot)
    .map((root) => bounds(visible(nodes, ids).filter((n) => owner(n) === owner(root))))
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(0, i))
      expect(a.left >= b.right || b.left >= a.right || a.top >= b.bottom || b.top >= a.bottom).toBe(
        true,
      )
}
describe('project fold projection', () => {
  it('closes both sides around the clicked root without touching hidden cards, then restores the layout', () => {
    const snap = structuredClone(original)
    const collapsed = foldLayout(original, ['b'], 'b')
    const displayed = shiftNodes(original, collapsed)
    expect(at(displayed, 'b')).toEqual(at(original, 'b'))
    expect(at(displayed, 'a').x).toBeGreaterThan(at(original, 'a').x)
    expect(at(displayed, 'c').x).toBeLessThan(at(original, 'c').x - 300)
    separate(displayed, ['b'])
    const restore = foldLayout(original, [], 'b', collapsed)
    expect(shiftNodes(original, restore)).toEqual(original)
    expect(shiftNodes(displayed, collapsed, true)).toEqual(original)
    expect(original).toEqual(snap)
  })
  it('compacts a vertical stack and preserves the internal offsets of memory and chat cards', () => {
    const rows = [...group('a', 0, -930), ...group('b', 0, 10), ...group('c', 0, 900)]
    rows[1].data.memory = { text: '样例' }
    const shifts = foldLayout(rows, ['b'], 'b')
    const shown = shiftNodes(rows, shifts)
    expect(at(shown, 'a').y).toBeGreaterThan(-930)
    expect(at(shown, 'c').y).toBeLessThan(900)
    for (const n of shown) {
      expect(unproject(n.position, owner(n), shifts)).toEqual(at(rows, n.id))
    }
    expect(at(shown, 'a-1').y - at(shown, 'a').y).toBe(-102)
    expect(at(shown, 'c-2').x - at(shown, 'c').x).toBe(352)
    separate(shown, ['b'])
  })
  it('prevents a moved hidden card colliding with another project on expansion', () => {
    const nodes = [...group('x', 100.5, -303.5), ...group('y', 452.5, -201.5)]
    const old = foldLayout(nodes, ['x'], 'x')
    const now = foldLayout(nodes, [], 'x', old)
    const open = shiftNodes(nodes, now)
    expect(at(open, 'x')).toEqual(at(nodes, 'x'))
    separate(open, [])
  })
  it('reserves space for newly discovered sessions only when visible groups would collide', () => {
    const shifts = foldLayout(original, ['b'], 'a')
    const displayed = shiftNodes(original, shifts)
    const b = at(displayed, 'b')
    const arrival = card('a', 'arrives', b.x, b.y)
    const next = [...original, arrival]
    expect(arrivalOverlaps(original, next, ['b'], shifts)).toBe(true)
    const opened = shiftNodes(next, foldLayout(next, ['b'], 'a', shifts))
    separate(opened, ['b'])
    expect(at(opened, 'a')).toEqual(at(displayed, 'a'))
    expect(arrivalOverlaps(original, [...original, card('b', 'hidden', 0, 0)], ['b'], shifts)).toBe(
      false,
    )
    expect(arrivalOverlaps(original, [...original, card('a', 'far', 7000, 0)], ['b'], shifts)).toBe(
      false,
    )
  })
  it('places cards in the projected gap, excluding hidden neighbours and respecting shifted roots', () => {
    const shifts = foldLayout(original, ['a', 'b'], 'c')
    const displayed = shiftNodes(original, shifts)
    const obstacles = placementNodes(original, 'b', ['a', 'b'], shifts)
    expect(obstacles.map((n) => n.id)).not.toContain('a-2')
    expect(at(obstacles, 'b-1')).toEqual(at(original, 'b-1'))
    expect(at(obstacles, 'c')).toEqual(unproject(at(displayed, 'c'), 'b', shifts))
  })
  it('keeps hidden sessions with their displaced project root after an insertion', () => {
    const nodes = [
      card('p', 'a', 0, 0, true),
      card('p', 'b', 10, 500),
      card('p', 'c', 360, 0),
      card('q', 'q', 730, 0, true),
      card('q', 'hidden', 360, 0),
    ]
    const after = placeVisibleInsertion(nodes, 'a', 'b', 'c', ['q'])
    expect(at(after, 'b')).toEqual({ x: 360, y: 0 })
    expect(at(after, 'q').x).toBe(1090)
    expect(at(after, 'hidden').x - at(after, 'q').x).toBe(-370)
  })
  it('is stable during rapid repeated toggles, even when other groups are already collapsed', () => {
    const base = foldLayout(original, ['a', 'c'], 'c')
    let shifts = base
    for (let i = 0; i < 80; i++) {
      const next = foldLayout(original, ['a', 'b', 'c'], 'b', shifts)
      shifts = foldLayout(original, ['a', 'c'], 'b', next)
    }
    expect(shiftNodes(original, shifts)).toEqual(shiftNodes(original, base))
  })
  it('handles mixed stacks, interleaved projects, arbitrary negative coordinates and partial expansion', () => {
    const rows = Array.from({ length: 25 }, (_, i) =>
      group('p' + i, (i % 5) * 510 - 930, Math.floor(i / 5) * 295 - 780),
    ).flat()
    let shifts: Shifts = new Map()
    for (let k = 0; k < 10; k++) {
      const ids = Array.from({ length: 25 }, (_, i) => i)
        .filter((i) => (i + k) % 3 !== 0)
        .map((i) => 'p' + i)
      shifts = foldLayout(rows, ids, 'p' + k, shifts)
      separate(shiftNodes(rows, shifts), ids)
    }
    expect(foldLayout([], []).size).toBe(0)
    expect(foldLayout(group('one', 5, 7), ['one']).size).toBe(0)
    expect(foldLayout(original, ['no-longer-here']).size).toBe(0)
  })
})
describe('Codex saved views', () => {
  it('preserves viewport on roundtrip and follows the nearest card when the window or layout changes', () => {
    const camera = { x: -235, y: 276, zoom: 0.8 },
      box = { width: 1050, height: 650 }
    const place = capturePlace(original, 'b', ['a', 'b', 'c'], ['b'], camera, box)!
    expect(placeCamera(place, original, box)).toEqual(camera)
    const shifted = original.map((n) => ({
      ...n,
      position: { x: n.position.x + 200, y: n.position.y + 80 },
    }))
    expect(placeCamera(place, shifted, { width: 1370, height: 778 })).toEqual(camera)
    const row = { ...place, key: '123', name: '测试视图' }
    expect(validBookmark(row)).toBe(true)
    expect(validBookmark({ ...row, preview: [null] })).toBe(false)
    expect(validBookmark({ ...row, zoom: Infinity })).toBe(false)
    expect(validBookmark({ ...row, expanded: [false] })).toBe(false)
    expect(JSON.stringify(place)).not.toContain('同名')
  })
  it('ignores hidden cards and recovers to a project root if the anchor is deleted', () => {
    const box = { width: 800, height: 600 }
    const camera = { x: -82, y: 328, zoom: 1 }
    const place = capturePlace(original, 'a', [], [], camera, box)!
    expect(place.anchor).toBe('a')
    expect(placeCamera({ ...place, anchor: 'deleted' }, original, box)).toEqual({
      zoom: 1,
      x: 270,
      y: 226,
    })
    expect(placeCamera(place, [], box)).toBeUndefined()
  })
  it('spreads crowded titles without losing any or overlapping neighbouring rows', () => {
    const labels = Array.from({ length: 19 }, (_, i) => ({
      id: '' + i,
      size: 125,
      cx: 500 + (i % 5) * 50,
      cy: 100 + Math.floor(i / 5) * 23,
      top: 85 + Math.floor(i / 5) * 23,
      left: 460 + (i % 5) * 50,
    }))
    const boxes = [...spaceLabels(labels, 1200, 750).values()]
    expect(boxes.length).toBe(19)
    for (const [i, a] of boxes.entries())
      for (const b of boxes.slice(0, i))
        expect(Math.abs(a.top - b.top) >= 30 || Math.abs(a.left - b.left) >= 125).toBe(true)
  })
})
