import { isTauri } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { writeFile } from '@tauri-apps/plugin-fs'
import RawWorker from './raw.worker?worker&inline'
import example from './assets/lago-di-braies.jpg'
import { type Photo, type Frame, resize, paint, develop } from './engine'
import type { Edit } from './model'
import { serialize } from './recipe'
import { rawPattern, type Shot } from './library'

type Result = { frame: Frame; info: string[] }
export const accepted = '.cr3,.cr2,.dng,.arw,.nef,.raf,.orf,.rw2,.jpg,.jpeg,.png,.webp'
export const supported = (f: File) => accepted.split(',').some((s) => f.name.toLowerCase().endsWith(s))
export const sampleName = 'Lago di Braies.jpg'

async function runRaw<T>(file: File, signal: AbortSignal, thumbnail = false) {
  const buffer = await file.arrayBuffer()
  signal.throwIfAborted()
  const worker = new RawWorker()
  let timer: number | undefined
  try {
    return await new Promise<T>((resolve, reject) => {
      timer = window.setTimeout(() => reject(Error('解码超时，请检查文件后重试')), 90000)
      signal.onabort = () => reject(signal.reason)
      worker.onmessage = ({ data }) =>
        data.error ? reject(Error('无法显影，请确认文件完整且机型受支持')) : resolve(data)
      worker.onerror = () => reject(Error('无法启动 RAW 解码器，请在新版浏览器中重试'))
      worker.postMessage({ buffer, thumbnail }, [buffer])
    })
  } finally {
    clearTimeout(timer)
    signal.onabort = null
    worker.terminate()
  }
}

async function decodeStandard(file: File | null): Promise<Result> {
  const image = new Image()
  image.src = file ? URL.createObjectURL(file) : example
  try {
    await image.decode()
    const width = image.naturalWidth,
      height = image.naturalHeight
    if (width * height > 50_000_000) throw Error('图片超过 5000 万像素')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(image, 0, 0)
    const data = ctx.getImageData(0, 0, width, height).data
    canvas.width = 0
    return { frame: { width, height, data }, info: file ? [] : ['Luca Bravo', 'Lago di Braies'] }
  } finally {
    if (file) URL.revokeObjectURL(image.src)
  }
}

export async function load(file: File | null, signal: AbortSignal): Promise<Photo> {
  const name = file?.name ?? sampleName
  if (file && !supported(file)) throw Error('请打开 CR3、JPEG、PNG、WebP 或其他受支持的 RAW 文件')
  if (file && file.size > 200 * 1024 * 1024) throw Error('单个文件请控制在 200 MB 内')
  const result = await (file && rawPattern.test(name)
    ? runRaw<Result>(file, signal)
    : decodeStandard(file))
  signal.throwIfAborted()
  const preview = resize(result.frame, 1680)
  const type = name.split('.').at(-1)!.toUpperCase().replace(/^JPG$/, 'JPEG')
  return {
    name,
    type,
    info: result.info,
    full: result.frame,
    preview,
    thumb: resize(preview, 224),
    id: file ? [name, file.size, file.lastModified].join(':') : 'sample',
  }
}

export type ExportOptions = { format: 'jpg' | 'png'; quality: number; size: number }

export async function exportPhoto(photo: Photo, edit: Edit, options: ExportOptions) {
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
  paint(canvas, develop(photo.full, edit))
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

export async function quickImage(shot: Shot, signal: AbortSignal) {
  const source = shot.jpeg ?? shot.image
  if (source.size > 200 * 1024 * 1024) throw Error('文件过大')
  const file = await source.file()
  signal.throwIfAborted()
  if (!rawPattern.test(source.name)) return { blob: file as Blob, flip: 0 }
  const { bytes, flip } = await runRaw<{ bytes: Uint8Array<ArrayBuffer>; flip: number }>(
    file,
    signal,
    true,
  )
  return { blob: new Blob([bytes], { type: 'image/jpeg' }), flip }
}
