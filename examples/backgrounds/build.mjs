// Build a standalone, local-only comparison. Reuse the production renderer
// and its exact colour plates. There is no server, catalog or desktop bridge.
import { build } from 'vite'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
const root = fileURLToPath(new URL('../../', import.meta.url))
const here = fileURLToPath(new URL('.', import.meta.url))
const output = resolve(root, 'release')
const [bundle] = await build({
  configFile: false,
  root,
  publicDir: false,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: resolve(here, 'preview.ts'), name: 'Compare', formats: ['iife'] },
  },
})
const script = bundle.output.find((file) => file.type === 'chunk').code
const plates = {}
const files = ['lake-day.png', 'lake-night.png']
for (const kind of ['silk', 'ink'])
  for (const theme of ['pine', 'night', 'prism', 'paper']) files.push(kind + '-' + theme + '.webp')
for (const file of files) {
  const bytes = await readFile(resolve(root, 'public/themes', file))
  plates['/themes/' + file] =
    'data:image/' + file.split('.')[1] + ';base64,' + bytes.toString('base64')
}
const template = await readFile(resolve(here, 'page.html'), 'utf8')
const html = template
  .replace('/* IMAGES */ {}', () => JSON.stringify(plates))
  .replace('/* SCRIPT */', () => script)
await mkdir(output, { recursive: true })
await writeFile(resolve(output, 'xutu-backgrounds.html'), html)
console.log('release/xutu-backgrounds.html', Buffer.byteLength(html), 'bytes')
