import { expect, test } from 'vitest'
import { BackgroundCamera, neutral, cover, type Transform } from '../../appearance/camera'
import { Flow, span, world } from '../../appearance/flow'

function settle(camera: BackgroundCamera, amount = 75, w = 1800, h = 1000) {
  for (let n = 0; n < 180; n++)
    if (!camera.advance(1 / 120, amount, w, h)) return { ...camera.pose }
  throw new Error('Camera never settled')
}
test('pan eases into a hard bound, with no accumulated travel when reversing', () => {
  const c = new BackgroundCamera()
  const move = (dx: number) => c.track([0, 0, 1], [dx, 0, 1], 1800, 1000)
  move(360)
  const first = settle(c)
  move(360)
  const second = settle(c)
  expect(first.x).toBeGreaterThan(second.x - first.x)
  for (let n = 0; n < 1000; n++) move(2000)
  const far = settle(c)
  expect(far.x * 1800).toBeCloseTo(90)
  expect(far.zoom).toBe(1)
  move(-32)
  expect(settle(c).x).toBeLessThan(far.x)
  expect(settle(c, 0)).toEqual(neutral())
})
test('a centred zoom and its inverse leave the map centre alone at any origin', () => {
  const c = new BackgroundCamera()
  const from: Transform = [-220, 313, 1]
  const to: Transform = [900 + (-220 - 900) * 4, 500 + (313 - 500) * 4, 4]
  c.track(from, to, 1800, 1000)
  const atLimit = settle(c)
  expect(atLimit.x).toBe(0)
  expect(atLimit.y).toBe(0)
  expect(atLimit.zoom).toBeGreaterThan(1.07)
  expect(atLimit.zoom).toBeLessThanOrEqual(1.075)
  c.track(to, from, 1800, 1000)
  expect(settle(c)).toEqual(neutral())
  c.reset()
  c.track([0, 0, 1], [-900, -500, 2], 1800, 1000)
  c.track([-900, -500, 2], [0, 0, 1], 1800, 1000)
  expect(settle(c)).toEqual(neutral())
})
test('the same motion sampled at 30 and 120 Hz arrives at the same pose', () => {
  function sample(fps: number) {
    const c = new BackgroundCamera()
    c.track([0, 0, 1], [490, 130, 1.25], 1500, 1000)
    for (let i = 0; i < fps / 10; i++) c.advance(1 / fps, 75, 1500, 1000)
    return c.pose
  }
  const a = sample(30),
    b = sample(120)
  expect(b.x).toBeCloseTo(a.x, 7)
  expect(b.y).toBeCloseTo(a.y, 7)
  expect(b.zoom).toBeCloseTo(a.zoom, 7)
})
test('limits hold on extreme aspect ratios and both corners remain covered', () => {
  for (const [w, h] of [
    [360, 910],
    [1080, 720],
    [3840, 2150],
    [6400, 620],
  ]) {
    for (const amount of [0, 35, 75, 100])
      for (const zoom of [0.01, 100]) {
        const c = new BackgroundCamera()
        c.track([0, 0, 1], [-2e6, 5e6, zoom], w, h)
        const p = settle(c, amount, w, h)
        expect(Math.hypot(p.x * w, p.y * h)).toBeLessThanOrEqual(1.2 * amount + 1e-6)
        expect(Math.abs(p.zoom - 1)).toBeLessThanOrEqual(0.001 * amount + 1e-6)
        const fit = cover(p, amount)
        for (const x of [0, 1])
          for (const y of [0, 1]) {
            const v = world(x, y, p)
            expect(Math.max(Math.abs(v.x), Math.abs(v.y))).toBeLessThan(span / 2)
            const q = world(x, y, { ...p, zoom: fit })
            expect(Math.max(Math.abs(q.x), Math.abs(q.y))).toBeLessThanOrEqual(0.5)
          }
      }
  }
})
function magnitude(f: Flow, offset: number) {
  let total = 0
  for (let i = offset; i < f.field.length; i += 4) total += Math.abs(f.field[i])
  return total
}
test('dye follows the local flow, curls across a swipe, and decays to rest', () => {
  for (const ink of [false, true]) {
    const f = new Flow(1.6, ink)
    expect(f.step(1 / 60)).toBe(false)
    f.stir({ x: -0.22, y: -0.23 }, { x: 0.33, y: 0.45 }, 1, false)
    expect(f.active).toBe(false)
    f.stir({ x: -0.08, y: 0 }, { x: 0.07, y: 0 }, 1, false)
    expect(f.step(1 / 60)).toBe(true)
    const pigment = magnitude(f, 2)
    expect(pigment).toBeGreaterThan(0)
    expect(magnitude(f, 0)).toBeGreaterThan(0)
    let turningUp = false,
      turningDown = false
    for (let k = 1; k < f.field.length; k += 4) {
      turningUp ||= f.field[k] < -0.0001
      turningDown ||= f.field[k] > 0.0001
    }
    expect(turningUp && turningDown).toBe(true)
    for (let t = 0; t < 60; t++) f.step(1 / 60)
    expect(magnitude(f, 2)).toBeLessThan(pigment)
    expect(f.active).toBe(true)
    for (let t = 0; t < 200; t++) f.step(1 / 25)
    expect(f.active).toBe(false)
    expect(f.field.every((v) => v === 0)).toBe(true)
  }
})
test('camera momentum shears the material without inventing a pointer stroke', () => {
  const f = new Flow(1.7, true)
  f.step(0.013, 0.011, 0.005, 0.008)
  expect(magnitude(f, 0)).toBeGreaterThan(0)
  expect(magnitude(f, 1)).toBeGreaterThan(0)
  expect(magnitude(f, 2) + magnitude(f, 3)).toBe(0)
  const at = world(0.64, 0.3, { x: 0.04, y: 0, zoom: 1.05 })
  f.stir(at, at, 1.3, true)
  expect(magnitude(f, 2)).toBeGreaterThan(1)
  for (let i = 0; i < 55; i++) f.step(0.041, Math.sin(i) * 0.04, Math.cos(i) * 0.04, -0.06)
  expect(f.field.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true)
})
