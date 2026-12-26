import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sharedOriginal } from '../src/original.ts'
const frame = () => ({ width: 2, height: 1, data: new Uint16Array([1, 2, 3, 4, 5, 6]) })

test('zoom and export share one full-size decode until both readers finish', async () => {
  for (const order of [
    ['zoom', 'export'],
    ['export', 'zoom'],
  ]) {
    let count = 0
    const source = sharedOriginal(async () => {
      count++
      return frame()
    })
    const a = await source.original(order[0])
    const b = await source.original(order[1])
    assert.equal(a, b)
    assert.equal(await source.original('zoom'), a)
    assert.equal(count, 1)
    source.cancelOriginal(order[0])
    assert.equal(b.data[4], 5)
    source.cancelOriginal(order[1])
    if (ArrayBuffer.prototype.transfer) assert.equal(b.data.byteLength, 0)
    assert.notEqual(await source.original(), a)
    assert.equal(count, 2)
    source.cancelOriginal()
  }
})
test('cancelled and late full-size decodes cannot corrupt a newer request', async () => {
  const tasks = []
  const source = sharedOriginal((signal) => new Promise((resolve) => tasks.push({ resolve, signal })))
  const old = source.original()
  source.cancelOriginal()
  assert.equal(tasks[0].signal.aborted, true)
  const current = source.original('export')
  tasks[0].resolve(frame())
  await assert.rejects(old, { name: 'AbortError' })
  assert.equal(source.original('zoom'), current)
  source.cancelOriginal()
  assert.equal(tasks[1].signal.aborted, false)
  tasks[1].resolve(frame())
  const newFrame = await current
  assert.equal(newFrame.data[0], 1)
  source.cancelOriginal('export')
})
test('failed decodes remain retryable without leaked readers', async () => {
  let failed = false
  const source = sharedOriginal(async () => {
    if (!failed) {
      failed = true
      throw Error('failed')
    }
    return frame()
  })
  await assert.rejects(source.original(), /failed/)
  const next = await source.original('export')
  source.cancelOriginal('export')
  if (ArrayBuffer.prototype.transfer) assert.equal(next.data.byteLength, 0)
})
