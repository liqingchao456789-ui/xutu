// Work in screen pixels. A project may be above, below or many screens
// away from a card that was manually positioned.
type Rect = Pick<DOMRect, 'left' | 'top' | 'width' | 'height'>

// Keep an element that starts or ends on screen, or travels across it.
export function crossesViewport(rect: Rect, viewport: Rect, x: number, y: number) {
  return (
    rect.left + rect.width + Math.max(0, x) >= viewport.left &&
    rect.top + rect.height + Math.max(0, y) >= viewport.top &&
    rect.left + Math.min(0, x) <= viewport.left + viewport.width &&
    rect.top + Math.min(0, y) <= viewport.top + viewport.height
  )
}

export function cardTravel(card: Rect, project: Rect) {
  const dx = project.left - card.left + (project.width - card.width) / 2
  const dy = project.top - card.top + (project.height - card.height) / 2
  const distance = Math.hypot(dx, dy)
  const amount = distance ? Math.min(0.32, 98 / distance, (card.width * 0.42) / distance) : 0
  return { x: dx * amount, y: dy * amount, distance }
}

export function cardTiming(index: number, count: number, opening: boolean) {
  // Group distant siblings so the last card is ready within 300 ms,
  // independent of the number of sessions in the project.
  const rank = opening ? index : count - index - 1
  const fraction = Math.min(1, rank / Math.max(4, count - 1))
  return opening
    ? { delay: 24 + Math.round(56 * fraction), ms: 218 }
    : { delay: Math.round(28 * fraction), ms: 148 }
}
