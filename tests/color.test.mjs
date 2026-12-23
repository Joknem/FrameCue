import test from 'node:test'
import assert from 'node:assert/strict'
import { clean, readFinish, unchanged, closestBand, hueAngle, colorTransform } from '../src/color.ts'
import { details, markClipping } from '../src/detail.ts'
import { develop } from '../src/engine.ts'
import { empty } from '../src/model.ts'
import { parseRecipe, serialize } from '../src/recipe.ts'
import { halfCrop } from '../src/sensor.ts'

globalThis.ImageData ??= class {
  constructor(width, height) {
    this.width = width
    this.height = height
    this.data = new Uint8ClampedArray(width * height * 4)
  }
}

function rgb(finish) {
  const transform = colorTransform(finish)
  return (r, g, b) => {
    const out = new Uint8ClampedArray(3)
    transform(out, 0, r, g, b)
    return [...out]
  }
}

test('mixer isolates orange, ignores gray, and interpolates cyclic red without a seam', () => {
  assert.ok(unchanged(clean))
  assert.equal(colorTransform(clean), undefined)
  const f = readFinish(clean)
  f.mix[1].saturation = -100
  const desaturate = rgb(f)
  assert.deepEqual(desaturate(200, 100, 0), [100, 100, 100])
  assert.deepEqual(desaturate(210, 0, 0), [210, 0, 0])
  assert.deepEqual(desaturate(0, 95, 198), [0, 95, 198])
  f.mix[0] = { lightness: -50, hue: 100, saturation: 0 }
  const rotate = rgb(f)
  assert.deepEqual(rotate(126, 126, 126), [126, 126, 126])
  assert.deepEqual(rotate(200, 0, 0), [140, 105, 0])
  const a = rotate(204, 1, 0),
    b = rotate(204, 0, 1)
  a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= 3))
  assert.equal(closestBand(hueAngle(235, 0, 9)), 0)
  assert.equal(closestBand(hueAngle(0, 0, 255)), 5)
  assert.ok(unchanged(clean))
})

test('grading weights favor the selected luminance zone and protect endpoints', () => {
  for (const i of [0, 1, 2]) {
    const f = readFinish(clean)
    f.grade[i] = { hue: 240, saturation: 80 }
    const blue = rgb(f)
    assert.deepEqual(blue(0, 0, 0), [0, 0, 0])
    assert.deepEqual(blue(255, 255, 255), [255, 255, 255])
    const shifts = [64, 128, 191].map((n) => {
      const [r, g, b] = blue(n, n, n)
      assert.ok(Math.abs(n - (0.2126 * r + 0.7152 * g + 0.0722 * b)) < 1)
      return b - n
    })
    assert.equal(shifts.indexOf(Math.max(...shifts)), i)
  }
})

test('clarity and sharpening preserve flat regions and increase contrast at edges', () => {
  for (const k of ['clarity', 'sharpness']) {
    const a = new ImageData(9, 5)
    for (let j = 0; j < 45; j++) a.data.set(j % 9 < 4 ? [85, 85, 85, 255] : [135, 135, 135, 255], j * 4)
    details(a, { ...clean, [k]: 100 })
    for (const offset of [0, 36, 144]) {
      assert.equal(a.data[offset], 85)
      assert.equal(a.data[offset + 32], 135)
      assert.ok(a.data[offset + 12] < 85)
      assert.ok(a.data[offset + 16] > 135)
      assert.equal(a.data[offset + 19], 255)
    }
  }
  const a = new ImageData(5, 5)
  a.data.fill(150)
  details(a, { ...clean, vignette: -80 })
  assert.equal(a.data[48], 150)
  assert.ok(a.data[0] < 100)
  assert.equal(a.data[0], a.data[96])
})

test('preview warnings do not modify source pixels or the final render', () => {
  const source = {
    width: 3,
    height: 1,
    data: new Uint8ClampedArray([0, 0, 0, 255, 0, 25, 40, 255, 0, 255, 80, 255]),
  }
  const img = develop(source, empty)
  const original = img.data.slice()
  markClipping(img, { shadows: true, highlights: true })
  assert.deepEqual([...img.data], [40, 95, 255, 255, 0, 25, 40, 255, 255, 35, 55, 255])
  assert.deepEqual(develop(source, empty).data, original)
  assert.deepEqual(source.data, original)
})

test('v3 recipes preserve curves, mixer, grade and effects and reject invalid ranges or arrays', () => {
  const photo = { name: 'demo.CR3', full: { width: 6000, height: 4000 } }
  const finish = readFinish(clean)
  finish.mix[3].saturation = 34
  finish.grade[1] = { hue: 280, saturation: 16 }
  finish.sharpness = 32
  const edit = {
    ...empty,
    finish,
    curves: {
      green: [
        [0, 0],
        [128, 140],
        [255, 255],
      ],
    },
  }
  const text = serialize(photo, edit)
  assert.equal(JSON.parse(text).version, 3)
  assert.deepEqual(parseRecipe(text, photo), edit)
  assert.deepEqual(parseRecipe(serialize(photo, { ...empty, finish }), photo), { ...empty, finish })
  assert.throws(() => parseRecipe(text.replace('"version": 3', '"version": 2'), photo))
  for (const malformed of [
    null,
    {},
    { ...finish, grade: [] },
    { ...finish, mix: [] },
    { ...finish, clarity: 101 },
    { ...finish, sharpness: -2 },
    { ...finish, vignette: 0.5 },
  ]) {
    assert.throws(() => readFinish(malformed))
  }
  finish.mix[2].lightness = '8'
  assert.throws(() => readFinish(finish))
  finish.mix[2].lightness = 0
  finish.grade[0].hue = 360
  assert.throws(() => readFinish(finish))
})

test('R8 half-size crop is sensor-relative before orientation and falls back on odd or invalid margins', () => {
  const crop = { cleft: 168, ctop: 108, cwidth: 6000, cheight: 4000 }
  const m = {
    width: 6022,
    height: 4024,
    flip: 0,
    top_margin: 96,
    left_margin: 154,
    raw_inset_crops: [crop],
  }
  for (const meta of [m, { ...m, flip: 6, width: 4024, height: 6022 }]) {
    assert.deepEqual(halfCrop(meta).raw_inset_crops[0], {
      cleft: 7,
      ctop: 6,
      cwidth: 3000,
      cheight: 2000,
    })
  }
  for (const invalid of [
    { ...m, top_margin: 95 },
    { ...m, left_margin: 178 },
    { ...m, width: 6000 },
    { ...m, raw_inset_crops: [] },
  ]) {
    assert.equal(halfCrop(invalid), undefined)
  }
})

test('partial zoom strips are byte-identical to full renders including rotated crops, blur borders and vignette', () => {
  const frame = {
    width: 341,
    height: 205,
    data: Uint16Array.from({ length: 341 * 205 * 3 }, (_, i) => (i * 40357) % 65536),
  }
  const finish = { ...readFinish(clean), clarity: 46, sharpness: 85, vignette: -36 }
  finish.mix[5].lightness = 10
  finish.grade[1] = { hue: 270, saturation: 12 }
  for (const angle of [0, 1, 2, 3])
    for (const mirror of [true, false]) {
      const edit = {
        ...empty,
        geo: { ...empty.geo, angle, mirror, ratio: '4:5', x: 0.26, y: 0.82 },
        finish,
      }
      const full = develop(frame, edit)
      for (const [x, y] of [
        [0, 0],
        [34, 58],
        [full.width - 64, full.height - 40],
      ]) {
        const part = develop(frame, edit, { x, y, width: 64, height: 40 })
        for (let j = 0; j < 40; j++) {
          const at = ((j + y) * full.width + x) * 4
          assert.deepEqual(part.data.subarray(j * 256, (j + 1) * 256), full.data.subarray(at, at + 256))
        }
      }
    }
})
