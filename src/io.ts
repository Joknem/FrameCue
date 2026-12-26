import { isTauri } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { writeFile } from '@tauri-apps/plugin-fs'
import RawWorker from './raw.worker?worker&inline'
import example from './assets/lago-di-braies.jpg'
import { type Photo, type Frame, resize, develop } from './engine'
import { cropRect, type Edit } from './model'
import { serialize } from './recipe'
import { rawPattern, type Shot } from './library'

type Result = { frame: Frame; info: string[]; full?: Photo['full'] }
export type Poster = { blob: Blob; flip: number }
type RawOptions = {
  dimensions?: boolean
  thumbnail?: number
  fast?: boolean
  previewOnly?: boolean
  rendering?: Frame['rendering']
  poster?: (image: Poster) => void
}
export const accepted = '.cr3,.cr2,.dng,.arw,.nef,.raf,.orf,.rw2,.jpg,.jpeg,.png,.webp'
export const supported = (f: File) => accepted.split(',').some((s) => f.name.toLowerCase().endsWith(s))
export const sampleName = 'Lago di Braies.jpg'

async function runRaw<T>(file: File, signal: AbortSignal, options: RawOptions = {}) {
  const buffer = await file.arrayBuffer()
  signal.throwIfAborted()
  const worker = new RawWorker()
  let timer: number | undefined
  try {
    return await new Promise<T>((resolve, reject) => {
      timer = window.setTimeout(() => reject(Error('解码超时，请检查文件后重试')), 90000)
      signal.onabort = () => reject(signal.reason)
      worker.onmessage = ({ data }) => {
        if (data.poster) {
          if (!signal.aborted)
            options.poster?.({ blob: new Blob([data.poster], { type: 'image/jpeg' }), flip: data.flip })
          return
        }
        data.error ? reject(Error('无法显影，请确认文件完整且机型受支持')) : resolve(data)
      }
      worker.onerror = () => reject(Error('无法启动 RAW 解码器，请在新版浏览器中重试'))
      worker.postMessage({ ...options, buffer, poster: !!options.poster }, [buffer])
    })
  } finally {
    clearTimeout(timer)
    signal.onabort = null
    worker.terminate()
  }
}

async function decodeStandard(file: File | null, preview = false): Promise<Result> {
  const image = new Image()
  image.src = file ? URL.createObjectURL(file) : example
  try {
    await image.decode()
    const width = image.naturalWidth,
      height = image.naturalHeight
    if (width * height > 50_000_000) throw Error('图片超过 5000 万像素')
    const full = { width, height }
    const ratio = preview ? Math.min(1, 1680 / Math.max(width, height)) : 1
    const canvas = document.createElement('canvas')
    const w = (canvas.width = Math.max(1, Math.round(width * ratio)))
    const h = (canvas.height = Math.max(1, Math.round(height * ratio)))
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, w, h)
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h).data
    canvas.width = 0
    return {
      full: ratio < 1 ? full : undefined,
      frame: { width: w, height: h, data },
      info: file ? [] : ['Luca Bravo', 'Lago di Braies'],
    }
  } finally {
    if (file) URL.revokeObjectURL(image.src)
  }
}

// The cache contains only display-sized working frames, never full sensor buffers.
// Entries are scoped to one folder selection so edited files are not reused after reopening.
const previews = new Map<Shot, Result>()
export const clearWorkingFrames = () => previews.clear()
function remember(shot: Shot, result: Result) {
  previews.delete(shot)
  previews.set(shot, result)
  let bytes = 0
  for (const item of previews.values()) bytes += item.frame.data.byteLength
  while (previews.size > 5 || bytes > 32 * 1024 * 1024) {
    const first = previews.keys().next().value!
    bytes -= previews.get(first)!.frame.data.byteLength
    previews.delete(first)
  }
}

function photoFrom(
  result: Result,
  name: string,
  id: string,
  getFile: () => Promise<File | null>,
): Photo {
  const preview = result.full ? result.frame : resize(result.frame, 1680)
  let task: Promise<Frame> | undefined
  let ctrl: AbortController | undefined
  const full = result.full ?? result.frame
  async function decodeFull(signal: AbortSignal) {
    const file = await getFile()
    signal.throwIfAborted()
    const { frame } =
      file && rawPattern.test(name)
        ? await runRaw<Result>(file, signal, { rendering: full.rendering })
        : await decodeStandard(file)
    if (frame.width !== full.width || frame.height !== full.height)
      throw Error('原片尺寸已改变，请重新打开照片')
    return frame
  }
  return {
    name,
    id,
    full,
    preview,
    type: name.split('.').at(-1)!.toUpperCase().replace(/^JPG$/, 'JPEG'),
    info: result.info,
    thumb: resize(preview, 224),
    original() {
      if (!result.full) return Promise.resolve(result.frame)
      if (!task) {
        const request = (ctrl = new AbortController())
        task = decodeFull(request.signal).catch((err) => {
          if (ctrl === request) task = undefined
          throw err
        })
      }
      return task
    },
    cancelOriginal: result.full
      ? () => {
          ctrl?.abort()
          ctrl = undefined
          task = undefined
        }
      : undefined,
  }
}

export async function loadShot(shot: Shot, signal: AbortSignal, poster: (image: Poster) => void) {
  const cached = previews.get(shot)
  if (cached) {
    remember(shot, cached)
    return photoFrom(cached, shot.image.name, shot.key, shot.image.file)
  }
  const file = await shot.image.file()
  signal.throwIfAborted()
  if (file.size > 200 * 1024 * 1024) throw Error('单个文件请控制在 200 MB 内')
  if (rawPattern.test(file.name)) {
    const sendPoster = shot.jpeg ? undefined : poster
    if (/\.cr3$/i.test(file.name)) {
      try {
        const quick = await runRaw<Result & { retry?: boolean }>(file, signal, {
          fast: true,
          poster: sendPoster,
        })
        signal.throwIfAborted()
        if (!quick.retry && quick.full) {
          remember(shot, quick)
          return photoFrom(quick, file.name, shot.key, shot.image.file)
        }
      } catch {
        signal.throwIfAborted()
      } // Unsupported half-size files still have the full path.
    }
    const result = await runRaw<Result>(file, signal, { poster: sendPoster, previewOnly: true })
    signal.throwIfAborted()
    remember(shot, result)
    return photoFrom(result, file.name, shot.key, shot.image.file)
  }
  const result = await decodeStandard(file, true)
  signal.throwIfAborted()
  remember(shot, result)
  return photoFrom(result, file.name, shot.key, shot.image.file)
}

export async function load(file: File | null, signal: AbortSignal): Promise<Photo> {
  if (file && !supported(file)) throw Error('请选择受支持的图片')
  if (file && file.size > 200 * 1024 * 1024) throw Error('单个文件请控制在 200 MB 内')
  const result = await decodeStandard(file, true)
  signal.throwIfAborted()
  return photoFrom(
    result,
    file?.name ?? sampleName,
    file ? [file.name, file.size, file.lastModified].join(':') : 'sample',
    async () => file,
  )
}

export type ExportOptions = { format: 'jpg' | 'png'; quality: number; size: number }

export async function exportPhoto(
  photo: Photo,
  edit: Edit,
  options: ExportOptions,
  progress: (value: string) => void,
) {
  const { size, quality, format } = options
  const name = photo.name.replace(/\.[^.]*$/, '') + '-FrameCue.' + format
  let path: string | null = null
  if (isTauri()) {
    path = await save({
      defaultPath: name,
      filters: [{ name: format.toUpperCase(), extensions: [format] }],
    })
    if (!path) return false
    if (!path.toLowerCase().endsWith('.' + format)) throw Error('请使用正确的导出扩展名')
  }
  const canvas = document.createElement('canvas')
  progress('读取原片')
  const original = await photo.original()
  // The export owns its frame. Avoid pinning another full-size reference afterwards.
  photo.cancelOriginal?.()
  const { width, height } = cropRect(original.width, original.height, edit.geo)
  canvas.width = width
  canvas.height = height
  const output = canvas.getContext('2d')
  if (!output) throw Error('无法创建画布，请检查可用内存')
  const rows = Math.max(1, Math.floor(1500000 / width))
  for (let y = 0; y < height; y += rows) {
    progress('显影 ' + Math.floor((y / height) * 100) + '%')
    // Yield to input and progress updates, even when the window is not foregrounded.
    await new Promise((resolve) => setTimeout(resolve, 0))
    const strip = develop(original, edit, { x: 0, y, width, height: Math.min(rows, height - y) })
    output.putImageData(strip, 0, y)
  }
  progress('正在编码')
  let final = canvas
  if (size > 0 && Math.max(canvas.width, canvas.height) > size) {
    const factor = size / Math.max(canvas.width, canvas.height)
    final = document.createElement('canvas')
    final.width = Math.max(1, Math.round(canvas.width * factor))
    final.height = Math.max(1, Math.round(canvas.height * factor))
    const ctx = final.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(canvas, 0, 0, final.width, final.height)
    canvas.width = 0
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    final.toBlob(resolve, format === 'jpg' ? 'image/jpeg' : 'image/png', quality / 100),
  )
  final.width = 0
  if (!blob) throw Error('编码失败，请尝试更小的尺寸')
  return saveBlob(blob, name, path)
}

export async function exportRecipe(photo: Photo, edit: Edit, text?: string) {
  const name = photo.name + '.framecue.json'
  let path: string | null = null
  if (isTauri()) {
    path = await save({ defaultPath: name, filters: [{ name: 'FrameCue', extensions: ['json'] }] })
    if (!path) return false
    if (!path.endsWith('.framecue.json')) throw Error('编辑记录文件名应以 .framecue.json 结尾')
  }
  const blob = new Blob([text ?? serialize(photo, edit)], { type: 'application/json' })
  return saveBlob(blob, name, path)
}

async function saveBlob(blob: Blob, name: string, path: string | null) {
  if (path) {
    await writeFile(path, new Uint8Array(await blob.arrayBuffer()))
  } else {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(blob)
    link.download = name
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  return true
}

export async function quickImage(
  shot: Shot,
  signal: AbortSignal,
  edge: number,
): Promise<Poster | { image: ImageData }> {
  const source = shot.jpeg ?? shot.image
  if (source.size > 200 * 1024 * 1024) throw Error('文件过大')
  const file = await source.file()
  signal.throwIfAborted()
  if (!rawPattern.test(source.name)) return { blob: file as Blob, flip: 0 }
  const result = await runRaw<
    { bytes: Uint8Array<ArrayBuffer>; flip: number } | { image: ImageData; working: Result }
  >(file, signal, {
    thumbnail: edge,
    fast: /\.cr3$/i.test(source.name),
  })
  signal.throwIfAborted()
  if ('image' in result) {
    remember(shot, result.working)
    return { image: result.image }
  }
  const { bytes, flip } = result
  return { blob: new Blob([bytes], { type: 'image/jpeg' }), flip }
}

export const isWarm = (shot: Shot) => previews.has(shot)
export async function identify(shot: Shot) {
  const file = await shot.image.file()
  if (file.size > 200 * 1024 * 1024) throw Error('文件过大')
  if (rawPattern.test(file.name)) {
    const full = await runRaw<{ width: number; height: number }>(file, new AbortController().signal, {
      dimensions: true,
    })
    return { name: file.name, full }
  }
  const bmp = await createImageBitmap(file)
  const full = { width: bmp.width, height: bmp.height }
  bmp.close()
  return { name: file.name, full }
}
