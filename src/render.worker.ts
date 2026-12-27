import type { Cube } from './lut'
import { develop, type Frame } from './engine'
import type { Edit } from './model'

let cube: Cube | undefined
let frame: Frame
self.onmessage = ({ data }: { data: { frame?: Frame; edit: Edit; cube?: Cube | null } }) => {
  if (data.frame) frame = data.frame
  if (data.cube !== undefined) cube = data.cube ?? undefined
  const image = develop(frame, data.edit, undefined, cube)
  self.postMessage(image, { transfer: [image.data.buffer] })
}
