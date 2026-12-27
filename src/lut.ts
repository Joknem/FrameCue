import { limit } from './model.ts'
export type Cube = { size: number; min: number[]; max: number[]; table: Float32Array }
export type LutLink = { key: string; amount: number }
export const cubeLimit = 18 * 1024 * 1024
const attached = new WeakMap<LutLink, Cube>()
export const tableOf = (link?: LutLink) => (link ? attached.get(link) : undefined)
export function attach(link: LutLink, cube: Cube) {
  attached.set(link, cube)
  return link
}
export function lutAmount(link: LutLink, amount: number) {
  const next = { key: link.key, amount }
  const table = tableOf(link)
  return table ? attach(next, table) : next
}
export function readLut(input: unknown): LutLink {
  const v = input as LutLink
  if (
    !v ||
    typeof v.key !== 'string' ||
    !/^[a-f0-9]{64}$/.test(v.key) ||
    !Number.isInteger(v.amount) ||
    v.amount < 1 ||
    v.amount > 100
  )
    throw Error('无效的 LUT 记录')
  return { key: v.key, amount: v.amount }
}
export function parseCube(text: string): Cube {
  const invalid = () => Error('无效的 .cube 文件，请检查阶数、范围与数据行')
  if (!text || text.length > cubeLimit) throw invalid()
  let size = 0,
    min = [0, 0, 0],
    max = [1, 1, 1],
    count = 0
  let table: Float32Array | undefined
  const seen = new Set<string>()
  // Read one line at a time, even for 65³ LUTs.
  for (const line of text.matchAll(/[^\r\n]+/g)) {
    const row = line[0].split('#', 1)[0].trim()
    if (!row || /^TITLE\s+/i.test(row)) continue
    const parts = row.split(/\s+/)
    const name = parts[0].toUpperCase()
    if (name === 'LUT_1D_SIZE') throw Error('暂不支持一维或混合 LUT，请导出 3D .cube')
    if (name === 'LUT_3D_SIZE') {
      if (size || parts.length !== 2) throw invalid()
      size = Number(parts[1])
      if (!Number.isInteger(size) || size < 2 || size > 65) throw Error('支持 2 至 65 阶的 3D LUT')
      table = new Float32Array(size ** 3 * 3)
    } else if (['DOMAIN_MIN', 'DOMAIN_MAX', 'LUT_3D_INPUT_RANGE'].includes(name)) {
      if (count || seen.has(name)) throw invalid()
      const values = parts.slice(1).map(Number)
      if (values.some((v) => !Number.isFinite(v) || Math.abs(v) > 1e6)) throw invalid()
      if (name === 'LUT_3D_INPUT_RANGE') {
        if (values.length !== 2 || seen.size) throw invalid()
        min.fill(values[0])
        max.fill(values[1])
      } else {
        if (values.length !== 3 || seen.has('LUT_3D_INPUT_RANGE')) throw invalid()
        if (name === 'DOMAIN_MIN') min = values
        else max = values
      }
      seen.add(name)
    } else {
      if (!table || parts.length !== 3 || count >= table.length) throw invalid()
      for (const part of parts) {
        const n = Number(part)
        if (!Number.isFinite(n) || Math.abs(n) > 1e6) throw invalid()
        table[count++] = n
      }
    }
  }
  if (!table || count !== table.length || max.some((v, i) => v <= min[i])) throw invalid()
  return { size, min, max, table }
}

// Red varies fastest. Precompute the coordinates for each input channel.
export function mapCube(data: Uint8ClampedArray, cube: Cube, amount: number) {
  const { size: n, table: t, min, max } = cube
  const weights = new Float32Array(768)
  const offset = new Uint32Array(768)
  for (let channel = 0; channel < 3; channel++) {
    for (let v = 0; v < 256; v++) {
      const x = limit((v / 255 - min[channel]) / (max[channel] - min[channel]), 0, 1) * (n - 1)
      const lo = Math.min(n - 2, Math.floor(x)),
        j = channel * 256 + v
      weights[j] = x - lo
      offset[j] = lo * 3 * n ** channel
    }
  }
  const u = 3 * n,
    w = u * n,
    f = amount / 100
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1] + 256,
      b = data[i + 2] + 512
    const x = weights[r],
      y = weights[g],
      z = weights[b]
    const start = offset[r] + offset[g] + offset[b]
    for (let c = 0; c < 3; c++) {
      const j = start + c
      const a = (t[j] * (1 - x) + t[j + 3] * x) * (1 - y) + (t[j + u] * (1 - x) + t[j + u + 3] * x) * y
      const d =
        (t[j + w] * (1 - x) + t[j + w + 3] * x) * (1 - y) +
        (t[j + w + u] * (1 - x) + t[j + w + u + 3] * x) * y
      data[i + c] = data[i + c] * (1 - f) + limit(a * (1 - z) + d * z, 0, 1) * 255 * f
    }
  }
}
