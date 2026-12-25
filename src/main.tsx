import './csp'
import { restoreAssistant } from './assistantLink'
import { useModel } from './model'
import { createRoot } from 'react-dom/client'
import '@xyflow/react/dist/style.css'
import './index.css'
import App from './App'
import { boot, dbState } from './storage'
import { initializeHost, extension, widget } from './host'
import { inline, closeInline, releaseHiddenCanvas } from './inline'
import { see } from './view'
const root = createRoot(document.getElementById('root')!)
function start() {
  if (extension) void restoreAssistant()
  boot().then(() => root.render(<App />))
}
async function main() {
  await initializeHost()
  if (widget || !navigator.locks) return start()
  // A hidden iframe keeps its camera until another tab needs the editing lock.
  if (extension && typeof BroadcastChannel !== 'undefined') {
    const channel = new BroadcastChannel('xutu:edit')
    channel.onmessage = ({ data }) => {
      if (
        inline &&
        data === 'request' &&
        dbState.getState().ready &&
        !dbState.getState().saving &&
        !useModel.getState().busy &&
        !dbState.getState().error &&
        !see().modal &&
        !Object.values(see().drafts).some(Boolean)
      )
        releaseHiddenCanvas()
    }
    channel.postMessage('request')
    await new Promise((resolve) => setTimeout(resolve, 120))
  }
  navigator.locks.request('xutu:edit', { ifAvailable: true }, (lock) => {
    if (!lock) {
      root.render(
        <div className="locked">
          <img src="/mark.svg" width="44" />
          <h2>叙图已在其他标签页打开</h2>
          <p>请先保存另一张画布上的草稿并关闭该画布，再重新载入。</p>
          <button className="primary" onClick={() => location.reload()}>
            重新载入
          </button>
          {inline && <button onClick={closeInline}>返回 ChatGPT</button>}
        </div>,
      )
      return
    }
    start()
    return new Promise<void>((resolve) =>
      window.addEventListener('pagehide', () => resolve(), { once: true }),
    )
  })
  window.addEventListener('pageshow', (ev) => {
    if (ev.persisted) location.reload()
  })
}
main().catch(() => root.render(<div className="locked">请从 ChatGPT 侧栏重新打开画布。</div>))
