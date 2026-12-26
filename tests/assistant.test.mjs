import test from 'node:test'
import assert from 'node:assert/strict'
import { neutral, empty, initial, transition, fields, keys } from '../src/model.ts'
import { estimate, meter, localPlans, parsePlans, blend } from '../src/assistant.ts'
import { photoWindow } from '../src/window.ts'
import { organize, webAsset, readCaptureDates } from '../src/library.ts'

const pixel = (r, g = r, b = r) => meter(new Uint8ClampedArray([r, g, b, 255]))
test('offline network responds to exposure and colour casts in both directions', () => {
  assert.ok(estimate(pixel(60))[0] > 0)
  assert.ok(estimate(pixel(215))[0] < 0)
  assert.ok(estimate(pixel(140, 120, 100))[1] < 0)
  assert.ok(estimate(pixel(100, 120, 140))[1] > 0)
  assert.ok(estimate(pixel(104, 134, 104))[2] > 0)
  for (const c of [0, 1, 128, 240, 255]) {
    const stats = pixel(c)
    assert.ok(estimate(stats).every(Number.isFinite))
    assert.equal(stats.levels.length, 64)
    for (const plan of localPlans('', neutral, stats)) {
      for (const k of keys) assert.ok(Math.abs(plan.tone[k]) <= fields[k][1])
    }
  }
})
test('highlight protection, unsupported local requests and non-destructive drafts', () => {
  const base = Object.freeze({ ...neutral, exposure: 0.3, contrast: 7 })
  const stats = meter(
    new Uint8ClampedArray([...new Array(49).fill([42, 42, 42, 255]).flat(), 255, 255, 255, 255]),
  )
  assert.equal(stats.clip, 0.02)
  assert.ok(localPlans('', base, stats)[0].tone.exposure <= base.exposure)
  assert.throws(() => localPlans('只提亮人脸', base, stats))
  const proposal = localPlans('暖一点，提亮阴影', base, stats)[0].tone
  assert.equal(proposal.warmth, 13)
  assert.deepEqual(blend(base, proposal, 0), base)
  const tone = blend(base, proposal, 0.5, ['warmth'])
  assert.equal(tone.warmth, 0)
  assert.equal(tone.shadows, 15)
  const next = transition(initial({ ...empty, tone: base }), { kind: 'set', edit: { ...empty, tone } })
  assert.deepEqual(transition(next, { kind: 'undo' }).now.tone, base)
  assert.equal(next.past.length, 1)
})
const proposal = {
  name: '清透',
  reason: '保护亮部',
  delta: { ...neutral, exposure: 1e8, shadows: -600, highlights: -12, warmth: 8 },
}
test('model output is relative, limited to known controls, bounded and quantized', () => {
  const base = Object.freeze({ ...neutral, exposure: 2.75, warmth: 95, shadows: 32 })
  const [{ tone }] = parsePlans({ plans: [proposal] }, base)
  assert.equal(tone.exposure, 3)
  assert.equal(tone.warmth, 100)
  assert.equal(tone.shadows, -28)
  assert.equal(tone.highlights, -12)
  assert.deepEqual(blend(base, tone, 1.25, ['highlights']), { ...tone, highlights: 0, shadows: -43 })
  assert.equal(base.warmth, 95)
})
test('invalid, empty and partially malformed responses cannot be applied', () => {
  for (const value of [
    undefined,
    null,
    {},
    [],
    { plans: [] },
    { plans: [proposal, null] },
    { plans: Array(4).fill(proposal) },
    ...[
      null,
      {},
      neutral,
      { ...neutral, tint: '50' },
      { ...neutral, blacks: NaN },
      { ...neutral, warmth: Infinity },
      { ...neutral, file: 'x' },
    ].map((delta) => ({ plans: [{ ...proposal, delta }] })),
  ]) {
    assert.throws(() => parsePlans(value, neutral))
  }
})
test('grid and strip keep a bounded number of cells, fixed total extent and the selected shot', () => {
  for (const cols of [1, 2, 5, 7]) {
    for (const index of [0, 10, 930, 4960, 9998]) {
      const stride = 145.5,
        gap = 13,
        total = 9999
      const w = photoWindow(total, index, cols, stride, gap, 600, 0, true)
      assert.ok(w.first <= index && w.last > index)
      assert.ok(w.last - w.first <= cols * 14)
      assert.equal(w.first % cols, 0)
      const rows = Math.ceil((w.last - w.first) / cols)
      const track = w.before + (w.before ? gap : 0) + rows * stride - gap + (w.after ? gap : 0) + w.after
      assert.equal(track, Math.ceil(total / cols) * stride - gap)
      const top = Math.floor(index / cols) * stride
      assert.ok(top >= w.offset && top + stride - gap <= w.offset + 600)
    }
  }
  assert.equal(photoWindow(9, 4, 3, 100, 5, 600, 20000, false).offset, 0)
})
test('large folders defer unrelated EXIF reads but pair RAW and JPEG immediately', async () => {
  const files = ['a.CR3', 'a.jpg', 'b.jpg'].map((name) =>
    webAsset(new File(['2025:03:02 11:04:17'], name)),
  )
  const signal = new AbortController().signal
  const shots = await organize(files, signal, true)
  assert.equal(shots.length, 2)
  assert.equal(shots[0].jpeg.name, 'a.jpg')
  assert.equal(shots[1].datePending, true)
  await assert.rejects(readCaptureDates(shots, AbortSignal.abort()))
  await readCaptureDates(shots, signal)
  assert.equal(shots[1].captured, shots[0].captured)
  assert.equal(shots[1].datePending, false)
})
