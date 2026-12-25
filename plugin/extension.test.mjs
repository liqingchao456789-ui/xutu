import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {projectHint} from './extension/source.js'

test('read only eligible IDs from the active ChatGPT URL',()=>{
  const project='g-p-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'
  const link='https://chatgpt.com/g/'+project+'-private-title/'
  assert.equal(projectHint(link+'project?token=ignored#private',7),'p='+project+'&tab=7')
  assert.equal(projectHint(link+'c/xyz-3',7),'p='+project+'&c=xyz-3&tab=7')
  assert.equal(projectHint('https://chatgpt.com/c/xyz-3?q=hidden',7),'c=xyz-3&tab=7')
  assert.equal(projectHint('https://chatgpt.com/g/g-123-title/c/xyz-3',7),'c=xyz-3&tab=7')
  assert.equal(projectHint('https://chatgpt.com/share/xyz-3',7),'tab=7')
  assert.equal(projectHint('https://example.org/c/xyz-3',7),'')
  assert.equal(projectHint('https://chatgpt.com.example.org/c/xyz-3',7),'')
  assert.equal(projectHint('http://chatgpt.com/c/xyz-3',7),'')
  assert.equal(projectHint(undefined,7),'')
})
test('no persistent website, cookies, content script or clipboard permissions',async()=>{
  const manifest=JSON.parse(await readFile(new URL('./extension/manifest.json',import.meta.url),'utf8'))
  assert.deepEqual(manifest.permissions,['activeTab'])
  for(const key of ['host_permissions','optional_permissions','optional_host_permissions','content_scripts','externally_connectable'])assert.equal(key in manifest,false)
})
