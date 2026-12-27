import { bands, clean, closestBand, hueAngle, unchanged } from './color.ts'
import { develop, type Frame } from './engine.ts'
import { empty, fields, keys, limit, neutral, type Edit, type Tone, type Field } from './model.ts'
import type { Points } from './curves.ts'

const square = (n: number) => n * n
const bounded = (n: number, max: number) => Math.round(limit(n, -max, max))
const lum = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b

// Robust brightness landmarks and opponent color statistics in display space.
function profile(data: Uint8ClampedArray) {
  const hist = new Uint32Array(256)
  let warm = 0,
    tint = 0,
    chroma = 0,
    clipped = 0
  const n = data.length / 4
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2],
      hi = Math.max(r, g, b)
    hist[Math.round(lum(r, g, b))]++
    warm += limit(r - b, -90, 90)
    tint += limit((r + b) / 2 - g, -65, 65)
    chroma += hi - Math.min(r, g, b)
    if (hi >= 254 || hi <= 2) clipped++
  }
  const levels = [0.05, 0.25, 0.5, 0.75, 0.95].map((p) => {
    let left = p * n
    for (let i = 0; i < 256; i++) if ((left -= hist[i]) <= 0) return i
    return 255
  })
  return { levels, warm: warm / n, tint: tint / n, chroma: chroma / n, clipped: clipped / n }
}

function colors(data: Uint8ClampedArray) {
  const zones = clean.grade.map(() => ({ r: 0, g: 0, b: 0, n: 0 }))
  const hues = bands.map(() => ({ h: 0, s: 0, l: 0, n: 0 }))
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    const y = lum(r, g, b),
      hi = Math.max(r, g, b),
      d = hi - Math.min(r, g, b)
    const z = zones[y < 80 ? 0 : y < 170 ? 1 : 2]
    z.r += r - y
    z.g += g - y
    z.b += b - y
    z.n++
    if (d < 13) continue
    const h = hueAngle(r, g, b, hi, d),
      j = closestBand(h),
      bin = hues[j]
    bin.h += ((h - bands[j][1] + 540) % 360) - 180
    bin.s += d
    bin.l += y
    bin.n++
  }
  return { zones, hues }
}

// Deterministic five-color palette, seeded across the luminance distribution.
function palette(data: Uint8ClampedArray) {
  const pixels: number[][] = []
  for (let i = 0; i < data.length; i += 4)
    pixels.push([data[i], data[i + 1], data[i + 2], lum(data[i], data[i + 1], data[i + 2])])
  pixels.sort((a, b) => a[3] - b[3])
  let centers = [0.06, 0.25, 0.5, 0.75, 0.94].map((q) => pixels[Math.floor(q * pixels.length)])
  for (let k = 0; k < 6; k++) {
    const sums = centers.map(() => [0, 0, 0, 0])
    for (const p of pixels) {
      let best = Infinity,
        j = 0
      for (let a = 0; a < centers.length; a++) {
        const c = centers[a]
        const d = square(c[0] - p[0]) + square(c[1] - p[1]) + square(c[2] - p[2])
        if (d < best) {
          best = d
          j = a
        }
      }
      const s = sums[j]
      s[0] += p[0]
      s[1] += p[1]
      s[2] += p[2]
      s[3]++
    }
    centers = sums.map(([r, g, b, n], i) => (n ? [r / n, g / n, b / n, lum(r, g, b) / n] : centers[i]))
  }
  return centers
    .sort((a, b) => a[3] - b[3])
    .map(
      (c) =>
        '#' +
        c
          .slice(0, 3)
          .map((n) => Math.round(n).toString(16).padStart(2, '0'))
          .join(''),
    )
}

export type Fit = ReturnType<typeof fit>
// Search small bounded edits on a rendered proxy. Never substitute the reference pixels.
export function fit(source: ImageData, reference: ImageData) {
  const src: Frame = { width: source.width, height: source.height, data: source.data }
  const a = profile(source.data),
    b = profile(reference.data)
  const target = a.levels.map((n, i) => n + limit(b.levels[i] - n, -65, 65) * 0.76)
  const mono = b.chroma < 2 && a.chroma > 6
  const goal = {
    warm: a.warm + limit(b.warm - a.warm, -30, 30) * 0.8,
    tint: a.tint + limit(b.tint - a.tint, -18, 18) * 0.75,
    chroma: mono ? 0 : a.chroma + limit(b.chroma - a.chroma, -40, 40) * 0.8,
  }
  const delta = { ...neutral }
  function cost() {
    const p = profile(develop(src, { ...empty, tone: delta }).data)
    const loss = p.levels.reduce((sum, n, i) => sum + square(n - target[i]), 0) / 5
    return (
      loss +
      1.6 * square(p.warm - goal.warm) +
      1.6 * square(p.tint - goal.tint) +
      square(p.chroma - goal.chroma) +
      20000 * square(Math.max(0, p.clipped - Math.max(a.clipped, 0.015))) +
      0.009 * keys.reduce((s, k) => s + square(delta[k] * (k === 'exposure' ? 60 : 1)), 0)
    )
  }
  let score = cost()
  const steps: Partial<Tone> = {
    exposure: 0.35,
    contrast: 24,
    shadows: 26,
    highlights: 26,
    warmth: 26,
    tint: 20,
    saturation: 30,
  }
  for (const scale of [1, 0.55, 0.25])
    for (const k of Object.keys(steps) as Field[]) {
      const from = delta[k]
      let best = from
      for (const sign of [-1, 1]) {
        const step = fields[k][2]
        delta[k] = Number((Math.round((from + sign * steps[k]! * scale) / step) * step).toFixed(2))
        const c = cost()
        if (c < score) {
          score = c
          best = delta[k]
        }
      }
      delta[k] = best
    }
  if (mono) delta.saturation = -100
  const result = develop(src, { ...empty, tone: delta })
  const final = profile(result.data)
  const curve = target.map((v, i) =>
    bounded((v - final.levels[i]) * (i === 0 || i === 4 ? 0.24 : 0.5), 12),
  )
  const s = colors(result.data),
    t = colors(reference.data)
  const mix = s.hues.map((p, i) => {
    const q = t.hues[i]
    if (mono || p.n < source.data.length * 0.003 || q.n < reference.data.length * 0.003)
      return clean.mix[i]
    return {
      hue: bounded((q.h / q.n - p.h / p.n) * 1.2, 30),
      saturation: bounded((q.s / q.n - p.s / p.n) * 0.55, 25),
      lightness: bounded((q.l / q.n - p.l / p.n) * 0.18, 15),
    }
  })
  const grade = s.zones.map((p, i) => {
    const q = t.zones[i]
    if (mono || p.n < source.data.length * 0.006 || q.n < reference.data.length * 0.006)
      return clean.grade[i]
    const r = q.r / q.n - p.r / p.n,
      g = q.g / q.n - p.g / p.n,
      b = q.b / q.n - p.b / p.n
    const saturation = bounded((Math.max(r, g, b) - Math.min(r, g, b)) * 0.76, i === 1 ? 13 : 24)
    return { hue: saturation ? Math.round(hueAngle(r, g, b)) % 360 : 0, saturation }
  })
  const temp = mono ? '黑白' : b.warm - a.warm > 5 ? '偏暖' : b.warm - a.warm < -5 ? '偏冷' : '中性'
  const light = b.levels[2] - a.levels[2]
  const range = b.levels[4] - b.levels[0] - a.levels[4] + a.levels[0]
  return {
    delta,
    mix,
    grade,
    curve,
    palette: palette(reference.data),
    reason: [
      temp,
      light > 10 ? '提亮中间调' : light < -10 ? '压低中间调' : '保留中间调',
      range > 12 ? '增强反差' : range < -12 ? '柔化反差' : '反差接近',
    ].join(' · '),
  }
}

export function matchEdit(
  base: Edit,
  fit: Fit,
  color: number,
  light: number,
  lock: boolean,
  skin: boolean,
  ai?: Tone,
): Edit {
  const c = limit(color / 100, 0, 1),
    l = limit(light / 100, 0, 1)
  if (!c && !l) return base
  const tone = { ...base.tone }
  for (const k of keys) {
    if (lock && k === 'exposure') continue
    const [, max, step] = fields[k]
    const weight = ['warmth', 'tint', 'vibrance', 'saturation'].includes(k)
      ? c * (skin && ['warmth', 'tint'].includes(k) ? 0.62 : 1)
      : l
    const d = ai ? (ai[k] - tone[k]) * 0.72 + fit.delta[k] * 0.28 : fit.delta[k]
    if (weight && d)
      tone[k] = Number(limit(Math.round((tone[k] + weight * d) / step) * step, -max, max).toFixed(2))
  }
  const next: Edit = { ...base, tone }
  if (l && fit.curve.some(Boolean)) {
    const old: Points = base.curves?.rgb ?? [
      [0, 0],
      [64, 64],
      [128, 128],
      [192, 192],
      [255, 255],
    ]
    const rgb: Points = old.map(([x, y]) => {
      const v = (y * 4) / 255,
        i = Math.min(3, Math.floor(v))
      return [
        x,
        Math.round(limit(y + l * (fit.curve[i] * (i + 1 - v) + fit.curve[i + 1] * (v - i)), 0, 255)),
      ]
    })
    if (rgb.some((p, i) => p[1] !== old[i][1])) next.curves = { ...base.curves, rgb }
  }
  if (c) {
    const old = base.finish ?? clean
    const mix = old.mix.map((m, i) => {
      const w = c * (skin && i < 2 ? 0.15 : 1),
        d = fit.mix[i]
      return {
        hue: bounded(m.hue + w * d.hue, 100),
        saturation: bounded(m.saturation + w * d.saturation, 100),
        lightness: bounded(m.lightness + w * d.lightness, 100),
      }
    })
    const grade = old.grade.map((g, i) => {
      const d = fit.grade[i],
        s = d.saturation * c * (skin && i === 1 ? 0.35 : 1)
      if (s < 0.5) return g
      const rad = Math.PI / 180
      const x = g.saturation * Math.cos(g.hue * rad) + s * Math.cos(d.hue * rad)
      const y = g.saturation * Math.sin(g.hue * rad) + s * Math.sin(d.hue * rad)
      return {
        hue: (Math.round(Math.atan2(y, x) / rad) + 360) % 360,
        saturation: bounded(Math.hypot(x, y), 100),
      }
    })
    const f = { ...old, mix, grade }
    if (!unchanged(f)) next.finish = f
  }
  return next
}
