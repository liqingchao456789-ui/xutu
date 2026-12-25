import { describe, expect, it } from 'vitest'
import { cardTiming, cardTravel, crossesViewport } from '../cardMotion'

const root = { left: 320, top: 240, width: 260, height: 148 }
describe('project disclosure motion', () => {
  it('keeps paths crossing the viewport but skips fully offscreen translations', () => {
    const screen = { left: 120, top: 82, width: 900, height: 600 }
    expect(crossesViewport(root, screen, 2100, 0)).toBe(true)
    expect(crossesViewport({ ...root, left: 1300 }, screen, -1800, 0)).toBe(true)
    expect(crossesViewport({ ...root, top: -500 }, screen, 0, 700)).toBe(true)
    expect(crossesViewport({ ...root, left: 1300 }, screen, -120, 50)).toBe(false)
    expect(crossesViewport({ ...root, top: -500 }, screen, 0, -1200)).toBe(false)
    expect(crossesViewport({ ...root, left: -400 }, screen, -220, 50)).toBe(false)
    expect(crossesViewport({ ...root, top: 920 }, screen, 200, 80)).toBe(false)
  })
  it('follows the actual project direction even for manually placed cards', () => {
    for (const [dx, dy] of [
      [540, 0],
      [-420, 0],
      [0, -300],
      [0, 680],
      [310, 450],
      [-810, -140],
    ]) {
      const { x, y, distance } = cardTravel(
        { ...root, left: root.left + dx, top: root.top + dy },
        root,
      )
      expect(distance).toBeCloseTo(Math.hypot(dx, dy))
      expect(x * dy - y * dx).toBeCloseTo(0)
      expect(x * dx + y * dy).toBeLessThan(0)
    }
  })
  it('bounds travel for distant roots and small cards without overshooting a nearby root', () => {
    const near = cardTravel({ ...root, left: 325 }, root)
    const far = cardTravel({ ...root, left: 30000 }, root)
    const tiny = cardTravel({ ...root, width: 26, height: 14.8, left: 30000 }, root)
    expect(near.x).toBeGreaterThan(-5)
    expect(near.x).toBeLessThan(0)
    expect(Math.hypot(far.x, far.y)).toBeLessThanOrEqual(98)
    expect(Math.hypot(tiny.x, tiny.y)).toBeLessThan(11)
  })
  it('does not move coincident cards or create invalid translations', () => {
    expect(cardTravel(root, root)).toEqual({ x: 0, y: 0, distance: 0 })
    expect(cardTravel({ ...root, left: 385, top: 277, width: 130, height: 74 }, root)).toEqual({
      x: 0,
      y: 0,
      distance: 0,
    })
  })
  it('reveals the nearest card first and folds the farthest card first', () => {
    const times = (opening: boolean) =>
      Array.from({ length: 4 }, (_, i) => cardTiming(i, 4, opening).delay)
    const open = times(true)
    const close = times(false)
    expect(open).toEqual([...open].sort((a, b) => a - b))
    expect(close).toEqual([...close].sort((a, b) => b - a))
    expect(open.at(-1)).toBeGreaterThan(open[0])
    expect(close[0]).toBeGreaterThan(close.at(-1)!)
  })
  it('never makes large projects wait for a long animation sequence', () => {
    for (const count of [1, 2, 5, 20, 100, 10000]) {
      for (const opening of [true, false]) {
        for (const i of [0, Math.floor(count / 2), count - 1]) {
          const { ms, delay } = cardTiming(i, count, opening)
          expect(delay).toBeGreaterThanOrEqual(0)
          expect(ms + delay).toBeLessThanOrEqual(opening ? 300 : 180)
        }
      }
    }
  })
})
