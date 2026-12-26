import { createInterface } from 'node:readline'
import { DatabaseSync } from 'node:sqlite'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createThreadmapServer } from '../server.mjs'
import { desktopContext } from '../native-context.mjs'
import { findCandidates } from './paths.mjs'

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i
// Same contract as mac/DesktopRoute.swift. Only a unique, local ID may
// override the last saved view. Do not guess from a title or a timestamp.
export function currentThread(home = process.env.CODEX_HOME || join(homedir(), '.codex')) {
  let db
  try {
    db = new DatabaseSync(join(home, '.codex-global-state.sqlite'), { readOnly: true })
    db.exec('PRAGMA query_only = ON; PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 40')
    const rows = db
      .prepare(
        "SELECT CASE WHEN length(value)<=8192 THEN value END AS v FROM settings WHERE key='desktop-last-route-v1' LIMIT 2",
      )
      .all()
    if (rows.length !== 1 || typeof rows[0].v !== 'string') return ''
    const path = JSON.parse(rows[0].v)?.route
    return typeof path === 'string' && path.startsWith('/local/') && uuid.test(path.slice(7))
      ? path.slice(7).toLowerCase()
      : ''
  } catch {
    return ''
  } finally {
    db?.close()
  }
}

function start() {
  const smoke = process.argv.includes('--smoke-test')
  const io = createInterface({ input: process.stdin, terminal: false })
  let server, context
  io.on('line', async (line) => {
    if (!server) {
      line = line.trim()
      if (!/^[a-f0-9]{64}$/.test(line)) {
        process.exitCode = 2
        io.close()
        return
      }
      const opts = { windowKey: line, candidates: smoke ? [] : findCandidates() }
      server = createThreadmapServer({ ...opts, onLibrary: (cli) => {
        if (!smoke) context = desktopContext(cli)
      } })
      server.on('error', (e) => {
        console.log(e.code === 'EADDRINUSE' ? 'OCCUPIED' : 'FAILED')
        process.exit(1)
      })
      server.listen(smoke ? 0 : 43128, '127.0.0.1', () =>
        console.log('READY ' + server.address().port),
      )
    } else if (uuid.test(line)) {
      console.log('ENTRY ' + line + ' ' + (smoke ? '' : currentThread()))
    } else if (context) {
      const reply = await context.line(line)
      if (reply) console.log(reply)
    }
  })
  // The wrapper owns the write end. An ordinary quit or a wrapper crash closes
  // the pipe. Never leave the application serving a user's library on its own.
  io.on('close', () => {
    context?.clear()
    server?.close()
    server?.closeAllConnections()
    process.stdin.pause()
    setTimeout(() => process.exit(0), 1500).unref()
  })
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) start()
