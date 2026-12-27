import { readTexture } from './texture.ts'
import { readLut } from './lut.ts'
import { readFinish } from './color.ts'
import { readCurves } from './curves.ts'
import type { Photo } from './engine'
import { type Edit, fields, keys, ratios, neutral } from './model.ts'

type Source = Pick<Photo, 'name' | 'full'>
export function serialize(
  photo: Source,
  edit: Edit,
  details?: { mark: import('./library').Pick; bytes: number; updated: number },
) {
  const source = { name: photo.name, width: photo.full.width, height: photo.full.height }
  return JSON.stringify(
    {
      format: 'FrameCue',
      version: edit.texture || edit.lut ? 4 : edit.finish ? 3 : edit.curves ? 2 : 1,
      source,
      edit,
      ...details,
    },
    null,
    2,
  )
}

export function parseRecipe(text: string, photo: Source): Edit {
  const invalid = () => new Error('无效的 FrameCue 编辑记录')
  let input
  try {
    input = JSON.parse(text)
  } catch {
    throw invalid()
  }
  if (input?.format !== 'FrameCue' || ![1, 2, 3, 4].includes(input.version)) throw invalid()
  const { source, edit } = input
  if (
    source?.name !== photo.name ||
    source.width !== photo.full.width ||
    source.height !== photo.full.height
  )
    throw Error('照片名称或尺寸不匹配，请先打开对应原片')
  const tone = { ...neutral }
  for (const key of keys) {
    const v = edit?.tone?.[key]
    if (!Number.isFinite(v) || Math.abs(v) > fields[key][1]) throw invalid()
    tone[key] = v
  }
  const { angle, mirror, ratio, x, y } = edit?.geo ?? {}
  if (
    ![0, 1, 2, 3].includes(angle) ||
    !ratios.includes(ratio) ||
    typeof mirror !== 'boolean' ||
    ![x, y].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)
  )
    throw invalid()
  const result: Edit = { tone, geo: { angle, mirror, ratio, x, y } }
  if (input.version === 2 || (input.version >= 3 && edit.curves !== undefined))
    result.curves = readCurves(edit.curves)
  else if (edit.curves !== undefined) throw invalid()
  if (input.version === 3 || (input.version === 4 && edit.finish !== undefined))
    result.finish = readFinish(edit.finish)
  else if (edit.finish !== undefined) throw invalid()
  if (input.version === 4) {
    if (!edit.texture && !edit.lut) throw invalid()
    if (edit.texture !== undefined) result.texture = readTexture(edit.texture)
    if (edit.lut !== undefined) result.lut = readLut(edit.lut)
  } else if (edit.lut !== undefined || edit.texture !== undefined) throw invalid()
  return result
}
