// Bundle the exact Vite output as an offline MCP Apps resource. Extension pages
// keep external local scripts instead to respect Manifest V3's script policy.
import { readFile, writeFile, readdir, copyFile } from 'node:fs/promises'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
const dir = dirname(fileURLToPath(import.meta.url))
const out = resolve(dir, '../dist-widget')
const asset = async (suffix) => {
  const matches = (await readdir(resolve(out, 'assets'))).filter((f) => f.endsWith(suffix))
  if (matches.length !== 1)
    throw Error('Expected one ' + suffix + ' bundle, found ' + matches.length)
  return readFile(resolve(out, 'assets', matches[0]), 'utf8')
}
const mark =
  'data:image/svg+xml;base64,' + (await readFile(resolve(out, 'mark.svg'))).toString('base64')
const script = (await asset('.js'))
  .replaceAll('/mark.svg', mark)
  .replace(/<\/script/gi, '<\\/script')
const style = (await asset('.css')).replace(/<\/style/gi, '<\\/style')
const html =
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>叙图</title><style>' +
  style +
  '</style><body><div id="root"></div><script type="module">' +
  script +
  '</script></body></html>'
await writeFile(resolve(dir, 'widget.html'), html)
for (const name of await readdir(resolve(dir, 'extension')))
  if (name === 'inline.js') {
    // Reuse the URL parser in both the module worker and the classic content script.
    const parser = await readFile(resolve(dir, 'extension/source.js'), 'utf8')
    const ui = await readFile(resolve(dir, 'extension/inline.js'), 'utf8')
    await writeFile(
      resolve(dir, '../dist-extension/inline.js'),
      '(() => {\n' + parser.replace('export function', 'function') + '\n' + ui + '\n})()\n',
    )
  } else await copyFile(resolve(dir, 'extension', name), resolve(dir, '../dist-extension', name))
for (const name of ['启动叙图助手.command', 'server.mjs', 'bridge.mjs', 'codex-library.mjs'])
  await copyFile(resolve(dir, '..', name), resolve(dir, '../dist-extension', name))
console.log('Offline MCP UI and Manifest V3 extension with local helper built.')
