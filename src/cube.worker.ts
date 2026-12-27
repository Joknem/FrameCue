import { parseCube } from './lut'
self.onmessage = ({ data }: { data: string }) => {
  try {
    const cube = parseCube(data)
    self.postMessage({ cube }, { transfer: [cube.table.buffer] })
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : '无法读取 LUT' })
  }
}
