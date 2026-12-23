import { develop, type Frame } from './engine.ts'
import { limit, type Edit, type Tone } from './model.ts'

// Measure the unadjusted crop so a second click gives the same starting point.
export function autoTone(frame: Frame, edit: Edit): Tone {
  const data = develop(frame, {
    geo: edit.geo,
    tone: { ...edit.tone, exposure: 0, shadows: 0, highlights: 0, contrast: 0 },
  }).data
  const bins = new Uint32Array(256)
  for (let i = 0; i < data.length; i += 4)
    bins[Math.round(0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2])]++
  const percentile = (p: number) => {
    let left = (data.length / 4) * p
    for (let i = 0; i < 256; i++) if ((left -= bins[i]) <= 0) return i
    return 255
  }
  const low = percentile(0.05),
    middle = percentile(0.5),
    high = percentile(0.97)
  const exposure = Math.round(limit(Math.log2(118 / Math.max(16, middle)) * 0.72, -0.85, 1.15) * 20) / 20
  return {
    ...edit.tone,
    exposure,
    contrast: Math.round(limit((195 - (high - low)) * 0.2, -5, 20)),
    highlights: -Math.round(limit((high - 212) * 0.9 + exposure * 12, 0, 52)),
    shadows: Math.round(limit((56 - low) * 0.58 - exposure * 5, 0, 36)),
  }
}
