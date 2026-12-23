import { open as dialog } from '@tauri-apps/plugin-dialog'
import { open, readDir, readFile, stat } from '@tauri-apps/plugin-fs'
import { type Asset, photoPattern, recordPattern, pooled, maxFile } from './library'

export async function folder(signal: AbortSignal) {
  const root = await dialog({ title: '打开照片文件夹', directory: true, recursive: true })
  if (!root) return null
  const sep = root.includes('\\') ? '\\' : '/'
  const base = root.replace(/[\\/]+$/, '')
  const name = base.split(/[\\/]/).at(-1) || root
  const files: { name: string; relative: string; path: string }[] = []
  async function visit(dir: string, relative: string) {
    signal.throwIfAborted()
    for (const item of await readDir(dir)) {
      if (item.isSymlink || item.name.startsWith('.')) continue
      const path = dir + sep + item.name
      const rel = relative + '/' + item.name
      if (item.isDirectory) await visit(path, rel)
      else if (item.isFile && (photoPattern.test(item.name) || recordPattern.test(item.name)))
        files.push({ name: item.name, relative: rel, path })
    }
  }
  await visit(base || sep, name)
  const assets = await pooled(files, async (item) => {
    signal.throwIfAborted()
    const { size, mtime } = await stat(item.path)
    const modified = mtime?.getTime() ?? 0
    return {
      ...item,
      size,
      modified,
      async file(limit?: number) {
        let bytes: Uint8Array<ArrayBuffer>
        if (limit && size > limit) {
          const handle = await open(item.path, { read: true })
          try {
            const buf = new Uint8Array(limit)
            const n = await handle.read(buf)
            bytes = buf.subarray(0, n ?? 0)
          } finally {
            await handle.close()
          }
        } else {
          if (size > maxFile) throw Error('单个文件请控制在 200 MB 内')
          const current = await stat(item.path)
          if (current.size !== size || (current.mtime?.getTime() ?? 0) !== modified)
            throw Error('原片已改变，请重新打开文件夹')
          bytes = await readFile(item.path)
        }
        const type = /\.jpe?g$/i.test(item.name) ? 'image/jpeg' : ''
        return new File([bytes], item.name, { lastModified: modified, type })
      },
    } satisfies Asset
  })
  return assets
}
