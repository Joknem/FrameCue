import { mapCube, tableOf, type Cube } from './lut.ts'
import { glowPadding, texturePass } from './texture.ts'
import type { Reader } from './original.ts'
import { colorTransform } from './color.ts'
import { details, padding } from './detail.ts'
import { curveTable, lookup } from './curves.ts'
import { cropRect, limit, type Edit } from './model.ts'
export interface Frame {
  width: number
  height: number
  data: Uint16Array | Uint8ClampedArray
  rendering?: { curve: Float32Array; source: 'embedded' | 'r8' }
}
export interface Photo {
  full: Omit<Frame, 'data'>
  original: (reader?: Reader) => Promise<Frame>
  cancelOriginal?: (reader?: Reader) => void
  preview: Frame
  thumb: Frame
  name: string
  type: string
  info: string[]
  id: string
}

export function resize(src: Frame, maxEdge: number): Frame {
  const { width: w, height: h, data: p } = src,
    scale = Math.min(1, maxEdge / Math.max(w, h))
  if (scale === 1) return src
  const width = Math.max(1, Math.round(w * scale)),
    height = Math.max(1, Math.round(h * scale))
  const linear = p instanceof Uint16Array,
    c = linear ? 3 : 4
  const data = linear ? new Uint16Array(width * height * 3) : new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    const y1 = Math.floor((y * h) / height),
      y2 = Math.floor(((y + 1) * h) / height)
    for (let x = 0; x < width; x++) {
      const x1 = Math.floor((x * w) / width),
        x2 = Math.floor(((x + 1) * w) / width)
      let r = 0,
        g = 0,
        b = 0
      for (let j = y1; j < y2; j++) {
        for (let k = (j * w + x1) * c; k < (j * w + x2) * c; k += c) {
          r += p[k]
          g += p[k + 1]
          b += p[k + 2]
        }
      }
      const n = (x2 - x1) * (y2 - y1),
        i = (y * width + x) * c
      data[i] = r / n
      data[i + 1] = g / n
      data[i + 2] = b / n
      if (!linear) data[i + 3] = 255
    }
  }
  return { width, height, data, rendering: src.rendering }
}

const toSrgb = Float32Array.from({ length: 65536 }, (_, i) => {
  const v = i / 65535
  return 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055)
})
const fromSrgb = Float64Array.from({ length: 256 }, (_, i) => {
  const v = i / 255
  return 65535 * (v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))
})

export type Region = { x: number; y: number; width: number; height: number }
// Regions are expressed in final cropped pixels, including rotation and mirror.
// Extend the edges for clarity/sharpening, then drop the extra pixels before painting.
export function develop(
  src: Frame,
  { tone: t, geo, curves, finish, texture, lut }: Edit,
  region?: Region,
  cube: Cube | undefined = tableOf(lut),
) {
  const full = cropRect(src.width, src.height, geo)
  const long = Math.max(full.width, full.height)
  const border = region ? padding(long, finish) + glowPadding(long, texture) : 0
  const x0 = region ? Math.max(0, region.x - border) : 0,
    y0 = region ? Math.max(0, region.y - border) : 0
  const left = full.left + x0,
    top = full.top + y0
  const width = region ? Math.min(full.width, region.x + region.width + border) - x0 : full.width
  const height = region ? Math.min(full.height, region.y + region.height + border) - y0 : full.height
  const pixels = src.data,
    linear = pixels instanceof Uint16Array,
    c = linear ? 3 : 4
  const image = new ImageData(width, height)
  const dest = image.data
  const transform = finish && colorTransform(finish)
  const gain = 2 ** t.exposure,
    temperature = t.warmth * 0.0027,
    magenta = t.tint * 0.0018
  const gainR = gain * (1 + temperature + magenta),
    gainG = gain * (1 - magenta),
    gainB = gain * (1 - temperature + magenta)
  const contrast = 1 + t.contrast * 0.006,
    baseSat = 1 + t.saturation / 100,
    boost = t.vibrance * 0.008
  const lutR = new Float32Array(linear ? 65536 : 256),
    lutG = new Float32Array(lutR.length),
    lutB = new Float32Array(lutR.length)
  // Apply a shared camera tone curve after linear exposure/WB, before user adjustments.
  const camera = linear && src.rendering?.curve
  function encode(value: number) {
    const s = toSrgb[Math.min(65535, Math.round(value))]
    if (!camera || s === 255) return s
    const i = Math.floor(s)
    return camera[i] + (s - i) * (camera[i + 1] - camera[i])
  }
  // Fold channel curves into the per-channel LUTs. A neutral edit uses
  // exactly the v0.2 path, with no additional per-pixel operations.
  const master = curves?.rgb && curveTable(curves.rgb)
  const red = curves?.red && curveTable(curves.red)
  const green = curves?.green && curveTable(curves.green)
  const blue = curves?.blue && curveTable(curves.blue)
  const curve = new Float32Array(256)
  for (let i = 0; i < lutR.length; i++) {
    const raw = linear ? i : fromSrgb[i]
    lutR[i] = lookup(red, lookup(master, encode(raw * gainR)))
    lutG[i] = lookup(green, lookup(master, encode(raw * gainG)))
    lutB[i] = lookup(blue, lookup(master, encode(raw * gainB)))
  }
  for (let n = 0; n < 256; n++) {
    const i = n / 255,
      j = 1 - i
    curve[n] =
      (n - 118) * (contrast - 1) +
      t.shadows * 4 * i * j * j * j +
      t.highlights * 4 * i * i * i * j +
      t.whites * 0.62 * i ** 4 +
      t.blacks * 0.6 * j ** 4
  }
  const { angle, mirror } = geo,
    dx = [1, -src.width, -1, src.width][angle] * (mirror ? -1 : 1) * c
  const dy = [src.width, 1, -src.width, -1][angle] * c
  const origin = [0, (src.height - 1) * src.width, src.height * src.width - 1, src.width - 1][angle] * c
  const first =
    origin + dy * top + dx * (mirror ? -(angle % 2 ? src.height : src.width) + 1 + left : left)
  let out = 0
  for (let y = 0; y < height; y++) {
    let j = first + y * dy
    for (let x = 0; x < width; x++, j += dx) {
      const r = lutR[pixels[j]],
        g = lutG[pixels[j + 1]],
        b = lutB[pixels[j + 2]]
      const l = r * 0.2126 + g * 0.7152 + b * 0.0722,
        adj = l + curve[Math.round(l)]
      const sat = baseSat * (1 + boost * (1 - (Math.max(r, g, b) - Math.min(r, g, b)) / 255))
      const rr = adj + (r - l) * sat,
        gg = adj + (g - l) * sat,
        bb = adj + (b - l) * sat
      if (transform) transform(dest, out, rr, gg, bb)
      else {
        dest[out] = rr
        dest[out + 1] = gg
        dest[out + 2] = bb
      }
      out += 3
      dest[out++] = 255
    }
  }
  if (lut && cube) mapCube(dest, cube, lut.amount)
  if (finish) details(image, finish, full, x0, y0)
  if (texture) texturePass(image, texture, long, x0, y0)
  if (region && border) {
    const out = new ImageData(region.width, region.height)
    const stride = region.width * 4
    for (let row = 0; row < region.height; row++) {
      const start = ((row + region.y - y0) * width + region.x - x0) * 4
      out.data.set(dest.subarray(start, start + stride), row * stride)
    }
    return out
  }
  return image
}

export function paint(canvas: HTMLCanvasElement, image: ImageData) {
  if (canvas.width !== image.width) canvas.width = image.width
  if (canvas.height !== image.height) canvas.height = image.height
  canvas.getContext('2d')!.putImageData(image, 0, 0)
}

export function histogram(
  canvas: HTMLCanvasElement,
  pixels: Uint8ClampedArray,
  light: boolean,
  rgb = true,
) {
  const ctx = canvas.getContext('2d')!,
    w = canvas.width,
    h = canvas.height
  const bins = Array.from({ length: rgb ? 3 : 1 }, () => new Float32Array(256))
  for (let i = 0; i < pixels.length; i += 28) {
    if (rgb) {
      bins[0][pixels[i]]++
      bins[1][pixels[i + 1]]++
      bins[2][pixels[i + 2]]++
    } else bins[0][Math.round(0.2126 * pixels[i] + 0.7152 * pixels[i + 1] + 0.0722 * pixels[i + 2])]++
  }
  // Smooth only the display. Clipping warnings still inspect every rendered pixel.
  if (!rgb) {
    const raw = bins[0].slice()
    for (let i = 1; i < 255; i++) bins[0][i] = (raw[i - 1] + raw[i] * 2 + raw[i + 1]) / 4
  }
  const max = Math.max(1, ...bins.map((b) => Math.max(...b.slice(3, 253))))
  ctx.clearRect(0, 0, w, h)
  ctx.globalCompositeOperation = light ? 'multiply' : 'screen'
  bins.forEach((b, idx) => {
    const gradient = ctx.createLinearGradient(0, 0, w, 0)
    gradient.addColorStop(0, light ? '#51595c' : '#dcdbda')
    gradient.addColorStop(0.65, light ? '#323e42' : '#f0eeed')
    gradient.addColorStop(1, light ? '#157257' : '#b3f1d4')
    const color = !rgb
      ? gradient
      : (light ? ['#e67862', '#52ad82', '#698cce'] : ['#fd705f', '#65d89c', '#6b90ff'])[idx]
    ctx.beginPath()
    ctx.moveTo(0, h)
    b.forEach((n, i) => ctx.lineTo((w * i) / 255, h - 1 - (h - 4) * limit((n / max) ** 0.65, 0, 1)))
    ctx.lineTo(w, h)
    ctx.closePath()
    ctx.globalAlpha = 0.63
    ctx.fillStyle = color
    ctx.fill()
    ctx.lineWidth = 1.4
    ctx.strokeStyle = color
    ctx.globalAlpha = 0.84
    ctx.stroke()
  })
}
