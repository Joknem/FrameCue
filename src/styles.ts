import { fields, keys, neutral, looks, limit, type Edit, type Field, type Tone } from './model.ts'
import { clean, readFinish, unchanged, type Finish } from './color.ts'
import { curveTable, readCurves, channels, type Curves } from './curves.ts'
import { clearTexture, readTexture, hasTexture, type Texture } from './texture.ts'
import { lutAmount, tableOf, readLut, type LutLink } from './lut.ts'

export const sections = {
  light: '光影',
  color: '饱和度',
  curves: '曲线',
  mix: 'HSL 分色',
  grade: '色彩分级',
  detail: '细节',
  texture: '胶片质感',
  lut: 'LUT',
  exposure: '曝光',
  wb: '白平衡',
}
export type Section = keyof typeof sections
export type Patch = {
  tone: Partial<Tone>
  curves?: Curves
  finish?: Finish
  parts: Section[]
  texture?: Texture
  lut?: LutLink
}
export type Style = {
  id: string
  name: string
  group: string
  note: string
  kind: 'film' | 'look' | 'custom' | 'lut'
  patch: Patch
}
const section = (k: Field): Section =>
  k === 'exposure'
    ? 'exposure'
    : k === 'tint' || k === 'warmth'
      ? 'wb'
      : k === 'saturation' || k === 'vibrance'
        ? 'color'
        : 'light'
const rnd = (x: number) => Math.round(x)
const lerp = (a: number, b: number, t: number) => rnd(a + (b - a) * t)

export function captureStyle(edit: Edit, parts: Section[]): Patch {
  const tone: Partial<Tone> = {}
  for (const k of keys) if (parts.includes(section(k))) tone[k] = edit.tone[k]
  const p: Patch = { tone, parts }
  if (parts.includes('curves') && edit.curves) p.curves = edit.curves
  if (parts.some((k) => ['mix', 'grade', 'detail'].includes(k))) {
    const f = edit.finish ?? clean
    p.finish = {
      ...clean,
      mix: parts.includes('mix') ? f.mix : clean.mix,
      grade: parts.includes('grade') ? f.grade : clean.grade,
      ...(parts.includes('detail')
        ? { vignette: f.vignette, sharpness: f.sharpness, clarity: f.clarity }
        : {}),
    }
  }
  if (parts.includes('texture') && edit.texture) p.texture = edit.texture
  if (parts.includes('lut') && edit.lut) p.lut = edit.lut
  return p
}
export function decodePatch(input: unknown): Patch {
  const v = input as Patch
  const bad = () => Error('预设内容不完整或参数越界')
  if (
    !v ||
    !Array.isArray(v.parts) ||
    !v.parts.length ||
    v.parts.length > 10 ||
    !v.parts.every((k) => typeof k === 'string' && Object.hasOwn(sections, k))
  )
    throw bad()
  const tone = { ...neutral }
  for (const k of keys)
    if (v.parts.includes(section(k))) {
      const n = v.tone?.[k]
      if (typeof n !== 'number' || !Number.isFinite(n) || Math.abs(n) > fields[k][1]) throw bad()
      tone[k] = n
    }
  return captureStyle(
    {
      tone,
      geo: { angle: 0, mirror: false, x: 0.5, y: 0.5, ratio: '原画幅' },
      curves: v.curves === undefined ? undefined : readCurves(v.curves),
      finish: v.finish === undefined ? undefined : readFinish(v.finish),
      texture: v.texture === undefined ? undefined : readTexture(v.texture),
      lut: v.lut === undefined ? undefined : readLut(v.lut),
    },
    [...new Set(v.parts)],
  )
}

function mixCurves(a: Curves | undefined, b: Curves | undefined, t: number) {
  if (!t) return a
  if (t === 1) return b
  const out: Curves = {}
  for (const k of channels) {
    const x = a?.[k],
      y = b?.[k]
    if (!x && !y) continue
    if (x && y && JSON.stringify(x) === JSON.stringify(y)) {
      out[k] = x
      continue
    }
    const base = x ? curveTable(x) : undefined,
      goal = y ? curveTable(y) : undefined
    const grid = x && y ? Array.from({ length: 16 }, (_, i) => i * 17) : (x ?? y)!.map((p) => p[0])
    out[k] = grid.map((i) => [i, lerp(base?.[i] ?? i, goal?.[i] ?? i, t)])
  }
  return Object.keys(out).length ? out : undefined
}
export function blendStyle(
  base: Edit,
  p: Patch,
  amount: number,
  lockExposure = false,
  lockWB = false,
): Edit {
  const t = limit(amount, 0, 1)
  if (!t) return base
  const next: Edit = { ...base, tone: { ...base.tone } }
  for (const k of keys) {
    if (p.tone[k] === undefined || (lockExposure && k === 'exposure') || (lockWB && section(k) === 'wb'))
      continue
    const step = fields[k][2]
    next.tone[k] = Number(
      (rnd((base.tone[k] + (p.tone[k]! - base.tone[k]) * t) / step) * step).toFixed(2),
    )
  }
  const has = (k: Section) => p.parts.includes(k)
  if (has('curves')) next.curves = mixCurves(base.curves, p.curves, t)
  if (has('mix') || has('grade') || has('detail')) {
    const a = base.finish ?? clean,
      b = p.finish ?? clean
    const f: Finish = { ...a }
    if (has('mix'))
      f.mix = a.mix.map((m, i) => ({
        hue: lerp(m.hue, b.mix[i].hue, t),
        lightness: lerp(m.lightness, b.mix[i].lightness, t),
        saturation: lerp(m.saturation, b.mix[i].saturation, t),
      }))
    if (has('grade'))
      f.grade = a.grade.map((g, i) => {
        const h = b.grade[i]
        const hue = !g.saturation
          ? h.hue
          : !h.saturation
            ? g.hue
            : (rnd(g.hue + (((h.hue - g.hue + 540) % 360) - 180) * t) + 360) % 360
        return { hue: t === 1 ? h.hue : hue, saturation: lerp(g.saturation, h.saturation, t) }
      })
    if (has('detail'))
      for (const k of ['clarity', 'sharpness', 'vignette'] as const) f[k] = lerp(a[k], b[k], t)
    next.finish = unchanged(f) ? undefined : f
  }
  if (has('texture')) {
    const a = base.texture ?? clearTexture,
      b = p.texture ?? clearTexture
    const texture = {
      grain: lerp(a.grain, b.grain, t),
      size: lerp(a.size, b.size, t),
      bloom: lerp(a.bloom, b.bloom, t),
      halation: lerp(a.halation, b.halation, t),
    }
    next.texture = hasTexture(texture) ? texture : undefined
  }
  if (has('lut')) {
    const old = base.lut,
      link = p.lut ?? old
    const weight = lerp(
      old && old.key === link?.key && (!p.lut || tableOf(old)) ? old.amount : 0,
      p.lut?.amount ?? 0,
      t,
    )
    next.lut = link && weight ? lutAmount(link, weight) : undefined
  }
  return next
}

function stock(
  name: string,
  note: string,
  tone: Partial<Tone>,
  points: number[],
  low: number,
  high: number,
  mix: number[][],
  texture: Texture,
): Style {
  const finish: Finish = {
    ...clean,
    grade: [
      { hue: low, saturation: low ? 14 : 0 },
      clean.grade[1],
      { hue: high, saturation: high ? 11 : 0 },
    ],
    mix: clean.mix.map((v, i) => {
      const r = mix.find((row) => row[0] === i)
      return r ? { hue: r[1], saturation: r[2], lightness: r[3] } : v
    }),
  }
  return {
    id: 'stock-' + name,
    name,
    group: '原创胶片',
    note,
    kind: 'film',
    patch: {
      parts: ['light', 'color', 'wb', 'curves', 'mix', 'grade', 'texture'],
      tone: { ...neutral, ...tone },
      curves: { rgb: points.map((v, i) => [[0, 54, 128, 202, 255][i], v]) },
      finish,
      texture,
    },
  }
}
export const stocks = [
  stock(
    '晴屿 100',
    '清透日光 · 浅青蓝与明净的高光',
    { highlights: -26, shadows: 15, warmth: -7, vibrance: 16 },
    [4, 59, 138, 212, 251],
    193,
    47,
    [
      [5, -19, -5, 15],
      [3, -15, -9, 7],
    ],
    { grain: 8, size: 15, bloom: 7, halation: 3 },
  ),
  stock(
    '暖砂 200',
    '琥珀色高光 · 柔和的暖调反差',
    { warmth: 25, contrast: 10, highlights: -18, shadows: 7, vibrance: 8 },
    [7, 51, 133, 211, 249],
    205,
    38,
    [
      [3, -30, -18, 5],
      [1, -4, 10, 6],
    ],
    { grain: 18, size: 35, bloom: 11, halation: 15 },
  ),
  stock(
    '春信 400',
    '柔和肤色 · 淡粉色的明亮中间调',
    { warmth: 11, tint: 9, shadows: 20, contrast: -10, saturation: -11 },
    [13, 65, 142, 214, 247],
    214,
    22,
    [
      [1, 3, -9, 15],
      [3, -13, -25, 7],
    ],
    { grain: 17, size: 35, bloom: 21, halation: 9 },
  ),
  stock(
    '青野 400',
    '雨后森林 · 冷绿色与深色阴影',
    { warmth: -10, tint: -10, contrast: 15, highlights: -18, vibrance: 9 },
    [3, 42, 121, 204, 245],
    177,
    68,
    [
      [3, 28, -5, -12],
      [2, 10, -17, -9],
      [5, -13, -19, -4],
    ],
    { grain: 23, size: 42, bloom: 6, halation: 10 },
  ),
  stock(
    '夜航 800T',
    '冷蓝夜色 · 霓虹灯边缘泛暖',
    { warmth: -28, contrast: 21, vibrance: 16, blacks: -5, highlights: -24 },
    [4, 40, 117, 210, 247],
    225,
    32,
    [
      [5, -17, 15, -8],
      [0, 8, 17, 2],
    ],
    { grain: 34, size: 62, bloom: 20, halation: 67 },
  ),
  stock(
    '银幕 400',
    '黑白纪实 · 深黑与细腻银盐颗粒',
    { saturation: -100, contrast: 18, shadows: 10, highlights: -19 },
    [6, 40, 126, 215, 253],
    0,
    0,
    [],
    { grain: 30, size: 48, bloom: 5, halation: 0 },
  ),
  stock(
    '旧夏 200',
    '褪色的夏日 · 轻雾与晒暖的黑场',
    { warmth: 21, tint: 6, contrast: -11, saturation: -23, shadows: 11 },
    [23, 64, 139, 203, 242],
    159,
    42,
    [
      [3, -36, -16, 8],
      [5, -12, -20, 5],
    ],
    { grain: 29, size: 52, bloom: 19, halation: 21 },
  ),
]
for (const s of stocks) delete s.patch.tone.exposure
export const builtins: Style[] = looks.map(({ name, settings }, i) => ({
  id: 'look-' + i,
  kind: 'look',
  name,
  group: '经典',
  note: [
    '重置基础调色',
    '柔暖阳光与通透暗部',
    '低饱和的冷青色',
    '明暗分明的夕照',
    '抬高黑场，柔化对比',
    '深绿与浓郁色彩',
    '高反差黑白',
  ][i],
  patch: { parts: ['light', 'color', 'wb', 'exposure'], tone: settings },
}))
