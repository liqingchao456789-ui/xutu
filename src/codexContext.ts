import { create } from 'zustand'
import { desktopId } from './utils/codexNavigation'

const states = ['off', 'review', 'ready', 'disabled', 'unavailable', 'conflict'] as const
type Phase = (typeof states)[number]
type Action = 'status' | 'install' | 'remove' | 'arm' | 'clear'
type Bridge = { postMessage: (line: string) => void }
type State = {
  supported: boolean
  phase: Phase
  checking: boolean
  opening: string
  problem: string
  tooLarge: boolean
}
const defaults: State = {
  supported: false,
  phase: 'off',
  checking: false,
  opening: '',
  problem: '',
  tooLarge: false,
}
export const codexContext = create<State>(() => defaults)
let bridge: Bridge | undefined
let visit = ''
let check: Promise<void> | undefined
const pending = new Map<string, (state: string) => void>()

function onMessage(event: Event) {
  const line = (event as CustomEvent).detail
  if (typeof line !== 'string' || line.length > 130) return
  const [prefix, from, request, state] = line.split(' ')
  if (prefix !== 'CTX' || from !== visit || !desktopId(request)) return
  pending.get(request)?.(state)
}

export function enterContext(port: Bridge | undefined, entry: string) {
  window.removeEventListener('xutu-context', onMessage)
  for (const finish of pending.values()) finish('cancelled')
  bridge = port
  visit = entry
  check = undefined
  codexContext.setState({ ...defaults, supported: !!bridge })
  if (port) {
    window.addEventListener('xutu-context', onMessage)
    void checkContext()
  }
}

function request(op: Action, body = ''): Promise<string> {
  if (!bridge || !desktopId(visit)) return Promise.resolve('unavailable')
  const port = bridge
  const id = crypto.randomUUID()
  return new Promise((resolve) => {
    const timeout = window.setTimeout(
      () => finish('unavailable'),
      op === 'install' || op === 'remove' ? 120000 : 10000,
    )
    function finish(state: string) {
      window.clearTimeout(timeout)
      pending.delete(id)
      resolve(state)
    }
    pending.set(id, finish)
    try {
      port.postMessage(['ctx', visit, id, op, body].join(':'))
    } catch {
      finish('unavailable')
    }
  })
}
function record(state: string) {
  if (states.some((s) => state === s)) codexContext.setState({ phase: state as Phase })
}

export function checkContext(op: 'status' | 'install' | 'remove' = 'status') {
  if (check) return check
  const entry = visit
  codexContext.setState({ checking: true })
  check = request(op).then((value) => {
    if (entry !== visit) return
    record(value)
    check = undefined
    codexContext.setState({ checking: false })
  })
  return check
}
export async function contextPhase() {
  if (check) await check
  return codexContext.getState().phase
}
export function clearContext() {
  if (bridge) void request('clear')
}
export async function armContext(thread: string, text: string) {
  const entry = visit
  const utf8 = new TextEncoder().encode(JSON.stringify({ thread, text }))
  if (utf8.length > 56 * 1024) return 'large'
  let bytes = ''
  for (let i = 0; i < utf8.length; i += 8192)
    bytes += String.fromCharCode(...utf8.subarray(i, i + 8192))
  const state = await request('arm', btoa(bytes))
  if (entry !== visit) return 'cancelled'
  record(state)
  return state
}
