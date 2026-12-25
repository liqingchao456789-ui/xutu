// After npm ci and npm run build:plugins, run from the project root.
// CHROMIUM=/path/to/chromium node tests/browser/real-extension.mjs
// Load an isolated copy of the built MV3 extension in Chromium. A harness invokes
// the same click listener with synthetic tab metadata. No account is involved.
import { chromium } from 'playwright-core'
import { mkdtemp, cp, appendFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = await mkdtemp(join(tmpdir(), 'xutu-browser-'))
let context
try {
  const ext = join(root, 'extension')
  await cp(fileURLToPath(new URL('../../dist-extension', import.meta.url)), ext, {
    recursive: true,
  })
  await appendFile(join(ext, 'worker.js'), '\nglobalThis.testOpen = openCanvas;\n')
  context = await chromium.launchPersistentContext(join(root, 'profile'), {
    executablePath: process.env.CHROMIUM || chromium.executablePath(),
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  })
  const sw =
    context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 8000 }))
  const source = await sw.evaluate(async () => {
    const [t] = await chrome.tabs.query({ active: true, currentWindow: true })
    return { id: t.id, windowId: t.windowId, incognito: t.incognito }
  })
  const event = (url) =>
    sw.evaluate(({ source, url }) => globalThis.testOpen({ ...source, url }), { source, url })
  const project = 'g-p-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  const first = context.waitForEvent('page', { timeout: 8000 })
  await event('https://chatgpt.com/g/' + project + '-demo/project')
  const canvas = await first
  await canvas.locator('[data-card="walk"]').waitFor({ timeout: 8000 })
  assert.equal(new URLSearchParams(new URL(canvas.url()).hash.slice(1)).get('p'), project)
  const before = canvas.url()
  await canvas.getByTitle('返回 ChatGPT 标签页', { exact: true }).click()
  await canvas.waitForTimeout(280)
  assert.equal(
    await sw.evaluate(
      async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id,
    ),
    source.id,
  )
  await event('https://chatgpt.com/c/bbbb')
  await canvas.waitForTimeout(420)
  assert.notEqual(canvas.url(), before)
  assert.equal(new URLSearchParams(new URL(canvas.url()).hash.slice(1)).get('c'), 'bbbb')
  assert.equal(context.pages().length, 2)
  await canvas.getByTitle('导入项目', { exact: true }).click()
  await canvas.getByRole('tab', { name: '文件与备份' }).click()
  await canvas
    .locator('dialog')
    .getByText('可按当前 ChatGPT 会话匹配所属项目。')
    .waitFor({ timeout: 2000 })
  console.log(
    'PASS: Chrome loads MV3 worker and offline app, returns to original tab and reuses the same canvas on switch',
  )
} finally {
  await context?.close()
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
