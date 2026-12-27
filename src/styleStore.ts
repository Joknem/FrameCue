import { isTauri } from '@tauri-apps/api/core'
import { save } from '@tauri-apps/plugin-dialog'
import { saveBlob } from './io'
import CubeWorker from './cube.worker?worker&inline'
import { attach, tableOf, cubeLimit, type Cube, type LutLink } from './lut'
import { decodePatch, type Style } from './styles'

export type Library = { styles: Style[]; stars: string[] }
const key = 'fc:styles.1'
export function library(): Library {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (saved && Array.isArray(saved.styles) && Array.isArray(saved.stars)) {
      return {
        styles: saved.styles.map((s: Style) => ({ ...s, patch: decodePatch(s.patch) })),
        stars: saved.stars,
      }
    }
  } catch {
    /* A damaged library should not block developing photos. */
  }
  return { styles: [], stars: [] }
}
export function persist(value: Library) {
  localStorage.setItem(key, JSON.stringify(value))
}

// Keep heavy, deduplicated LUTs out of JSON histories and photo sidecars.
let database: Promise<IDBDatabase> | undefined
function db() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('FrameCue-colour', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('cubes')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(Error('无法访问本机 LUT 库'))
  }))
}
const loaded = new Map<string, WeakRef<Cube>>()
async function saveCube(key: string, cube: Cube) {
  const database = await db()
  await new Promise<void>((ok, fail) => {
    const tx = database.transaction('cubes', 'readwrite')
    tx.objectStore('cubes').put(cube, key)
    tx.oncomplete = () => ok()
    tx.onabort = () => fail(Error('LUT 写入失败，请检查磁盘空间'))
  })
  loaded.set(key, new WeakRef(cube))
}
export async function hydrate(link?: LutLink) {
  if (!link || tableOf(link)) return true
  try {
    const database = await db()
    const cube =
      loaded.get(link.key)?.deref() ??
      (await new Promise<Cube | undefined>((ok, fail) => {
        const req = database.transaction('cubes').objectStore('cubes').get(link.key)
        req.onsuccess = () => ok(req.result)
        req.onerror = () => fail(req.error)
      }))
    if (!cube) return false
    loaded.set(link.key, new WeakRef(cube))
    attach(link, cube)
    return true
  } catch {
    return false
  }
}

async function identify(cube: Cube) {
  const data = new Float32Array(cube.table.length + 6)
  data.set(cube.min)
  data.set(cube.max, 3)
  data.set(cube.table, 6)
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('')
}
async function parse(text: string) {
  const w = new CubeWorker()
  try {
    return await new Promise<Cube>((ok, fail) => {
      w.onmessage = ({ data }) => (data.error ? fail(Error(data.error)) : ok(data.cube))
      w.onerror = () => fail(Error('无法启动 LUT 解析器'))
      w.postMessage(text)
    })
  } finally {
    w.terminate()
  }
}

export function safeLabel(value: unknown) {
  if (typeof value !== 'string') return ''
  return value
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, '')
    .trim()
    .slice(0, 32)
}
function pack(c: Cube) {
  const u = new Uint8Array(c.table.buffer)
  let binary = ''
  for (let i = 0; i < u.length; i += 16384) binary += String.fromCharCode(...u.subarray(i, i + 16384))
  return { size: c.size, min: c.min, max: c.max, data: btoa(binary) }
}
function unpack(v: ReturnType<typeof pack>): Cube {
  const bad = () => Error('预设中的 LUT 无效')
  if (
    !v ||
    !Number.isInteger(v.size) ||
    v.size < 2 ||
    v.size > 65 ||
    typeof v.data !== 'string' ||
    v.data.length !== v.size ** 3 * 16
  )
    throw bad()
  for (const channel of [v.min, v.max])
    if (
      !Array.isArray(channel) ||
      channel.length !== 3 ||
      !channel.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6)
    )
      throw bad()
  if (v.max.some((n, i) => n <= v.min[i])) throw bad()
  const raw = atob(v.data)
  if (raw.length !== v.size ** 3 * 12) throw bad()
  const table = new Float32Array(Uint8Array.from(raw, (c) => c.charCodeAt(0)).buffer)
  if (!table.every((n) => Number.isFinite(n) && Math.abs(n) <= 1e6)) throw bad()
  return { table, size: v.size, min: v.min, max: v.max }
}
export async function importStyle(file: File): Promise<Style> {
  if (file.size > cubeLimit) throw Error('风格文件超过 18 MiB')
  if (/\.cube$/i.test(file.name)) {
    const cube = await parse(await file.text())
    const key = await identify(cube)
    await saveCube(key, cube)
    return {
      id: 'cube-' + key,
      name: safeLabel(file.name.slice(0, -5)) || '新 LUT',
      group: 'LUT',
      kind: 'lut',
      note: cube.size + '³ · sRGB 创意 LUT',
      patch: { parts: ['lut'], tone: {}, lut: attach({ key, amount: 100 }, cube) },
    }
  }
  if (!/\.fcpreset$/i.test(file.name)) throw Error('请选择 .cube 或 .fcpreset 文件')
  const value = JSON.parse(await file.text())
  const name = safeLabel(value?.name)
  if (value?.format !== 'FrameCueStyle' || value.version !== 1 || !name)
    throw Error('无法识别的片语预设')
  const patch = decodePatch(value.patch)
  if (patch.lut) {
    const cube = unpack(value.cube)
    if ((await identify(cube)) !== patch.lut.key) throw Error('预设与 LUT 数据不匹配')
    await saveCube(patch.lut.key, cube)
    attach(patch.lut, cube)
  }
  return {
    id: crypto.randomUUID(),
    name,
    group: safeLabel(value.group) || '导入',
    note: '导入的风格',
    kind: 'custom',
    patch,
  }
}
export async function exportStyle(style: Style) {
  const { name, group, patch } = style
  if (!(await hydrate(patch.lut))) throw Error('保存前需要重新导入原 LUT')
  const cube = tableOf(patch.lut)
  const text = JSON.stringify({
    format: 'FrameCueStyle',
    version: 1,
    name,
    group,
    patch,
    cube: cube && pack(cube),
  })
  const filename = safeLabel(name) + '.fcpreset'
  let path = null
  if (isTauri()) {
    path = await save({
      defaultPath: filename,
      filters: [{ name: 'FrameCue 风格', extensions: ['fcpreset'] }],
    })
    if (!path) return false
    if (!/\.fcpreset$/i.test(path)) throw Error('请保留 .fcpreset 扩展名')
  }
  return saveBlob(new Blob([text], { type: 'application/json' }), filename, path)
}
