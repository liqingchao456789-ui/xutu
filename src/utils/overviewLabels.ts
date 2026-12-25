type Label = { id: string; cx: number; cy: number; size: number; left: number; top: number }
// At small zoom levels the labels can be wider than an entire project.
// Resolve each row together instead of hiding the later labels.
export function spaceLabels(items: Label[], width: number, height: number, distribute = true) {
  const result = new Map<string, { left: number; top: number }>()
  if (!distribute) {
    const used: Label[] = []
    for (const item of items) {
      const { left, top, size, cx, cy } = item
      if (
        cx < 0 ||
        cy < 0 ||
        cx > width ||
        cy > height ||
        used.some(
          (p) =>
            Math.abs(p.top - top) < 34 && p.left < left + size + 5 && left < p.left + p.size + 5,
        )
      )
        continue
      used.push(item)
      result.set(item.id, { left, top })
    }
    return result
  }
  const rows: { top: number; items: Label[]; span: number }[] = []
  const inset = 6,
    gap = 7
  for (const item of [...items].sort((a, b) => a.cy - b.cy || a.cx - b.cx)) {
    if (item.cx < 0 || item.cy < 0 || item.cx > width || item.cy > height) continue
    const top = Math.max(inset, Math.min(item.top, height - 30 - inset))
    let row = rows.find(
      (r) => Math.abs(r.top - top) < 34 && r.span + gap + item.size <= width - inset * 2,
    )
    if (!row) {
      row = { top, items: [], span: 0 }
      rows.push(row)
    }
    row.span += item.size + (row.items.length ? gap : 0)
    row.items.push(item)
  }
  let next = inset
  for (const row of rows) {
    row.top = Math.max(next, row.top)
    next = row.top + 36
  }
  next = height - 30 - inset
  for (const row of rows.reverse()) {
    row.top = Math.min(next, row.top)
    next = row.top - 36
    if (row.top < 0) continue
    // Merge overlapping runs around their mean start. Free-standing
    // labels stay at their cards, even in a sparse row.
    const runs: { labels: Label[]; x: number; width: number }[] = []
    for (const item of row.items.sort((a, b) => a.cx - b.cx)) {
      let run = { labels: [item], x: item.left, width: item.size }
      while (runs.length) {
        const last = runs[runs.length - 1]
        if (last.x + last.width + gap <= run.x) break
        runs.pop()
        const labels = last.labels.concat(run.labels)
        const x =
          (last.x * last.labels.length + (run.x - last.width - gap) * run.labels.length) /
          labels.length
        run = { labels, x, width: last.width + gap + run.width }
      }
      runs.push(run)
    }
    let right = width - inset
    for (const run of runs.slice().reverse()) {
      run.x = Math.min(run.x, right - run.width)
      right = run.x - gap
    }
    let x = inset
    for (const run of runs) {
      x = Math.max(x, run.x)
      for (const item of run.labels) {
        result.set(item.id, { left: x, top: row.top })
        x += item.size + gap
      }
    }
  }
  return result
}
