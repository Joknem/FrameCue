import { fit } from './matching'
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ fit: fit(data.source, data.reference) })
  } catch {
    self.postMessage({ error: '参考图分析失败，请换一张照片再试' })
  }
}
