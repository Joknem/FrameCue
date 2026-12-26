import { quickImage } from './io'
import { rawPattern, type Shot } from './library'

// A single RAW decoder for background previews avoids several simultaneous
// LibRaw heaps when HEVC thumbnails require developing the sensor image.
let tail = Promise.resolve()
function readPreview(shot: Shot, ctrl: AbortController, clients: (() => boolean)[], edge: number) {
  const read = () => {
    ctrl.signal.throwIfAborted()
    if (!clients.some((wants) => wants())) throw new DOMException('Cancelled', 'AbortError')
    return quickImage(shot, ctrl.signal, edge)
  }
  if (shot.jpeg || !rawPattern.test(shot.image.name)) return read()
  const result = tail.then(read)
  tail = result.then(
    () => {},
    () => {},
  )
  return result
}

// A bounded cache of camera previews, distinct from the editable RAW cache.
// Reuse in-flight work when moving between the grid, loupe and editor.
function pool(limit: number, edge: number, capacity: number, budget: number) {
  const cache = new Map<Shot, { url: string; bytes: number }>()
  const controllers = new Set<AbortController>()
  let bytes = 0,
    generation = 0
  function evict(first: Shot) {
    const old = cache.get(first)!
    bytes -= old.bytes
    URL.revokeObjectURL(old.url)
    cache.delete(first)
  }
  function clear() {
    generation++
    for (const c of controllers) c.abort()
    for (const s of cache.keys()) evict(s)
    jobs.clear()
  }
  const jobs = new Map<Shot, { promise: Promise<string>; clients: (() => boolean)[] }>()
  let active = 0
  const waiting: (() => void)[] = []
  async function render(shot: Shot, clients: (() => boolean)[]) {
    const version = generation,
      ctrl = new AbortController()
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve))
    else active++
    try {
      controllers.add(ctrl)
      if (generation !== version || !clients.some((wants) => wants()))
        throw new DOMException('Cancelled', 'AbortError')
      const preview = await readPreview(shot, ctrl, clients, edge)
      const canvas = document.createElement('canvas')
      if ('image' in preview) {
        canvas.width = preview.image.width
        canvas.height = preview.image.height
        canvas.getContext('2d')!.putImageData(preview.image, 0, 0)
      } else {
        const { blob, flip } = preview
        const bitmap = await createImageBitmap(blob, { resizeWidth: edge, resizeQuality: 'medium' })
        try {
          const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
          const w = Math.max(1, Math.round(bitmap.width * scale)),
            h = Math.max(1, Math.round(bitmap.height * scale))
          canvas.width = flip & 4 ? h : w
          canvas.height = flip & 4 ? w : h
          const ctx = canvas.getContext('2d')!
          ctx.translate(canvas.width / 2, canvas.height / 2)
          ctx.rotate(flip === 6 ? Math.PI / 2 : flip === 5 ? -Math.PI / 2 : flip === 3 ? Math.PI : 0)
          ctx.drawImage(bitmap, -w / 2, -h / 2, w, h)
        } finally {
          bitmap.close()
        }
      }
      const data = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(Error())), 'image/jpeg', edge > 600 ? 0.91 : 0.86),
      )
      canvas.width = 0
      ctrl.signal.throwIfAborted()
      const url = URL.createObjectURL(data)
      cache.set(shot, { url, bytes: data.size })
      bytes += data.size
      while (cache.size > capacity || (bytes > budget && cache.size > 1))
        evict(cache.keys().next().value!)
      return url
    } finally {
      controllers.delete(ctrl)
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }
  function load(shot: Shot, wants: () => boolean = () => true) {
    const cached = cache.get(shot)
    if (cached) {
      cache.delete(shot)
      cache.set(shot, cached)
      return Promise.resolve(cached.url)
    }
    let job = jobs.get(shot)
    if (!job) {
      const clients = [wants]
      job = {
        clients,
        promise: render(shot, clients).finally(() => {
          if (jobs.get(shot) === job) jobs.delete(shot)
        }),
      }
      jobs.set(shot, job)
    } else job.clients.push(wants)
    return job.promise
  }
  return { clear, load, get: (s: Shot) => cache.get(s)?.url }
}
export const thumbs = pool(3, 448, 160, 8 * 1024 * 1024)
export const large = pool(2, 1600, 5, 6 * 1024 * 1024)
export function clearPreviews() {
  large.clear()
  thumbs.clear()
}
export function preload(shots: Shot[], index: number) {
  let cancelled = false
  const timer = setTimeout(async () => {
    for (const offset of [1, -1, 2, -2]) {
      if (cancelled) return
      const shot = shots[index + offset]
      if (shot) {
        const cache = !shot.jpeg && rawPattern.test(shot.image.name) ? thumbs : large
        await cache.load(shot, () => !cancelled).catch(() => {})
      }
    }
  }, 180)
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}
