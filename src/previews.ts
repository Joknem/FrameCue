import { quickImage } from './io'
import type { Shot } from './library'

// A bounded cache of camera previews, distinct from the editable RAW cache.
// Reuse in-flight work when moving between the grid, loupe and editor.
function pool(limit: number, edge: number, capacity: number) {
  const cache = new Map<Shot, string>()
  const jobs = new Map<Shot, { promise: Promise<string>; clients: (() => boolean)[] }>()
  let active = 0
  const waiting: (() => void)[] = []
  async function render(shot: Shot, clients: (() => boolean)[]) {
    if (active >= limit) await new Promise<void>((resolve) => waiting.push(resolve))
    else active++
    try {
      if (!clients.some((wants) => wants())) throw new DOMException('Cancelled', 'AbortError')
      const { blob, flip } = await quickImage(shot, new AbortController().signal)
      const bitmap = await createImageBitmap(blob, { resizeWidth: edge, resizeQuality: 'medium' })
      try {
        const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height))
        const w = Math.max(1, Math.round(bitmap.width * scale)),
          h = Math.max(1, Math.round(bitmap.height * scale))
        const canvas = document.createElement('canvas')
        canvas.width = flip & 4 ? h : w
        canvas.height = flip & 4 ? w : h
        const ctx = canvas.getContext('2d')!
        ctx.translate(canvas.width / 2, canvas.height / 2)
        ctx.rotate(flip === 6 ? Math.PI / 2 : flip === 5 ? -Math.PI / 2 : flip === 3 ? Math.PI : 0)
        ctx.drawImage(bitmap, -w / 2, -h / 2, w, h)
        const data = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(Error())),
            'image/jpeg',
            edge > 600 ? 0.91 : 0.86,
          ),
        )
        canvas.width = 0
        const url = URL.createObjectURL(data)
        cache.set(shot, url)
        if (cache.size > capacity) {
          const first = cache.keys().next().value!
          URL.revokeObjectURL(cache.get(first)!)
          cache.delete(first)
        }
        return url
      } finally {
        bitmap.close()
      }
    } finally {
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
      return Promise.resolve(cached)
    }
    let job = jobs.get(shot)
    if (!job) {
      const clients = [wants]
      job = { clients, promise: render(shot, clients).finally(() => jobs.delete(shot)) }
      jobs.set(shot, job)
    } else job.clients.push(wants)
    return job.promise
  }
  return { load, get: (s: Shot) => cache.get(s) }
}
export const thumbs = pool(3, 480, 360)
export const large = pool(2, 1600, 8)
export function preload(shots: Shot[], index: number) {
  let cancelled = false
  const timer = setTimeout(async () => {
    for (const offset of [1, -1, 2, -2]) {
      if (cancelled) return
      const shot = shots[index + offset]
      if (shot) await large.load(shot, () => !cancelled).catch(() => {})
    }
  }, 180)
  return () => {
    cancelled = true
    clearTimeout(timer)
  }
}
