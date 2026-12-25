// Establish a private channel with the isolated content script. Do not boot a
// web-accessible frame or open its local DB until both ends have paired.
export const inline = import.meta.env.MODE === 'extension' && window.parent !== window
let port: MessagePort | undefined
let source = ''
let visible = true
let pending: { id: string; finish: (error?: string) => void } | undefined

export async function connectInline(onSource: (hint: string) => void) {
  const runtime = (
    globalThis as typeof globalThis & {
      chrome?: { runtime: { sendMessage: (data: unknown) => Promise<boolean> } }
    }
  ).chrome?.runtime
  if (!runtime) throw Error('缺少浏览器扩展环境。')
  const nonce = crypto.randomUUID()
  return new Promise<void>((resolve, reject) => {
    const timeout = window.setTimeout(failed, 6500)
    function cleanup() {
      clearTimeout(timeout)
      window.removeEventListener('message', accept)
    }
    function failed() {
      cleanup()
      reject(Error('未能连接叙图，请刷新 ChatGPT 后再试。'))
    }
    function accept(event: MessageEvent) {
      if (
        event.source !== window.parent ||
        event.origin !== 'https://chatgpt.com' ||
        event.data?.type !== 'xutu-connect' ||
        event.data.nonce !== nonce ||
        !event.ports[0]
      )
        return
      cleanup()
      source = event.data.source || ''
      onSource(source)
      port = event.ports[0]
      port.onmessage = ({ data }) => {
        if (data?.type === 'show') {
          visible = true
          if (data.source !== source) {
            source = data.source
            onSource(source)
          }
        } else if (data?.type === 'hide') {
          visible = false
        } else if (data?.type === 'result' && pending && data.id === pending.id) {
          pending.finish(data.ok ? undefined : data.error || '请核对 ChatGPT 的草稿。')
        }
      }
      port.postMessage({ type: 'ready' })
      resolve()
    }
    window.addEventListener('message', accept)
    runtime
      .sendMessage({ type: 'xutu-join', nonce })
      .then((ok) => {
        if (!ok) failed()
      })
      .catch(failed)
  })
}

export function closeInline() {
  if (pending) return
  port?.postMessage({ type: 'close' })
}

export function releaseHiddenCanvas() {
  if (!visible && !pending) port?.postMessage({ type: 'unmount' })
}

export function fillInlineDraft(text: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!visible || !port || !text.trim() || pending)
      return reject(Error('画布连接不可用，请手动复制预览。'))
    const id = crypto.randomUUID()
    const timeout = window.setTimeout(
      () => finish('没有收到写入结果，请先返回 ChatGPT 查看草稿。'),
      6000,
    )
    function finish(error?: string) {
      clearTimeout(timeout)
      pending = undefined
      if (error) reject(Error(error))
      else resolve()
    }
    pending = { id, finish }
    try {
      port.postMessage({ type: 'draft', text, id, source })
    } catch {
      finish('未能连接到输入框，请手动复制预览内容。')
    }
  })
}
