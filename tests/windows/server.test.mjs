import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { currentThread } from '../../windows/host.mjs'
import { candidatePaths } from '../../windows/paths.mjs'

test('only one unambiguous local route, never modifying the database', async (t) => {
  const home = await mkdtemp(join(tmpdir(), 'xutu-route-'))
  t.after(() => rm(home, { recursive: true, force: true }))
  const file = join(home, '.codex-global-state.sqlite')
  assert.equal(currentThread(home), '')
  await assert.rejects(readFile(file), /ENOENT/)
  const id = randomUUID()
  const db = new DatabaseSync(file)
  db.exec('CREATE TABLE settings(key text,value text)')
  const set = db.prepare('INSERT INTO settings VALUES(?,?)')
  const add = (v) => set.run('desktop-last-route-v1', v)
  try {
    for (const v of [
      null,
      '{',
      JSON.stringify({ route: '/cloud/' + id }),
      JSON.stringify({ route: '/local/' + id + '?other' }),
      JSON.stringify({ route: '/local/' + id, extra: 'x'.repeat(8300) }),
    ]) {
      add(v)
      assert.equal(currentThread(home), '')
      db.exec('DELETE FROM settings')
    }
    set.run('not-used', '{}')
    add(JSON.stringify({ route: '/local/' + id.toUpperCase() }))
    const before = await readFile(file)
    assert.equal(currentThread(home), id)
    assert.deepEqual(await readFile(file), before)
    add(JSON.stringify({ route: '/local/' + randomUUID() }))
    assert.equal(currentThread(home), '')
  } finally {
    db.close()
  }
})
test('Windows paths cover packaged desktop and npm, skipping relative paths and shell shims', () => {
  const list = candidatePaths(
    { PATH: ';.;relative;D:\\tools;D:\\tools;"E:\\new tools"', USERPROFILE: 'C:\\Users\\test' },
    ['D:\\test-app'],
  )
  assert(list.includes('D:\\test-app\\app\\resources\\codex.exe'))
  assert(list.includes('D:\\tools\\codex.exe'))
  assert(list.includes('E:\\new tools\\codex.exe'))
  const target = 'node_modules\\@openai\\codex-win32-x64\\vendor\\x86_64-pc-windows-msvc'
  for (const folder of ['bin', 'codex']) {
    const file = target + '\\' + folder + '\\codex.exe'
    assert(list.includes('D:\\tools\\' + file))
    assert(list.includes('D:\\tools\\node_modules\\@openai\\codex\\' + file))
  }
  assert(list.every((p) => /^[a-z]:\\/i.test(p) && p.endsWith('codex.exe')))
  assert.equal(new Set(list).size, list.length)
})
test(
  'wrapper pairs through stdin, denies other clients and stops on pipe close',
  { timeout: 12500 },
  async (t) => {
    const home = await mkdtemp(join(tmpdir(), 'xutu-pipe-'))
    const child = spawn(
      process.execPath,
      [fileURLToPath(new URL('../../windows/host.mjs', import.meta.url)), '--smoke-test'],
      { cwd: home, windowsHide: true, env: { ...process.env, CODEX_HOME: home } },
    )
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    const done = once(child, 'exit')
    t.after(async () => {
      if (child.exitCode === null) child.kill()
      await done
      await rm(home, { recursive: true, force: true })
    })
    const key = randomBytes(32).toString('hex')
    child.stdin.write(key + '\n')
    const start = (await lines.next()).value
    assert.match(start, /^READY \d+$/)
    const origin = 'http://127.0.0.1:' + start.slice(6)
    const url = origin + '/api/catalog/status'
    assert.equal((await fetch(url)).status, 403)
    assert.equal((await fetch(url, { headers: { 'X-Xutu-Window': 'invalid' } })).status, 403)
    const headers = { 'X-Xutu-Window': key }
    const r = await fetch(url, { headers })
    assert.equal((await r.json()).navigation, true)
    assert.equal(
      (await fetch(url, { headers: { ...headers, Origin: 'https://www.example.com' } })).status,
      403,
    )
    assert.equal(
      (
        await fetch(origin + '/api/codex/catalog', {
          method: 'POST',
          headers: {
            ...headers,
            Origin: origin,
            'Content-Type': 'application/json',
            'X-threadmap': '1',
          },
          body: '{}',
        })
      ).status,
      503,
    )
    const visit = randomUUID()
    child.stdin.write(visit + '\n')
    assert.equal((await lines.next()).value, 'ENTRY ' + visit + ' ')
    child.stdin.end()
    assert.equal((await done)[0], 0)
    await assert.rejects(fetch(url, { headers }))
  },
)
