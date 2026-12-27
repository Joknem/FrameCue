export const fields = {
  exposure: ['曝光', 3, 0.05],
  contrast: ['对比度', 100, 1],
  highlights: ['高光', 100, 1],
  shadows: ['阴影', 100, 1],
  whites: ['白色', 100, 1],
  blacks: ['黑色', 100, 1],
  warmth: ['色温', 100, 1],
  tint: ['色调', 100, 1],
  vibrance: ['自然饱和度', 100, 1],
  saturation: ['饱和度', 100, 1],
} as const
export type Field = keyof typeof fields
export type Tone = Record<Field, number>
export const keys = Object.keys(fields) as Field[]
export const neutral = Object.fromEntries(keys.map((k) => [k, 0])) as Tone

export const looks: { name: string; settings: Tone }[] = [
  ['原色', {}],
  [
    '暖阳',
    { exposure: 0.15, warmth: 29, contrast: 14, highlights: -30, shadows: 22, vibrance: 15, blacks: -8 },
  ],
  [
    '青岚',
    {
      exposure: -0.1,
      warmth: -38,
      tint: -12,
      contrast: 16,
      highlights: -22,
      shadows: 18,
      saturation: -12,
    },
  ],
  ['暮光', { exposure: -0.45, contrast: 24, warmth: 45, tint: 19, shadows: -15, vibrance: 18 }],
  [
    '柔雾',
    {
      exposure: 0.35,
      contrast: -20,
      highlights: -38,
      shadows: 32,
      blacks: 28,
      tint: 6,
      saturation: -19,
    },
  ],
  [
    '森野',
    { exposure: -0.2, highlights: -24, contrast: 24, tint: -28, vibrance: 30, warmth: 3, blacks: -10 },
  ],
  ['银盐', { exposure: 0.1, contrast: 34, saturation: -100, highlights: -22, blacks: 5 }],
].map(([name, tweaks]) => ({
  name: name as string,
  settings: { ...neutral, ...(tweaks as Partial<Tone>) },
}))

export const ratios = ['原画幅', '1:1', '3:2', '4:3', '16:9', '4:5', '9:16'] as const
export type Ratio = (typeof ratios)[number]
export type Geometry = { angle: number; mirror: boolean; ratio: Ratio; x: number; y: number }
export const defaults: Geometry = { angle: 0, mirror: false, ratio: '原画幅', x: 0.5, y: 0.5 }
export type Edit = {
  tone: Tone
  geo: Geometry
  curves?: import('./curves.ts').Curves
  finish?: import('./color.ts').Finish
  texture?: import('./texture.ts').Texture
  lut?: import('./lut.ts').LutLink
}
export const empty: Edit = { tone: neutral, geo: defaults }
export const equal = (a: Edit, b: Edit) => a === b || JSON.stringify(a) === JSON.stringify(b)
export const limit = (x: number, min: number, max: number) => Math.min(max, Math.max(min, x))
export type History = { past: Edit[]; now: Edit; future: Edit[]; start?: Edit }
export type Action =
  { kind: 'set' | 'preview' | 'load'; edit: Edit } | { kind: 'undo' | 'redo' | 'commit' }
export const initial = (now: Edit): History => ({ past: [], now, future: [] })

export function transition(s: History, a: Action): History {
  const before = s.start ?? s.now
  switch (a.kind) {
    case 'load':
      return initial(a.edit)
    case 'preview':
      return { ...s, start: before, now: a.edit }
    case 'undo':
      return s.past.length
        ? { past: s.past.slice(0, -1), now: s.past.at(-1)!, future: [before, ...s.future] }
        : s
    case 'redo':
      return s.future.length
        ? { past: [...s.past, before], now: s.future[0], future: s.future.slice(1) }
        : s
    default: {
      const next = a.kind === 'set' ? a.edit : s.now
      if (equal(before, next)) return { ...s, start: undefined, now: next }
      return { past: [...s.past.slice(-59), before], now: next, future: [] }
    }
  }
}
export function cropRect(width: number, height: number, geo: Geometry) {
  const w = geo.angle % 2 ? height : width,
    h = geo.angle % 2 ? width : height
  const [a, b] = geo.ratio.split(':').map(Number)
  const ratio = geo.ratio === '原画幅' ? w / h : a / b
  const cw = Math.max(1, Math.round(Math.min(w, h * ratio)))
  const ch = Math.max(1, Math.round(Math.min(h, w / ratio)))
  return {
    left: Math.round((w - cw) * geo.x),
    top: Math.round((h - ch) * geo.y),
    width: cw,
    height: ch,
    w,
    h,
  }
}

// Local, deterministic suggestions. No remote model or credentials.
export function cue(text: string, base: Tone): Tone | null {
  const next = { ...base }
  let found = false
  const look = looks.find((l) => text.includes(l.name))
  if (look) {
    Object.assign(next, look.settings)
    found = true
  }
  if (/原图|还原|重置/.test(text)) return neutral
  for (const part of text.split(/[，。；,、\s]+/)) {
    const tune = (k: Field, d: number) => {
      if (!d) return
      const [, max, step] = fields[k]
      const n = (/一点|稍|微/.test(part) ? 0.55 : /很|明显|大幅/.test(part) ? 1.6 : 1) * d
      next[k] = Number(limit(Math.round((base[k] + n) / step) * step, -max, max).toFixed(2))
      found = true
    }
    const down = /低|小|少|减|压|暗|降|淡|弱|收/.test(part.replace('暗部', ''))
    if (/黑白|单色/.test(part)) {
      next.saturation = -100
      found = true
    }
    if (/暖|日落|黄昏/.test(part)) tune('warmth', /别|不|减少|去/.test(part) ? -24 : 24)
    if (/冷|清凉|偏蓝/.test(part)) tune('warmth', -24)
    if (/对比|反差/.test(part)) tune('contrast', down ? -20 : 20)
    if (/饱和|鲜艳|浓郁|清淡/.test(part)) tune('saturation', down ? -22 : 22)
    if (/柔和|柔光/.test(part)) {
      tune('contrast', -15)
      tune('blacks', 14)
    }
    if (/阴影|暗部/.test(part)) tune('shadows', down ? -30 : 30)
    if (/高光|亮部|云层细节/.test(part))
      tune('highlights', down || /保留|保护|找回/.test(part) ? -35 : 25)
    if (/亮|暗|曝光|提光/.test(part) && !/亮部|阴影|暗部|高光/.test(part))
      tune('exposure', down ? -0.4 : 0.4)
    if (/通透|清透/.test(part)) {
      tune('contrast', 14)
      tune('vibrance', 15)
      tune('shadows', 12)
    }
  }
  return found ? next : null
}
