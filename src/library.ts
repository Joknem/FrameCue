export const rawPattern = /\.(?:cr[23]|dng|arw|nef|raf|orf|rw2)$/i
export const jpegPattern = /\.jpe?g$/i
export const photoPattern = /\.(?:cr[23]|dng|arw|nef|raf|orf|rw2|jpe?g|png|webp)$/i
export const recordPattern = /\.framecue\.json$/i
export const maxFile = 200 * 1024 * 1024

export interface Asset {
  name: string
  relative: string
  path?: string
  size: number
  modified: number
  file: (limit?: number) => Promise<File>
}
export type Shot = {
  key: string
  image: Asset
  jpeg?: Asset
  companion?: Asset
  captured?: string
  datePending?: boolean
}
export type Pick = { stars: number; flag: 'yes' | 'no' | '' }
export const noPick: Pick = { stars: 0, flag: '' }

export function webAsset(file: File): Asset {
  return {
    name: file.name,
    relative: file.webkitRelativePath || file.name,
    size: file.size,
    modified: file.lastModified,
    file: async (limit) =>
      limit && file.size > limit
        ? new File([file.slice(0, limit)], file.name, {
            type: file.type,
            lastModified: file.lastModified,
          })
        : file,
  }
}

// DateTimeOriginal follows DateTime in the Canon R8 EXIF blocks. Only read
// the header. Missing or ambiguous metadata leaves both files accessible.
async function capture(asset: Asset) {
  try {
    const header = await asset.file(65536)
    const text = new TextDecoder('latin1').decode(await header.arrayBuffer())
    const dates = text.match(/(?:19|20)\d{2}:\d{2}:\d{2} \d{2}:\d{2}:\d{2}/g)
    return dates?.[1] ?? dates?.[0]
  } catch {
    return undefined
  }
}
export async function pooled<T, R>(list: T[], task: (v: T) => Promise<R>, parallel = 6) {
  const out: R[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(parallel, list.length) }, async () => {
      while (next < list.length) {
        const index = next++
        out[index] = await task(list[index])
      }
    }),
  )
  return out
}

export async function readCaptureDates(shots: Shot[], signal: AbortSignal) {
  await pooled(
    shots.filter((s) => s.datePending),
    async (s) => {
      signal.throwIfAborted()
      s.captured = await capture(s.image)
      s.datePending = false
    },
  )
}
export async function organize(assets: Asset[], signal?: AbortSignal, deferDates = false) {
  const pending = new Set<Asset>()
  const items = assets.filter((a) => photoPattern.test(a.name))
  const groups = new Map<string, Asset[]>()
  const companions = new Map(
    assets.filter((a) => recordPattern.test(a.name)).map((a) => [a.relative, a]),
  )
  for (const item of items) {
    const dir = item.relative.slice(0, -item.name.length)
    const stem = dir + item.name.replace(/\.[^.]+$/, '').toLowerCase()
    if (!groups.has(stem)) groups.set(stem, [])
    groups.get(stem)!.push(item)
  }
  const dates = new Map<Asset, string>()
  const paired = new Map<Asset, Asset>()
  const hidden = new Set<Asset>()
  await pooled([...groups.values()], async (group) => {
    signal?.throwIfAborted()
    const raws = group.filter((a) => rawPattern.test(a.name))
    const jpgs = group.filter((a) => jpegPattern.test(a.name))
    if (deferDates && (raws.length !== 1 || jpgs.length !== 1)) {
      for (const a of group) pending.add(a)
      return
    }
    await Promise.all(
      group.map(async (file) => {
        const date = await capture(file)
        if (date) dates.set(file, date)
      }),
    )
    if (raws.length !== 1 || jpgs.length !== 1) return
    const [raw, jpg] = [raws[0], jpgs[0]]
    const [a, b] = [dates.get(raw), dates.get(jpg)]
    if (a && a === b) {
      paired.set(raw, jpg)
      hidden.add(jpg)
    }
  })
  const sort = new Intl.Collator(undefined, { numeric: true })
  const keys = new Map<string, number>()
  return items
    .filter((a) => !hidden.has(a))
    .sort((a, b) => sort.compare(a.relative, b.relative))
    .map((image) => {
      const key = JSON.stringify([image.relative, image.size, image.modified])
      const duplicate = keys.get(key) ?? 0
      keys.set(key, duplicate + 1)
      return {
        image,
        key: key + '#' + duplicate,
        jpeg: paired.get(image),
        captured: dates.get(image),
        datePending: pending.has(image),
        companion: companions.get(image.relative + '.framecue.json'),
      } satisfies Shot
    })
}
