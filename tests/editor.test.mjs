import test from 'node:test'
import assert from 'node:assert/strict'
import { empty, initial, transition, cropRect, cue, neutral, defaults, looks } from '../src/model.ts'
import { rawSettings, sensorCrop, previewJpeg } from '../src/sensor.ts'
import { matchCamera, r8Curve } from '../src/camera.ts'
import { develop, resize } from '../src/engine.ts'
import { autoTone } from '../src/auto.ts'
import { serialize, parseRecipe } from '../src/recipe.ts'

class Pixels {
  constructor(width, height) {
    this.width = width
    this.height = height
    this.data = new Uint8ClampedArray(width * height * 4)
  }
}
globalThis.ImageData ??= Pixels
const pixels = {
  width: 3,
  height: 2,
  data: Uint8ClampedArray.from([10, 20, 30, 40, 50, 60].flatMap((n) => [n, n, n, 255])),
}

test('edit files contain only relative image identity and validated parameters', () => {
  const src = { name: 'IMG_1234.CR3', full: pixels }
  const edit = { ...empty, tone: looks[3].settings }
  const text = serialize(src, edit)
  assert.deepEqual(parseRecipe(text, src), edit)
  assert.throws(() => parseRecipe(text, { ...src, name: 'other.CR3' }))
  assert.throws(() => parseRecipe(text.replace('"contrast": 24', '"contrast": 300'), src))
  assert.throws(() => parseRecipe('null', src))
})

test('a slider drag commits exactly one step and redo branches correctly', () => {
  let state = initial(empty)
  for (const n of [4, 11, 17, 22])
    state = transition(state, { kind: 'preview', edit: { ...empty, tone: { ...neutral, shadows: n } } })
  state = transition(state, { kind: 'commit' })
  assert.deepEqual(state.past, [empty])
  const undo = transition(state, { kind: 'undo' })
  assert.equal(undo.now, empty)
  assert.equal(transition(undo, { kind: 'redo' }).now.tone.shadows, 22)
  assert.deepEqual(transition(undo, { kind: 'set', edit: state.now }).future, [])
})
test('local cues combine, clamp and reject unrecognized text', () => {
  const tone = cue('提亮暗部，保留高光', { ...neutral, shadows: 98 })
  assert.equal(tone.shadows, 100)
  assert.ok(tone.highlights < 0)
  assert.equal(tone.exposure, 0)
  assert.equal(cue('黑白', neutral).saturation, -100)
  assert.equal(cue('移动人物位置', neutral), null)
})
test('sensor crop uses the left and top optical margins before rotation', () => {
  const raw = {
    width: 3,
    height: 2,
    data: Uint16Array.from([1, 2, 3, 4, 5, 6].flatMap((n) => [n, n, n])),
  }
  const m = {
    top_margin: 96,
    left_margin: 154,
    raw_inset_crops: [{ cleft: 155, ctop: 96, cwidth: 2, cheight: 2 }],
    flip: 6,
  }
  assert.deepEqual([...sensorCrop(raw, m).data.filter((_, i) => i % 3 === 0)], [5, 2, 6, 3])
  assert.equal(sensorCrop(raw, { ...m, raw_inset_crops: [], flip: 0 }).width, 3)
})
test('RAW binding receives six gamma terms and skips histogram auto-brightening', () => {
  assert.equal(rawSettings.noAutoBright, true)
  assert.equal(rawSettings.outputBps, 16)
  assert.deepEqual(rawSettings.gamm, [1, 1, 0, 0, 0, 0])
  const gray = Math.round(0.18 * 65535)
  const frame = { width: 1, height: 1, data: new Uint16Array([gray, gray, gray]) }
  assert.deepEqual([...develop(frame, empty).data], [118, 118, 118, 255])
})
test('camera response follows the reference without reversing tones or moving black and white', () => {
  const ramp = (fn) =>
    Uint8ClampedArray.from(Array.from({ length: 256 }, (_, i) => [fn(i), fn(i), fn(i), 255]).flat())
  const src = ramp((i) => i)
  const dst = ramp((i) => 255 * (1 - (1 - i / 255) ** 2))
  const curve = matchCamera(src, dst)
  assert.ok(Math.abs(curve[100] - dst[400]) < 4)
  for (const c of [curve, r8Curve]) {
    assert.equal(c[0], 0)
    assert.equal(c[255], 255)
    assert.ok(c.every((v, i) => i === 0 || v > c[i - 1]))
  }
  assert.equal(
    matchCamera(
      src,
      ramp(() => 0),
    ),
    undefined,
  )
  assert.equal(matchCamera(new Uint8ClampedArray(), dst), undefined)
})
test('one camera curve serves all RAW sizes and exposure remains linear before it', () => {
  const rendering = { curve: r8Curve, source: 'r8' }
  const frame = { width: 4, height: 4, data: new Uint16Array(48).fill(3000), rendering }
  const preview = resize(frame, 2)
  const thumb = resize(preview, 1)
  const full = develop(frame, empty).data
  assert.deepEqual(develop(thumb, empty).data, full.slice(0, 4))
  assert.deepEqual(develop(preview, empty).data, full.slice(0, 16))
  assert.ok(full[0] > develop({ ...frame, rendering: undefined }, empty).data[0])
  assert.deepEqual(
    develop(frame, { ...empty, tone: { ...neutral, exposure: 1 } }).data,
    develop({ ...frame, data: new Uint16Array(48).fill(6000) }, empty).data,
  )
  assert.deepEqual(develop({ ...pixels, rendering }, empty).data, pixels.data)
})
test('rotation, mirrored coordinates and crop boundaries agree with output size', () => {
  const red = (geo) => [
    ...develop(pixels, { ...empty, geo: { ...defaults, ...geo } }).data.filter((_, i) => i % 4 === 0),
  ]
  assert.deepEqual(red({}), [10, 20, 30, 40, 50, 60])
  assert.deepEqual(red({ angle: 1 }), [40, 10, 50, 20, 60, 30])
  assert.deepEqual(red({ angle: 2 }), [60, 50, 40, 30, 20, 10])
  assert.deepEqual(red({ angle: 3, mirror: true }), [60, 30, 50, 20, 40, 10])
  assert.deepEqual(red({ mirror: true, ratio: '1:1', x: 1 }), [20, 10, 50, 40])
  const rect = cropRect(6000, 4000, { ...defaults, ratio: '16:9' })
  assert.deepEqual([rect.width, rect.height], [6000, 3375])
})
test('exposure operates on 16-bit values and does not change the source', () => {
  const data = new Uint16Array([10000, 10000, 10000])
  const frame = { width: 1, height: 1, data }
  assert.deepEqual(
    [...develop(frame, { ...empty, tone: { ...neutral, exposure: 1 } }).data],
    [...develop({ ...frame, data: new Uint16Array([20000, 20000, 20000]) }, empty).data],
  )
  assert.equal(data[0], 10000)
  for (const { settings } of looks)
    assert.equal(develop(frame, { ...empty, tone: settings }).data[3], 255)
  assert.equal(resize(pixels, 2).width, 2)
  assert.equal(resize(pixels, 1).data[0], 35)
})

test('embedded preview uses only LibRaw orientation, preserving ICC and scan bytes', () => {
  const prefix = [255, 216, 255, 226, 0, 4, 3, 4],
    exif = [255, 225, 0, 8, 69, 120, 105, 102, 0, 0],
    scan = [255, 218, 0, 2, 99, 255, 217]
  const input = Uint8Array.from([...prefix, ...exif, ...scan])
  assert.deepEqual([...previewJpeg(input)], [...prefix, ...scan])
  assert.deepEqual([...input], [...prefix, ...exif, ...scan])
  for (const malformed of [input.slice(0, 13), Uint8Array.from(scan)])
    assert.equal(previewJpeg(malformed), malformed)
})
test('automatic light adjustment is bounded and repeatable, keeping manual color', () => {
  const source = { ...empty, tone: { ...neutral, warmth: 12, tint: 4 } }
  const result = autoTone(pixels, source)
  assert.ok(result.exposure > 0 && result.exposure <= 1.15)
  assert.equal(result.warmth, 12)
  assert.equal(result.tint, 4)
  assert.deepEqual(autoTone(pixels, { ...source, tone: result }), result)
  assert.ok(autoTone({ ...pixels, data: new Uint8ClampedArray(24).fill(255) }, empty).highlights < 0)
})
