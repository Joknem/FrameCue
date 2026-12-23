import { invoke } from '@tauri-apps/api/core'
import type { Photo } from './engine'
import { type Shot, type Pick, noPick, pooled } from './library.ts'
import { empty, type Edit } from './model.ts'
import { parseRecipe, serialize } from './recipe.ts'

type Identity = { name: string; full: Photo['full'] }
type Entry = {
  identity?: Identity
  marking?: Promise<void>
  text?: string
  previous?: string
  blocked?: boolean
  mark: Pick
  edit?: Edit
  status?: string
}
const pending = new Map<string, Promise<void>>()
export async function waitForWrites() {
  await marks
  return Promise.all([...pending.values()])
}
const storageKey = (shot: Shot) => 'framecue.v3.' + shot.key

function parse(text: string, shot: Shot) {
  const data = JSON.parse(text)
  if (data?.bytes !== undefined && data.bytes !== shot.image.size) throw Error('原片大小不匹配')
  const { name, width, height } = data.source
  if (name !== shot.image.name || !Number.isSafeInteger(width) || !Number.isSafeInteger(height))
    throw Error('无效的原片信息')
  const edit = parseRecipe(text, { name, full: { width, height } })
  const mark: Pick = data.mark ?? noPick
  if (
    !Number.isInteger(mark.stars) ||
    mark.stars < 0 ||
    mark.stars > 5 ||
    !['', 'yes', 'no'].includes(mark.flag)
  )
    throw Error('选片记录无效')
  return { text, edit, mark, updated: Number(data.updated) || 0 }
}

export async function readRecords(shots: Shot[], signal: AbortSignal) {
  const entries = new Map<string, Entry>()
  await pooled(shots, async (shot) => {
    signal.throwIfAborted()
    const entry: Entry = { mark: noPick }
    let updated = 0
    try {
      // Keep v0.2 autosaves intact when trying the new curve format.
      const text =
        localStorage.getItem(storageKey(shot)) ?? localStorage.getItem('framecue.v2.' + shot.key)
      if (text) {
        const saved = parse(text, shot)
        updated = saved.updated
        Object.assign(entry, saved, { status: '已存本机' })
      }
    } catch {
      /* Corrupt browser state must not block opening a photo. */
    }
    if (shot.companion) {
      try {
        if (shot.companion.size > 65536) throw Error()
        const text = await (await shot.companion.file()).text()
        const saved = parse(text, shot)
        entry.previous = text
        if (!entry.text || saved.updated >= updated)
          Object.assign(entry, saved, { status: '已读随片记录' })
      } catch {
        entry.blocked = true
        entry.status = '随片记录异常 · 仅存本机'
      }
    }
    entries.set(shot.key, entry)
  })
  return entries
}
export type Records = Awaited<ReturnType<typeof readRecords>>

export function restore(entry: Entry, photo: Identity) {
  entry.identity = { name: photo.name, full: { width: photo.full.width, height: photo.full.height } }
  if (!entry.text) return empty
  try {
    return parseRecipe(entry.text, photo)
  } catch {
    entry.blocked = true
    entry.status = '记录与原片不符 · 仅存本机'
    entry.mark = noPick
    entry.text = undefined
    entry.edit = undefined
    return empty
  }
}

export function autoSave(
  shot: Shot,
  entry: Entry,
  photo: Identity,
  edit: Edit,
  mark: Pick,
  notify: (status: string) => void,
) {
  const text = serialize(photo, edit, { mark, bytes: shot.image.size, updated: Date.now() })
  Object.assign(entry, { text, edit, mark })
  let local = false
  try {
    localStorage.setItem(storageKey(shot), text)
    local = true
  } catch {
    /* private mode or quota */
  }
  const update = (status: string) => {
    if (entry.text !== text) return
    entry.status = status
    notify(status)
  }
  const path = shot.image.path
  if (!path || entry.blocked) {
    update(!local ? '保存失败 · 请手动保存' : entry.blocked ? '随片记录异常 · 仅存本机' : '已存本机')
    return
  }
  update('正在保存…')
  const job = (pending.get(path) ?? Promise.resolve()).then(async () => {
    try {
      await invoke('save_companion', { path, text, previous: entry.previous ?? null })
      entry.previous = text
      update('已存原片旁')
    } catch {
      update(local ? '随片写入失败 · 已存本机' : '保存失败 · 请手动保存')
    }
  })
  pending.set(path, job)
  void job.finally(() => {
    if (pending.get(path) === job) pending.delete(path)
  })
}

// Only explicit ratings need source dimensions. Serialise metadata reads and merge
// edits made while they are pending, without decoding a full RAW for each rating.
let marks = Promise.resolve()
export function markShot(
  shot: Shot,
  entry: Entry,
  mark: Pick,
  identify: (s: Shot) => Promise<Identity>,
  notify: (message: string) => void,
) {
  entry.mark = mark
  if (entry.marking) return
  const save = () => autoSave(shot, entry, entry.identity!, entry.edit ?? empty, entry.mark, notify)
  if (entry.identity) {
    save()
    return
  }
  entry.marking = marks = marks
    .then(async () => {
      const identity = await identify(shot)
      if (!entry.identity) {
        const desired = entry.mark
        restore(entry, identity)
        entry.mark = desired
      }
      save()
    })
    .catch(() => {
      notify('评分保存失败 · 请检查原片')
    })
    .finally(() => {
      entry.marking = undefined
    })
}
