// One stride per grid row, or per photograph in a horizontal reel.
// Include the gap between each spacer and the first/last rendered cell only once.
export function photoWindow(
  total: number,
  index: number,
  cols: number,
  stride: number,
  gap: number,
  size: number,
  scroll: number,
  reveal: boolean,
) {
  const rows = Math.ceil(total / cols)
  const start = Math.floor(Math.max(index, 0) / cols) * stride
  const extent = Math.max(0, rows * stride - gap)
  let offset = Math.min(Math.max(0, scroll), Math.max(0, extent - size))
  if (reveal && index >= 0) offset = Math.min(start, Math.max(offset, start + stride - gap - size))
  const extra = cols === 1 ? 4 : 2
  const from = Math.max(0, Math.floor(offset / stride) - extra)
  const to = Math.min(rows, Math.ceil((offset + size) / stride) + extra)
  return {
    offset,
    first: from * cols,
    last: Math.min(total, to * cols),
    before: Math.max(0, from * stride - gap),
    after: Math.max(0, (rows - to) * stride - gap),
  }
}
