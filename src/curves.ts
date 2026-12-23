export const channels = ['rgb', 'red', 'green', 'blue'] as const
export type Channel = (typeof channels)[number]
export type Point = readonly [number, number]
export type Points = readonly Point[]
export type Curves = Partial<Record<Channel, Points>>
export const diagonal: Points = [
  [0, 0],
  [255, 255],
]
export const maxPoints = 16
export const gap = 4

function validPoints(value: unknown): value is Points {
  return (
    Array.isArray(value) &&
    value.length >= 2 &&
    value.length <= maxPoints &&
    value.every(
      (p, i) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) &&
        (i === 0 ? p[0] === 0 : p[0] - value[i - 1][0] >= gap),
    ) &&
    value[value.length - 1][0] === 255
  )
}

export function readCurves(value: unknown): Curves {
  const invalid = () => new Error('无效的曲线记录')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  const curves: Curves = {}
  for (const [key, points] of Object.entries(value)) {
    if (!channels.some((c) => c === key) || !validPoints(points)) throw invalid()
    curves[key as Channel] = points
  }
  if (!Object.keys(curves).length) throw invalid()
  return curves
}

// Cubic Hermite segments. A change of direction has zero tangent. The
// harmonic mean limits the tangent on either side of a shallow segment.
export function curveTable(points: Points) {
  const slopes = points.slice(1).map(([x, y], i) => (y - points[i][1]) / (x - points[i][0]))
  const tangent = points.map((_, i) => {
    if (i === 0) return slopes[0]
    if (i === slopes.length) return slopes[i - 1]
    const a = slopes[i - 1],
      b = slopes[i]
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
  })
  const table = new Float32Array(256)
  for (let i = 0; i < slopes.length; i++) {
    const [start, lo] = points[i],
      [end, hi] = points[i + 1],
      span = end - start
    for (let x = start; x <= end; x++) {
      const t = (x - start) / span
      table[x] =
        lo +
        (hi - lo) * t * t * (3 - 2 * t) +
        span * t * (1 - t) * ((1 - t) * tangent[i] - t * tangent[i + 1])
    }
  }
  return table
}

export function lookup(table: Float32Array | undefined, x: number) {
  if (!table) return x
  if (x >= 255) return table[255]
  const i = Math.floor(x)
  return table[i] + (x - i) * (table[i + 1] - table[i])
}

export function movePoint(points: Points, index: number, x: number, y: number): Points {
  const next = points.slice()
  const left = index === 0 ? 0 : points[index - 1][0] + gap
  const right = index === points.length - 1 ? 255 : points[index + 1][0] - gap
  next[index] = [
    index === 0 || index === points.length - 1
      ? points[index][0]
      : Math.min(right, Math.max(left, Math.round(x))),
    Math.min(255, Math.max(0, Math.round(y))),
  ]
  return next
}
