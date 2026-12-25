import { create } from 'zustand'
import { codexView, widget } from './host'
export const layouts = { studio: '浅色画布', graph: '深色画布' }
export type Layout = keyof typeof layouts
function preference() {
  if (widget) return 'studio'
  try {
    return new URLSearchParams(location.search).get('view') ?? localStorage.getItem('xutu.layout')
  } catch {
    return null
  }
}
const pref = preference()
export const skin = create<{ style: Layout; nav: boolean; chatNav: boolean }>(() => ({
  style: pref === 'graph' ? 'graph' : 'studio',
  // A WebView can report its provisional size until the first layout pass.
  nav: codexView || window.innerWidth > 1040,
  chatNav: window.innerWidth > 1040,
}))
export function changeLayout(style: Layout) {
  skin.setState({ style })
  if (widget) return
  const url = new URL(location.href)
  url.searchParams.delete('view')
  history.replaceState(history.state, '', url)
  try {
    localStorage.setItem('xutu.layout', style)
  } catch {
    /* not persisted */
  }
}

// Chat controls its sidebar independently, so opening or closing it cannot shift the map.
export function setNav(chat: boolean, visible: boolean) {
  skin.setState(chat ? { chatNav: visible } : { nav: visible })
}
