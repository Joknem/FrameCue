import { develop, type Frame } from './engine'
import type { Edit } from './model'

let frame: Frame
self.onmessage = ({ data }: { data: { frame?: Frame; edit: Edit } }) => {
  if (data.frame) frame = data.frame
  const image = develop(frame, data.edit)
  self.postMessage(image, { transfer: [image.data.buffer] })
}
