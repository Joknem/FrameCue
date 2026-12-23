import init from 'libraw-wasm-nothread/dist/libraw.js'
import type { ThumbnailImageData } from 'libraw-wasm-nothread'
import { rawSettings, sensorCrop, halfCrop, previewJpeg } from './sensor'
import { matchCamera, r8Curve } from './camera'
import { develop, resize, type Frame } from './engine'
import { empty } from './model'

async function cameraCurve(frame: Frame, thumb?: ThumbnailImageData) {
  if (thumb?.format !== 'jpeg' || !thumb.width || !thumb.height) return
  const scale = Math.min(1, 640 / Math.max(thumb.width, thumb.height))
  const width = Math.round(thumb.width * scale)
  const height = Math.round(thumb.height * scale)
  const canvas = new OffscreenCanvas(width, height)
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const blob = new Blob([new Uint8Array(thumb.data)], { type: 'image/jpeg' })
  const bitmap = await createImageBitmap(blob, { resizeWidth: width, resizeHeight: height })
  try {
    ctx.drawImage(bitmap, 0, 0, width, height)
  } finally {
    bitmap.close()
  }
  const raw = develop(resize(frame, 640), empty)
  return matchCamera(raw.data, ctx.getImageData(0, 0, width, height).data)
}

self.onmessage = async ({
  data,
}: {
  data: {
    buffer: ArrayBuffer
    dimensions?: boolean
    thumbnail?: boolean
    fast?: boolean
    poster?: boolean
    rendering?: Frame['rendering']
  }
}) => {
  try {
    const module = await init()
    const raw = new module.LibRaw()
    try {
      raw.open(new Uint8Array(data.buffer), data.fast ? { ...rawSettings, halfSize: true } : rawSettings)
      const m = raw.metadata(true)
      if (!m?.width || !m.height || m.width * m.height > 50_000_000)
        throw Error('不支持此 RAW 文件的尺寸')
      if (data.dimensions) {
        const c = m.raw_inset_crops?.[0],
          swap = !!(m.flip & 4)
        const width = swap ? m.height : m.width,
          height = swap ? m.width : m.height
        const valid =
          c?.cwidth &&
          c.cheight &&
          c.cleft >= m.left_margin &&
          c.ctop >= m.top_margin &&
          c.cleft - m.left_margin + c.cwidth <= width &&
          c.ctop - m.top_margin + c.cheight <= height
        self.postMessage(
          valid
            ? { width: swap ? c.cheight : c.cwidth, height: swap ? c.cwidth : c.cheight }
            : { width: m.width, height: m.height },
        )
        return
      }
      const r8 = /^(Canon )?EOS R8$/i.test(m.camera_model?.trim() ?? '')
      const crop = data.fast && r8 ? halfCrop(m) : undefined
      if (data.fast && !crop) {
        self.postMessage({ retry: true })
        return
      }
      if (data.thumbnail) {
        const thumb = raw.thumbnailData()
        if (thumb?.format !== 'jpeg') throw Error('缺少 JPEG 预览')
        const bytes = previewJpeg(new Uint8Array(thumb.data))
        self.postMessage({ bytes, flip: m.flip }, { transfer: [bytes.buffer] })
        return
      }
      let thumb: ThumbnailImageData | undefined
      if (data.poster || (r8 && !data.rendering)) {
        try {
          thumb = raw.thumbnailData()
          if (data.poster && thumb?.format === 'jpeg') {
            const bytes = previewJpeg(new Uint8Array(thumb.data))
            self.postMessage({ poster: bytes, flip: m.flip }, { transfer: [bytes.buffer] })
          }
        } catch {
          /* A preview is optional. */
        }
      }
      const rgb = raw.imageData()
      if (!rgb || rgb.colors !== 3 || !(rgb.data instanceof Uint16Array))
        throw Error('未能解码这张 RAW 照片')
      if (
        data.fast &&
        (rgb.width * 2 !== (m.flip & 4 ? m.height : m.width) ||
          rgb.height * 2 !== (m.flip & 4 ? m.width : m.height))
      ) {
        self.postMessage({ retry: true })
        return
      }
      const frame = sensorCrop(rgb, crop ?? m)
      let rendering: Frame['rendering'] = data.rendering
      if (r8 && !rendering) {
        let curve: Float32Array | undefined
        try {
          curve = await cameraCurve(frame, thumb)
        } catch {
          // Unsupported or damaged embedded previews must never block RAW editing.
        }
        rendering = curve ? { source: 'embedded', curve } : { source: 'r8', curve: r8Curve }
      }
      const info = [
        m.camera_model,
        m.focal_len && Math.round(m.focal_len) + ' mm',
        m.aperture && 'ƒ/' + Number(m.aperture.toFixed(1)),
        m.shutter > 0 &&
          (m.shutter >= 1 ? m.shutter.toFixed(1) + ' s' : '1/' + Math.round(1 / m.shutter) + ' s'),
        m.iso_speed && 'ISO ' + m.iso_speed,
      ].filter(Boolean)
      if (crop) {
        const preview = resize({ ...frame, rendering }, 1680)
        const full = { width: frame.width * 2, height: frame.height * 2, rendering }
        self.postMessage({ frame: preview, full, info }, { transfer: [preview.data.buffer] })
      } else
        self.postMessage({ frame: { ...frame, rendering }, info }, { transfer: [frame.data.buffer] })
    } finally {
      raw.delete()
    }
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : 'RAW 文件解码失败' })
  }
}
