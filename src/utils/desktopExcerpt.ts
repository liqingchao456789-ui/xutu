import type { desktopSources } from './inheritance'
import { isMemory, isRoot } from './projectGraph'

type Sources = ReturnType<typeof desktopSources>
const MAX = 47 * 1024
const encoder = new TextEncoder()
function size(text: string) {
  // Reserve 1 KiB for the host's constant envelope. Count escaped UTF-8,
  // including angle brackets escaped by the host, rather than JS code units.
  return encoder.encode(JSON.stringify(text).replace(/[<>]/g, '\\u003c')).length
}

// Only a user-requested preview of recent conversation text may be shortened.
// Project briefs, memories, summaries, selected messages and snapshots stay intact.
export function recentDesktopText(sources: Sources) {
  const parts = sources
    .filter((s) => s.text)
    .map((s) => {
      if (s.mode !== 'full' || isRoot(s.node) || isMemory(s.node)) return () => s.text
      const label = s.text.slice(0, s.text.length - s.content.length)
      return (limit: number) => {
        if (s.content.length <= limit) return s.text
        let tail = s.content.slice(-limit)
        if (/^[\uDC00-\uDFFF]/.test(tail)) tail = tail.slice(1)
        return label + '［仅保留最近片段，较早内容已省略］\n' + tail
      }
    })
  // Divide the budget fairly. Shorter conversations stay complete.
  let low = 256,
    high = MAX,
    best = ''
  while (low <= high) {
    const mid = Math.floor((low + high) / 2)
    const preview = parts.map((part) => part(mid)).join('\n\n')
    if (size(preview) <= MAX) {
      best = preview
      low = mid + 1
    } else high = mid - 1
  }
  return best
}
