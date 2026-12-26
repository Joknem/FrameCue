import type { Frame } from './engine.ts'

export type Reader = 'zoom' | 'export'

// This buffer belongs exclusively to a full-resolution decode. Small images
// that double as a working preview must never enter this pool.
function releasePixels(frame: Frame) {
  const buffer = frame.data.buffer
  if (buffer instanceof ArrayBuffer && buffer.byteLength) {
    // Older WebViews fall back to normal collection.
    const owned = buffer as ArrayBuffer & { transfer?: (bytes: number) => ArrayBuffer }
    owned.transfer?.(0)
  }
}

export function sharedOriginal(decode: (signal: AbortSignal) => Promise<Frame>) {
  let pending: Promise<Frame> | undefined
  let pixels: Frame | undefined
  let controller: AbortController | undefined
  // There is one zoom view (possibly redrawn many times) and one modal exporter.
  const readers = new Set<Reader>()
  return {
    original(reader: Reader = 'zoom') {
      readers.add(reader)
      if (!pending) {
        const owner = (controller = new AbortController())
        pending = decode(owner.signal)
          .then((frame) => {
            if (owner.signal.aborted) {
              releasePixels(frame)
              throw owner.signal.reason
            }
            pixels = frame
            return frame
          })
          .catch((error) => {
            if (controller === owner) {
              pending = undefined
              readers.clear()
            }
            throw error
          })
      }
      return pending
    },
    cancelOriginal(reader: Reader = 'zoom') {
      readers.delete(reader)
      if (readers.size) return
      controller?.abort()
      controller = undefined
      pending = undefined
      if (pixels) releasePixels(pixels)
      pixels = undefined
    },
  }
}
