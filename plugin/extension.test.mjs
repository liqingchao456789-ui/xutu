import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { projectHint } from './extension/source.js'

test('read only eligible IDs from the active ChatGPT URL', () => {
  const project = 'g-p-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  const link = 'https://chatgpt.com/g/' + project + '-private-title/'
  assert.equal(projectHint(link + 'project?token=ignored#private', 7), 'p=' + project + '&tab=7')
  assert.equal(projectHint(link + 'c/xyz-3', 7), 'p=' + project + '&c=xyz-3&tab=7')
  assert.equal(projectHint('https://chatgpt.com/c/xyz-3?q=hidden', 7), 'c=xyz-3&tab=7')
  assert.equal(projectHint('https://chatgpt.com/g/g-123-title/c/xyz-3', 7), 'c=xyz-3&tab=7')
  assert.equal(projectHint('https://chatgpt.com/share/xyz-3', 7), 'tab=7')
  assert.equal(projectHint('https://example.org/c/xyz-3', 7), '')
  assert.equal(projectHint('https://chatgpt.com.example.org/c/xyz-3', 7), '')
  assert.equal(projectHint('http://chatgpt.com/c/xyz-3', 7), '')
  assert.equal(projectHint(undefined, 7), '')
})
test('limit inline UI and exposed page to the ChatGPT origin', async () => {
  const manifest = JSON.parse(
    await readFile(new URL('./extension/manifest.json', import.meta.url), 'utf8'),
  )
  assert.deepEqual(manifest.permissions, ['activeTab', 'storage', 'contextMenus'])
  assert.deepEqual(manifest.host_permissions, ['https://chatgpt.com/*', 'http://127.0.0.1/*'])
  for (const key of [
    'optional_permissions',
    'optional_host_permissions',
    'externally_connectable',
  ])
    assert.equal(key in manifest, false)
  assert.deepEqual(manifest.content_scripts, [
    {
      matches: ['https://chatgpt.com/*'],
      js: ['composer.js', 'inline.js'],
      run_at: 'document_idle',
    },
  ])
  assert.deepEqual(manifest.web_accessible_resources, [
    { resources: ['index.html'], matches: ['https://chatgpt.com/*'] },
  ])
})
