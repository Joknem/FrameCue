import { limit } from './model.ts'

// Approximate R8 SDR response for previews we cannot decode (e.g. HEIF).
// The knots are 16 display codes apart, with a final white point at 255.
const knots = [0, 12, 34, 61, 92, 126, 156, 182, 201, 215, 226, 234, 240, 245, 249, 252, 255]
export const r8Curve = Float32Array.from({ length: 256 }, (_, i) => {
  const k = Math.floor(i / 16)
  return knots[k] + ((i % 16) / (k === 15 ? 15 : 16)) * (knots[k + 1] - knots[k])
})

// Match the pooled RGB distribution, so rotation and small changes in lens
// geometry do not require pixel registration. A single curve preserves grays.
function distribution(rgba: Uint8ClampedArray, prior?: Float32Array) {
  const bins = new Float64Array(256)
  for (let i = 0; i < rgba.length; i += 4) {
    bins[rgba[i]]++
    bins[rgba[i + 1]]++
    bins[rgba[i + 2]]++
  }
  const count = (rgba.length / 4) * 3
  if (!count || Math.max(...bins) > count * 0.98) return
  // Include a small amount of the fallback response in empty tonal ranges.
  for (let i = 0; i < 256; i++) bins[prior ? Math.round(prior[i]) : i] += (0.02 * count) / 256
  let sum = 0
  return bins.map((n) => {
    sum += n
    return (sum - n / 2) / count
  })
}

export function matchCamera(raw: Uint8ClampedArray, jpeg: Uint8ClampedArray) {
  const src = distribution(raw)
  const dst = distribution(jpeg, r8Curve)
  if (!src || !dst) return
  let j = 1
  const matched = src.map((p, i) => {
    if (!i || i === 255) return i
    while (j < 255 && dst[j] < p) j++
    const value = j - 1 + limit((p - dst[j - 1]) / (dst[j] - dst[j - 1]), 0, 1)
    return limit(value, r8Curve[i] - 48, r8Curve[i] + 48)
  })
  // Smooth quantization noise and retain a small slope even in clipped regions.
  return r8Curve.map((base, i) => {
    const radius = Math.min(8, i, 255 - i)
    let total = 0
    for (let k = i - radius; k <= i + radius; k++) total += matched[k]
    return 0.05 * base + (0.95 * total) / (2 * radius + 1)
  })
}
