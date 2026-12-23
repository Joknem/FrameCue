import { limit } from './model.ts'

export const bands = [
  ['红', 0],
  ['橙', 30],
  ['黄', 60],
  ['绿', 120],
  ['青', 180],
  ['蓝', 235],
  ['紫', 275],
  ['洋红', 320],
] as const
export const zones = ['阴影', '中间调', '高光'] as const
export type Mix = { hue: number; saturation: number; lightness: number }
export type Grade = { hue: number; saturation: number }
export type Finish = {
  mix: Mix[]
  grade: Grade[]
  clarity: number
  sharpness: number
  vignette: number
}

export const clean: Finish = {
  mix: bands.map(() => ({ hue: 0, saturation: 0, lightness: 0 })),
  grade: zones.map(() => ({ hue: 0, saturation: 0 })),
  clarity: 0,
  sharpness: 0,
  vignette: 0,
}
export const mixed = (m: Mix) => !!(m.hue || m.saturation || m.lightness)
export const unchanged = (v: Finish) =>
  !v.mix.some(mixed) &&
  !v.grade.some((g) => g.hue || g.saturation) &&
  !v.clarity &&
  !v.sharpness &&
  !v.vignette

export function readFinish(input: unknown): Finish {
  const value = input as Finish
  const invalid = () => new Error('无效的色彩或细节参数')
  function num(n: number, min = -100, max = 100) {
    if (!Number.isInteger(n) || n < min || n > max) throw invalid()
    return n
  }
  if (
    !Array.isArray(value?.mix) ||
    value.mix.length !== bands.length ||
    !Array.isArray(value.grade) ||
    value.grade.length !== zones.length
  )
    throw invalid()
  return {
    mix: value.mix.map((m) => ({
      hue: num(m?.hue),
      saturation: num(m?.saturation),
      lightness: num(m?.lightness),
    })),
    grade: value.grade.map((g) => ({ hue: num(g?.hue, 0, 359), saturation: num(g?.saturation, 0) })),
    clarity: num(value.clarity),
    sharpness: num(value.sharpness, 0),
    vignette: num(value.vignette),
  }
}

export function hueAngle(
  r: number,
  g: number,
  b: number,
  hi = Math.max(r, g, b),
  d = hi - Math.min(r, g, b),
) {
  if (!d) return 0
  const h = hi === r ? (g - b) / d : hi === g ? (b - r) / d + 2 : (r - g) / d + 4
  return (h < 0 ? h + 6 : h) * 60
}
export function closestBand(degrees: number) {
  const distance = (a: number) => Math.abs(((degrees - a + 540) % 360) - 180)
  return bands.reduce((best, band, i) => (distance(band[1]) < distance(bands[best][1]) ? i : best), 0)
}

function primary(h: number) {
  const d = Math.abs(((h + 540) % 360) - 180)
  return limit(2 - d / 60, 0, 1)
}

// Smooth cyclic interpolation at 1/8 degree. Untouched colors skip HSL entirely.
function mixer(mix: Mix[]) {
  const map = new Float32Array(360 * 8 * 6)
  let a = 0
  for (let i = 0; i < 360 * 8; i++) {
    const h = i / 8
    if (a + 1 < bands.length && h >= bands[a + 1][1]) a++
    const b = (a + 1) % bands.length
    const x = (h - bands[a][1]) / ((b ? bands[b][1] : 360) - bands[a][1])
    const t = x * x * (3 - 2 * x)
    const blend = (k: keyof Mix) => mix[a][k] * (1 - t) + mix[b][k] * t
    const shift = blend('hue') * 0.45,
      sat = blend('saturation') / 100,
      light = blend('lightness') * 0.006
    if (!shift && !sat && !light) continue
    const j = i * 6
    map[j] = 1
    map[j + 1] = sat
    map[j + 2] = light
    map[j + 3] = primary(h + shift) * 2 - 1
    map[j + 4] = primary(h + shift - 120) * 2 - 1
    map[j + 5] = primary(h + shift - 240) * 2 - 1
  }
  return map
}

// Use a luminance-neutral tint vector and taper it to zero at black and white.
function grading(z: Grade[]) {
  const map = new Float32Array(256 * 3)
  z.forEach(({ hue, saturation }, i) => {
    if (!saturation) return
    const r = primary(hue),
      g = primary(hue - 120),
      b = primary(hue - 240)
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b
    for (let n = 0; n < 256; n++) {
      const x = n / 255,
        j = 1 - x
      const weight = i === 0 ? j * j : i === 1 ? 2 * x * j : x * x
      const amount = weight * 4 * x * j * saturation
      map[n * 3] += (r - l) * amount
      map[n * 3 + 1] += (g - l) * amount
      map[n * 3 + 2] += (b - l) * amount
    }
  })
  return map
}

export function colorTransform(f: Finish) {
  const hue = f.mix.some(mixed) ? mixer(f.mix) : null
  const tint = f.grade.some((g) => g.saturation) ? grading(f.grade) : null
  if (!hue && !tint) return
  return (out: Uint8ClampedArray, i: number, r: number, g: number, b: number) => {
    if (hue) {
      r = limit(r, 0, 255)
      g = limit(g, 0, 255)
      b = limit(b, 0, 255)
      const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        d = max - min
      if (d > 0.0001) {
        const j = (Math.round(hueAngle(r, g, b, max, d) * 8) % 2880) * 6
        if (hue[j]) {
          const l = (max + min) * 0.5
          const s = d / (2 * Math.min(l, 255 - l))
          const light = hue[j + 2] * Math.min(1, d / 18)
          const adj = l + light * (light < 0 ? l : 255 - l)
          const c = Math.min(adj, 255 - adj) * Math.min(1, s * (1 + hue[j + 1]))
          r = adj + c * hue[j + 3]
          g = adj + c * hue[j + 4]
          b = adj + c * hue[j + 5]
        }
      }
    }
    if (tint) {
      const j = 3 * limit(Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b), 0, 255)
      r += tint[j]
      g += tint[j + 1]
      b += tint[j + 2]
    }
    out[i] = r
    out[i + 1] = g
    out[i + 2] = b
  }
}
