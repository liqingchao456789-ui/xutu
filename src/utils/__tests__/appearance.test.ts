import { expect, test } from 'vitest'
import { normalize, resolveTheme, themes, mediaKind } from '../../appearance/settings'

test('new installs follow the OS and manual modes remain fixed', () => {
  expect(normalize(null)).toEqual({
    mode: 'system',
    backdrop: 'fluid',
    material: 'silk',
    follow: 75,
    strength: 1,
    pointer: true,
    custom: false,
    opacity: 100,
    blur: 0,
  })
  expect(resolveTheme('system', false)).toEqual('pine')
  expect(resolveTheme('system', true)).toEqual('night')
  for (const k of themes) for (const dark of [false, true]) expect(resolveTheme(k, dark)).toEqual(k)
  expect(resolveTheme('classic', true)).toBeUndefined()
  expect(normalize(null, 'classic').mode).toBe('classic')
})
test('malformed preferences cannot set CSS, activate a file, or change appearance arbitrarily', () => {
  expect(
    normalize({
      mode: 'constructor',
      backdrop: 'constructor',
      material: 'prototype',
      follow: Number.POSITIVE_INFINITY,
      strength: Number.NaN,
      opacity: -3,
      blur: 49,
      custom: 'yes',
      pointer: false,
    }),
  ).toEqual({
    mode: 'system',
    backdrop: 'fluid',
    material: 'silk',
    follow: 75,
    strength: 1,
    opacity: 0,
    blur: 24,
    custom: false,
    pointer: false,
  })
  expect(normalize({ strength: 0, custom: true }).strength).toBe(0)
  expect(normalize({ mode: 'night', opacity: 68, pointer: false }).backdrop).toBe('fluid')
  expect(normalize({ backdrop: 'fluid', material: 'ink', follow: 130 })).toMatchObject({
    material: 'ink',
    follow: 100,
  })
  expect(normalize({ follow: -12 }).follow).toBe(0)
  expect(normalize({ follow: 0 }).follow).toBe(0)
  for (const backdrop of ['dots', 'original', 'vista', 'fluid', 'lake'])
    expect(normalize({ backdrop }).backdrop).toBe(backdrop)
  expect(mediaKind('text/html')).toBeUndefined()
  expect(mediaKind('image/svg+xml')).toBeUndefined()
  expect(mediaKind('video/mp4')).toBe('video')
  expect(mediaKind('image/png')).toBe('image')
})
