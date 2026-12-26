// Xutu's Codex UserPromptSubmit hook. Self contained, copied on opt-in.
// No HTTP, prompt logging, transcript reads, shell commands or profile edits.
// The only IPC endpoint is an OS-local pipe for one particular session.
'use strict'
const { createHmac, randomBytes, timingSafeEqual } = require('node:crypto')
const { readFileSync, lstatSync } = require('node:fs')
const { join } = require('node:path')
const { createConnection } = require('node:net')

const validId = (id) =>
  typeof id === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
function readKey(dir) {
  const path = join(dir, 'pipe.key')
  const stat = lstatSync(path)
  if (
    !stat.isFile() ||
    stat.size !== 32 ||
    (process.getuid && (stat.uid !== process.getuid() || stat.mode & 0o077))
  )
    throw Error('unsafe key')
  const key = readFileSync(path)
  if (key.length !== 32) throw Error('invalid key')
  return key
}
const sign = (key, data) => createHmac('sha256', key).update(data).digest('hex')
const matches = (expected, proof) =>
  typeof proof === 'string' &&
  /^[a-f0-9]{64}$/.test(proof) &&
  timingSafeEqual(Buffer.from(expected), Buffer.from(proof))
function endpoint(key, id) {
  const name = 'xutu-' + sign(key, 'pipe:' + id)
  return process.platform === 'win32' ? '\\\\.\\pipe\\' + name : '/tmp/' + name + '.sock'
}
function receive(key, id) {
  return new Promise((resolve) => {
    const socket = createConnection(endpoint(key, id))
    const nonce = randomBytes(16).toString('hex')
    const timer = setTimeout(() => socket.destroy(), 1200)
    let reply = ''
    socket.setEncoding('utf8')
    socket.on('connect', () => {
      socket.write(nonce + sign(key, 'request:' + id + ':' + nonce))
    })
    socket.on('data', (chunk) => {
      reply += chunk
      if (reply.length > 128 * 1024) socket.destroy()
    })
    socket.on('error', () => {})
    socket.on('close', () => {
      clearTimeout(timer)
      resolve('')
    })
    socket.on('end', () => {
      const text = reply.slice(64)
      if (text && matches(sign(key, 'reply:' + id + ':' + nonce + ':' + text), reply.slice(0, 64)))
        resolve(text)
    })
  })
}
async function submit() {
  // Prompt text is present in Codex's stdin envelope. Do not forward it.
  process.stdin.setEncoding('utf8')
  let input = ''
  for await (const part of process.stdin) {
    input += part
    if (input.length > 8 * 1024 * 1024) return
  }
  const { hook_event_name, session_id } = JSON.parse(input)
  input = ''
  if (hook_event_name !== 'UserPromptSubmit' || !validId(session_id)) return
  const text = await receive(readKey(__dirname), session_id.toLowerCase())
  if (!text) return
  const json = JSON.stringify({
    hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: text },
  })
  // Windows PowerShell's native output code page varies by system.
  // Escape UTF-16 code units, including both halves of surrogate pairs.
  process.stdout.write(
    process.platform === 'win32'
      ? json.replace(/[^\x20-\x7e]/g, (c) => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))
      : json,
  )
}
if (require.main === module) {
  // Missing, disabled, expired or closed canvas: ordinary Codex question.
  process.stdout.on('error', () => {})
  submit().catch(() => {})
} else {
  module.exports = { validId, readKey, sign, matches, endpoint }
}
