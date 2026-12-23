import { neutral, cue, fields, keys, limit, type Tone } from './model.ts'

export const demoTone: Tone = {
  ...neutral,
  exposure: 0.3,
  highlights: -38,
  shadows: 24,
  contrast: 8,
  blacks: -6,
  warmth: 26,
  vibrance: 20,
}
const mist = {
  ...neutral,
  exposure: 0.2,
  contrast: -8,
  shadows: 30,
  highlights: -24,
  warmth: -32,
  saturation: -9,
}
const film = {
  ...neutral,
  exposure: -0.1,
  contrast: 30,
  blacks: 17,
  warmth: 37,
  tint: 12,
  highlights: -26,
  saturation: -19,
}
export const defaultsForTray = [
  { name: '暖阳', tone: demoTone },
  { name: '清雾', tone: mist },
  { name: '胶片', tone: film },
]

// Compute all choices from the same edit so switching previews never accumulates adjustments.
export function variants(text: string, base: Tone) {
  const result = cue(text, base)
  if (!result) return null
  if (result === neutral) return [{ name: '原色', tone: neutral }]
  return [
    ['自然', 1],
    ['柔和', 0.55],
    ['浓郁', 1.55],
  ].map(([name, amount]) => {
    const tone = { ...result }
    for (const k of keys) {
      if (result[k] === base[k]) continue
      const [, max, step] = fields[k]
      const value = base[k] + (result[k] - base[k]) * Number(amount)
      tone[k] = Number(limit(Math.round(value / step) * step, -max, max).toFixed(2))
    }
    return { name: String(name), tone }
  })
}
