import { createRoot } from 'react-dom/client'
import '@xyflow/react/dist/style.css'
import './index.css'
import App from './App'
import { boot } from './storage'
import { initializeHost, widget } from './host'
initializeHost()
const root = createRoot(document.getElementById('root')!)
function start() {
  boot().then(() => root.render(<App />))
}
if (!widget && navigator.locks) {
  navigator.locks.request('xutu:edit', { ifAvailable: true }, (lock) => {
    if (!lock) {
      root.render(
        <div className="locked">
          <img src="/mark.svg" width="44" />
          <h2>叙图已在其他标签页打开</h2>
          <p>为避免覆盖项目，请先关闭原标签页，再重新载入。</p>
          <button className="primary" onClick={() => location.reload()}>
            重新载入
          </button>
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
} else start()
