import { limit } from './model.ts'
export type Texture = { grain: number; size: number; bloom: number; halation: number }
export const clearTexture: Texture = { grain: 0, size: 35, bloom: 0, halation: 0 }
export const hasTexture = (t: Texture) => !!(t.grain || t.bloom || t.halation)
export function readTexture(input: unknown): Texture {
  const t = input as Texture
  if (!t || [t.grain, t.size, t.bloom, t.halation].some((v) => !Number.isInteger(v) || v < 0 || v > 100))
    throw Error('无效的胶片质感设置')
  return { grain: t.grain, size: t.size, bloom: t.bloom, halation: t.halation }
}
function radii(long: number) {
  return [Math.max(1, Math.round(long / 155)), Math.max(1, Math.round(long / 320))]
}
export function glowPadding(long: number, t?: Texture) {
  if (!t?.bloom && !t?.halation) return 0
  const [a, b] = radii(long)
  return t.bloom ? a + b : 2 * b
}

// Two running box passes approximate a soft highlight halo without a full RGB copy.
function blur(values: Float32Array, temp: Float32Array, w: number, h: number, r: number) {
  for (let y = 0; y < h; y++) {
    const base = y * w
    let s = 0
    for (let x = 0; x <= Math.min(w - 1, r); x++) s += values[base + x]
    for (let x = 0; x < w; x++) {
      temp[base + x] = s / (Math.min(x, r) + Math.min(w - 1 - x, r) + 1)
      if (x >= r) s -= values[base + x - r]
      if (x + r + 1 < w) s += values[base + x + r + 1]
    }
  }
  const sums = new Float64Array(w)
  for (let y = 0; y <= Math.min(h - 1, r); y++) for (let x = 0; x < w; x++) sums[x] += temp[y * w + x]
  for (let y = 0; y < h; y++) {
    const n = Math.min(y, r) + Math.min(h - 1 - y, r) + 1
    for (let x = 0; x < w; x++) {
      values[y * w + x] = sums[x] / n
      if (y >= r) sums[x] -= temp[(y - r) * w + x]
      if (y + r + 1 < h) sums[x] += temp[(y + r + 1) * w + x]
    }
  }
}
function noise(x: number, y: number) {
  let n = Math.imul(x, 0x1f1f1f1f) ^ Math.imul(y, 0x6c8e9cf5)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296 - 0.5
}

// Anchor grain to absolute crop coordinates so adjacent strips always agree.
export function texturePass(image: ImageData, t: Texture, long: number, x0: number, y0: number) {
  const { data: p, width: w, height: h } = image
  let glow: Float32Array | undefined
  if (t.bloom || t.halation) {
    const [a, b] = radii(long)
    glow = new Float32Array(w * h)
    const temp = new Float32Array(w * h)
    for (let i = 0, j = 0; i < p.length; i += 4, j++) {
      const v = Math.max(0, (p[i] * 0.213 + p[i + 1] * 0.715 + p[i + 2] * 0.072 - 159) / 96)
      glow[j] = v * v
    }
    blur(glow, temp, w, h, t.bloom ? a : b)
    blur(glow, temp, w, h, b)
  }
  const cell = 1 + t.size * 0.01 * (0.8 + long / 1150)
  const weight = Math.min(1, (cell - 1) * 1.3)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i += 4) {
      const l = (p[i] * 0.213 + p[i + 1] * 0.715 + p[i + 2] * 0.072) / 255
      const strength = t.grain * 0.43 * (0.32 + 2.72 * l * (1 - l))
      let v = 0
      if (t.grain) {
        const u = x + x0,
          j = y + y0
        v = noise(u, j)
        if (cell > 1) {
          const a = u / cell,
            b = j / cell,
            c = Math.floor(a),
            d = Math.floor(b),
            s = a - c,
            r = b - d
          const coarse =
            (noise(c, d) * (1 - s) + noise(c + 1, d) * s) * (1 - r) +
            (noise(c, d + 1) * (1 - s) + noise(c + 1, d + 1) * s) * r
          v = v * (1 - 0.46 * weight) + coarse * 0.95 * weight
        }
        v *= strength
      }
      const haze = glow?.[i / 4] ?? 0
      const light = haze * t.bloom * 1.28 * (1 - 0.68 * l)
      const warm = limit(haze - Math.max(0, (l - 0.65) * 1.8), 0, 1) * t.halation * 1.5
      p[i] += light + warm + v
      p[i + 1] += light + warm * 0.27 + v
      p[i + 2] += light + warm * 0.055 + v
    }
}
