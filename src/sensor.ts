import type { RawImageData, Metadata, LibRawSettings } from 'libraw-wasm-nothread'

// libraw_wrapper.cpp only copies gamm when its length is exactly six, even
// though the package's public .d.ts describes just the first two entries.
export type RawSettings = Omit<LibRawSettings, 'gamm'> & {
  gamm: [number, number, number, number, number, number]
}
export const rawSettings: RawSettings = {
  useCameraWb: true,
  userFlip: 0,
  outputColor: 1,
  outputBps: 16,
  userQual: 3,
  noAutoBright: true,
  gamm: [1, 1, 0, 0, 0, 0],
}

// Half-resolution decoding uses the same physical crop as full resolution.
export function halfCrop(m: Metadata) {
  const c = m.raw_inset_crops?.[0]
  if (!c?.cwidth || !c.cheight) return
  const left = c.cleft - m.left_margin,
    top = c.ctop - m.top_margin
  const [w, h] = m.flip & 4 ? [m.height, m.width] : [m.width, m.height]
  if (
    left < 0 ||
    top < 0 ||
    [left, top, c.cwidth, c.cheight, w, h].some((v) => v % 2 !== 0) ||
    left + c.cwidth > w ||
    top + c.cheight > h
  )
    return
  return {
    ...m,
    left_margin: 0,
    top_margin: 0,
    raw_inset_crops: [
      { ...c, cleft: left / 2, ctop: top / 2, cwidth: c.cwidth / 2, cheight: c.cheight / 2 },
    ],
  } as Metadata
}

// Inset offsets are absolute sensor coordinates. LibRaw already removes the optical margins.
export function sensorCrop(rgb: RawImageData, m: Metadata) {
  const c = m.raw_inset_crops?.[0]
  let left = 0,
    top = 0,
    w = rgb.width,
    h = rgb.height
  if (
    c?.cwidth &&
    c.cheight &&
    c.cleft >= m.left_margin &&
    c.ctop >= m.top_margin &&
    c.cleft - m.left_margin + c.cwidth <= w &&
    c.ctop - m.top_margin + c.cheight <= h
  ) {
    left = c.cleft - m.left_margin
    top = c.ctop - m.top_margin
    w = c.cwidth
    h = c.cheight
  }
  const flip = m.flip & 7,
    width = flip & 4 ? h : w,
    height = flip & 4 ? w : h
  const data = new Uint16Array(width * height * 3)
  for (let y = 0; y < h; y++) {
    const offset = ((top + y) * rgb.width + left) * 3
    if (!flip) {
      data.set(rgb.data.subarray(offset, offset + w * 3), y * w * 3)
      continue
    }
    for (let x = 0; x < w; x++) {
      const u = flip & 1 ? w - 1 - x : x,
        v = flip & 2 ? h - 1 - y : y
      const dst = (flip & 4 ? u * width + v : v * width + u) * 3,
        src = offset + x * 3
      data[dst] = rgb.data[src]
      data[dst + 1] = rgb.data[src + 1]
      data[dst + 2] = rgb.data[src + 2]
    }
  }
  return { width, height, data }
}

// Browsers automatically rotate a JPEG with EXIF. LibRaw also supplies the
// camera orientation, so omit the embedded EXIF segment on preview copies only.
export function previewJpeg(bytes: Uint8Array<ArrayBuffer>) {
  if (bytes[0] !== 255 || bytes[1] !== 216) return bytes
  for (let i = 2; i + 4 <= bytes.length && bytes[i] === 255;) {
    const marker = bytes[i + 1]
    if (marker === 0xda || marker === 0xd9) break
    const length = bytes[i + 2] * 256 + bytes[i + 3]
    const end = i + length + 2
    if (length < 2 || end > bytes.length) break
    if (
      marker === 0xe1 &&
      length >= 8 &&
      bytes[i + 4] === 69 &&
      bytes[i + 5] === 120 &&
      bytes[i + 6] === 105 &&
      bytes[i + 7] === 102
    ) {
      const out = new Uint8Array(bytes.length - length - 2)
      out.set(bytes.subarray(0, i))
      out.set(bytes.subarray(end), i)
      return out
    }
    i = end
  }
  return bytes
}
