import type { Finish } from './color.ts'

// Separable sliding window. Retain a single luminance plane and a row of
// column sums so clarity never needs a full-size floating point RGB copy.
function localContrast(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  radius: number,
  strength: number,
  fine: boolean,
) {
  const luma = new Uint8Array(w * h)
  const sums = new Float32Array(w)
  for (let y = 0, j = 0; y < h; y++)
    for (let x = 0; x < w; x++, j += 4) {
      const l = Math.round(0.2126 * data[j] + 0.7152 * data[j + 1] + 0.0722 * data[j + 2])
      luma[y * w + x] = l
      if (y <= radius) sums[x] += l
    }
  for (let y = 0; y < h; y++) {
    const rows = Math.min(h, y + radius + 1) - Math.max(0, y - radius)
    let total = 0
    for (let x = 0; x < Math.min(w, radius + 1); x++) total += sums[x]
    for (let x = 0; x < w; x++) {
      const pixel = y * w + x,
        i = pixel * 4
      const cols = Math.min(w, x + radius + 1) - Math.max(0, x - radius)
      const v = luma[pixel]
      const diff = v - total / (rows * cols)
      const mask = fine ? Math.min(1, Math.abs(diff) / 5) : 4 * (v / 255) * (1 - v / 255)
      const delta = (strength * mask * diff) / (1 + Math.abs(diff) / (fine ? 24 : 55))
      data[i] += delta
      data[i + 1] += delta
      data[i + 2] += delta
      if (x >= radius) total -= sums[x - radius]
      if (x + radius + 1 < w) total += sums[x + radius + 1]
    }
    if (y >= radius) for (let x = 0; x < w; x++) sums[x] -= luma[(y - radius) * w + x]
    if (y + radius + 1 < h) for (let x = 0; x < w; x++) sums[x] += luma[(y + radius + 1) * w + x]
  }
}
function clarityRadius(long: number) {
  return Math.max(1, Math.round(long / 95))
}
function sharpRadius(long: number) {
  return Math.max(1, Math.round(long / 2500))
}
// A second neighborhood operation also needs the first one's surrounding pixels.
export function padding(long: number, f?: Finish) {
  return (f?.clarity ? clarityRadius(long) : 0) + (f?.sharpness ? sharpRadius(long) : 0)
}
export function details(
  image: ImageData,
  f: Finish,
  full: { width: number; height: number } = image,
  x0 = 0,
  y0 = 0,
) {
  const { width: w, height: h, data } = image
  const long = Math.max(full.width, full.height)
  if (f.clarity) localContrast(data, w, h, clarityRadius(long), f.clarity * 0.014, false)
  if (f.sharpness) localContrast(data, w, h, sharpRadius(long), f.sharpness * 0.018, true)
  if (f.vignette) {
    const strength = f.vignette * 0.008
    for (let y = 0, i = 0; y < h; y++) {
      const dy = (y0 + y + 0.5) / full.height - 0.5
      for (let x = 0; x < w; x++, i += 4) {
        const dx = (x0 + x + 0.5) / full.width - 0.5,
          d = 2 * (dx * dx + dy * dy)
        const k = strength * d * d * (3 - 2 * d)
        for (let c = i; c < i + 3; c++) data[c] += k * (k < 0 ? data[c] : 255 - data[c])
      }
    }
  }
}

export type Warnings = { shadows: boolean; highlights: boolean }
// Preview only. Always compute the histogram before adding the overlay.
export function markClipping(image: ImageData, mode: Warnings) {
  const p = image.data
  for (let i = 0; i < p.length; i += 4) {
    if (mode.highlights && (p[i] === 255 || p[i + 1] === 255 || p[i + 2] === 255)) {
      p[i] = 255
      p[i + 1] = 35
      p[i + 2] = 55
    } else if (mode.shadows && p[i] === 0 && p[i + 1] === 0 && p[i + 2] === 0) {
      p[i] = 40
      p[i + 1] = 95
      p[i + 2] = 255
    }
  }
}
