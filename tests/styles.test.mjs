import test from 'node:test'
import assert from 'node:assert/strict'
import { develop } from '../src/engine.ts'
import { empty, neutral, initial, transition } from '../src/model.ts'
import { fit, matchEdit } from '../src/matching.ts'
import { captureStyle, decodePatch, blendStyle, builtins, stocks, sections } from '../src/styles.ts'
import { clean } from '../src/color.ts'
import { serialize, parseRecipe } from '../src/recipe.ts'
import { parseCube, mapCube, attach, tableOf } from '../src/lut.ts'

globalThis.ImageData ??= class {
  constructor(width, height) {
    this.width = width
    this.height = height
    this.data = new Uint8ClampedArray(width * height * 4)
  }
}
function frame(w = 75, h = 54) {
  const result = new ImageData(w, h)
  for (let j = 0; j < w * h; j++)
    result.data.set([(j * 47) % 256, (j * 71) % 256, (j * 97) % 256, 255], j * 4)
  return result
}
function cubeText(fn = (r, g, b) => [r, g, b]) {
  const lines = ['# test', 'TITLE "untitled"', 'LUT_3D_SIZE 2']
  for (let b = 0; b < 2; b++)
    for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) lines.push(fn(r, g, b).join(' '))
  return lines.join('\r\n')
}
function cube() {
  return attach({ key: 'ca'.repeat(32), amount: 70 }, parseCube(cubeText((r, g, b) => [b, g, r])))
}
test('3D LUT trilinear interpolation respects RGB order, domain, opacity and alpha', () => {
  const cube = parseCube(cubeText((r, g, b) => [b, 1 - g, r]))
  const data = Uint8ClampedArray.of(212, 0, 37, 99, 12, 87, 120, 128)
  mapCube(data, cube, 100)
  assert.deepEqual([...data], [37, 255, 212, 99, 120, 168, 12, 128])
  const pixel = Uint8ClampedArray.of(0, 96, 255, 69)
  mapCube(pixel, parseCube('LUT_3D_INPUT_RANGE 0 0.5\n' + cubeText()), 50)
  assert.deepEqual([...pixel], [0, 144, 255, 69])
  mapCube(pixel, parseCube('DOMAIN_MIN 0 .5 0\nDOMAIN_MAX 1 1 1\n' + cubeText()), 100)
  assert.deepEqual([...pixel], [0, 33, 255, 69])
  const copy = frame().data,
    original = copy.slice()
  mapCube(copy, parseCube(cubeText()), 100)
  assert.deepEqual(copy, original)
})
test('reject unsupported 1D/combined tables, incomplete, ambiguous, nonfinite or oversized LUTs', () => {
  const good = cubeText()
  for (const bad of [
    'LUT_1D_SIZE 2\n' + good,
    'LUT_3D_SIZE 66',
    good.slice(0, -5),
    good + '\n1 2 3',
    good + '\nLUT_3D_SIZE 2',
    good.replace('0 0 0', 'NaN 0 0'),
    'DOMAIN_MAX 0 1 1\n' + good,
    'DOMAIN_MAX 1 1 1\nLUT_3D_INPUT_RANGE 0 1\n' + good,
  ]) {
    assert.throws(() => parseCube(bad))
  }
})
test('film preserves composition, exposure, detail and LUT, strength has exact endpoints', () => {
  const base = {
    tone: { ...neutral, exposure: 1.1, warmth: 22 },
    geo: { ...empty.geo, angle: 1 },
    finish: { ...clean, clarity: 31 },
    lut: cube(),
  }
  for (const style of [...stocks, ...builtins]) {
    const patch = decodePatch(JSON.parse(JSON.stringify(style.patch)))
    assert.equal(blendStyle(base, patch, 0), base)
    const mid = blendStyle(base, patch, 0.5, true, true)
    assert.equal(mid.tone.warmth, 22)
    assert.equal(mid.tone.exposure, 1.1)
    const full = blendStyle(base, patch, 1)
    if (style.kind === 'film') {
      assert.equal(full.tone.exposure, 1.1)
      assert.deepEqual(full.texture, style.patch.texture)
      assert.deepEqual(full.curves, style.patch.curves)
    }
    assert.equal(full.geo, base.geo)
    assert.equal(full.finish.clarity, 31)
    assert.equal(full.lut, base.lut)
  }
})
test('custom preset includes selected adjustments only, no crop, verified before use', () => {
  const source = { ...blendStyle(empty, stocks[1].patch, 1), lut: cube() }
  const some = captureStyle(source, ['color', 'texture'])
  const p = decodePatch(JSON.parse(JSON.stringify(some)))
  assert.deepEqual(Object.keys(p.tone), ['vibrance', 'saturation'])
  assert.equal(p.lut, undefined)
  assert.equal(p.geo, undefined)
  const all = captureStyle(source, Object.keys(sections))
  assert.throws(() => decodePatch({ ...all, parts: ['geo'] }))
  assert.throws(() => decodePatch({ ...all, tone: { ...all.tone, tint: 111 } }))
  assert.throws(() => decodePatch({ ...all, lut: { ...all.lut, amount: 0 } }))
  assert.throws(() => decodePatch({ ...all, texture: { ...all.texture, size: 65535 } }))
  const mid = blendStyle(empty, all, 0.5)
  assert.equal(mid.lut.amount, 35)
  assert.equal(tableOf(mid.lut), tableOf(source.lut))
  const state = transition(initial(empty), { kind: 'set', edit: mid })
  assert.equal(transition(state, { kind: 'undo' }).now, empty)
})
test('recipe v4 stores only a table reference, legacy and malformed recipes cannot smuggle LUT data', () => {
  const source = { name: 'test.CR3', full: { width: 200, height: 150 } }
  const edit = { ...blendStyle(empty, stocks[4].patch, 1), lut: cube() }
  const json = serialize(source, edit),
    doc = JSON.parse(json)
  assert.equal(doc.version, 4)
  assert.ok(!json.includes('table'))
  assert.deepEqual(parseRecipe(json, source), edit)
  assert.throws(() => parseRecipe(JSON.stringify({ ...doc, version: 3 }), source))
  doc.edit.lut.key = '../foo'
  assert.throws(() => parseRecipe(JSON.stringify(doc), source))
  assert.equal(JSON.parse(serialize(source, empty)).version, 1)
})
test('grain, glow, LUT and detail are stable at rotated crop and strip boundaries on 16-bit pixels', () => {
  const width = 686,
    height = 470
  const src = {
    width,
    height,
    data: Uint16Array.from({ length: 3 * width * height }, (_, i) => (i * 11173) % 65536),
  }
  const edit = blendStyle(empty, stocks[4].patch, 1)
  edit.geo = { ...empty.geo, angle: 1, mirror: true, x: 0.2, y: 0.25, ratio: '4:5' }
  edit.lut = cube()
  edit.finish = { ...edit.finish, sharpness: 44, clarity: 21, vignette: 13 }
  const full = develop(src, edit)
  const joined = new Uint8ClampedArray(full.data.length)
  for (let y = 0; y < full.height; y += 79) {
    const part = develop(src, edit, {
      x: 0,
      y,
      width: full.width,
      height: Math.min(79, full.height - y),
    })
    joined.set(part.data, y * 4 * full.width)
  }
  assert.equal(
    joined.findIndex((v, i) => v !== full.data[i]),
    -1,
  )
  const r = { x: 105, y: 167, width: 64, height: 71 }
  const tile = develop(src, edit, r)
  for (let y = 0; y < r.height; y++) {
    const pos = ((y + r.y) * full.width + r.x) * 4
    assert.deepEqual(
      tile.data.subarray(y * r.width * 4, (y + 1) * r.width * 4),
      full.data.subarray(pos, pos + r.width * 4),
    )
  }
})
test('offline matching has deterministic colors, no change for an identical pair, and separate controls', () => {
  const src = frame()
  const same = fit(src, src)
  assert.deepEqual(same.delta, neutral)
  assert.deepEqual(matchEdit(empty, same, 100, 100, false, false), empty)
  const goal = develop(src, {
    ...empty,
    tone: { ...neutral, warmth: 40, exposure: -0.45, contrast: 15, saturation: -40 },
  })
  const f = fit(src, goal)
  assert.deepEqual(f, fit(src, goal))
  assert.equal(f.palette.length, 5)
  assert.ok(f.delta.exposure < 0 && f.delta.warmth > 0 && f.delta.saturation < 0)
  const source = { ...empty, lut: cube(), geo: { ...empty.geo, ratio: '9:16' } }
  assert.equal(matchEdit(source, f, 0, 0, false, false), source)
  const light = matchEdit(source, f, 0, 100, false, false)
  assert.equal(light.tone.warmth, 0)
  assert.equal(light.finish, undefined)
  const color = matchEdit(source, f, 100, 0, false, false)
  assert.equal(color.tone.exposure, 0)
  assert.equal(color.curves, undefined)
  assert.equal(color.geo, source.geo)
  assert.equal(color.lut, source.lut)
  const skin = matchEdit(source, f, 100, 100, true, true)
  assert.equal(skin.tone.exposure, 0)
  assert.ok(skin.tone.warmth < color.tone.warmth)
  const ai = matchEdit(source, f, 100, 100, true, false, { ...neutral, warmth: -55, exposure: 1 })
  assert.equal(ai.tone.exposure, 0)
  assert.ok(ai.tone.warmth < 0)
})
test('neutral reference works for a tiny or monochrome image', () => {
  const data = new ImageData(1, 1)
  data.data.set([120, 120, 120, 255])
  const f = fit(frame(), data)
  assert.equal(f.delta.saturation, -100)
  assert.deepEqual(f.palette, Array(5).fill('#787878'))
  assert.ok(Object.values(f.delta).every(Number.isFinite))
})
