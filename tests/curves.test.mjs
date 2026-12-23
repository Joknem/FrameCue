import test from 'node:test'
import assert from 'node:assert/strict'
import { curveTable, diagonal, movePoint, readCurves } from '../src/curves.ts'
import { develop, resize } from '../src/engine.ts'
import { empty, initial, transition, looks } from '../src/model.ts'
import { serialize, parseRecipe } from '../src/recipe.ts'
import { r8Curve } from '../src/camera.ts'

globalThis.ImageData ??= class {
  constructor(width, height) {
    this.width = width
    this.height = height
    this.data = new Uint8ClampedArray(width * height * 4)
  }
}

const sCurve = [
  [0, 0],
  [64, 48],
  [128, 128],
  [192, 208],
  [255, 255],
]
const lift = [
  [0, 0],
  [128, 180],
  [255, 255],
]
const raw = {
  width: 4,
  height: 4,
  data: new Uint16Array(4 * 4 * 3).fill(5100),
  rendering: { curve: r8Curve, source: 'r8' },
}
const photo = { name: 'demo.CR3', full: raw }

test('smooth curve passes through knots without overshoot including plateaus and reversals', () => {
  const points = [
    [0, 5],
    [4, 5],
    [50, 195],
    [55, 60],
    [240, 247],
    [255, 249],
  ]
  const table = curveTable(points)
  for (const [x, y] of points) assert.equal(table[x], y)
  for (let i = 1; i < points.length; i++) {
    const [x1, y1] = points[i - 1],
      [x2, y2] = points[i]
    for (let x = x1; x <= x2; x++)
      assert.ok(table[x] >= Math.min(y1, y2) && table[x] <= Math.max(y1, y2))
  }
  assert.deepEqual(
    [...curveTable(diagonal)],
    Array.from({ length: 256 }, (_, i) => i),
  )
})

test('point motion locks endpoints, enforces separation, and commits one undo step', () => {
  assert.deepEqual(movePoint(sCurve, 2, -1, 300)[2], [68, 255])
  assert.deepEqual(movePoint(sCurve, 0, 250, 20)[0], [0, 20])
  assert.deepEqual(movePoint(sCurve, 4, 45, 90)[4], [255, 90])
  let state = initial(empty)
  for (const v of [134, 150, 161]) {
    const edit = { ...empty, curves: { rgb: movePoint(sCurve, 2, 125, v) } }
    state = transition(state, { kind: 'preview', edit })
  }
  state = transition(state, { kind: 'commit' })
  assert.deepEqual(state.past, [empty])
  const undone = transition(state, { kind: 'undo' })
  assert.deepEqual(undone.now, empty)
  assert.deepEqual(transition(undone, { kind: 'redo' }).now.curves.rgb[2], [125, 161])
})

test('v1 recipes still render identically, and curves round-trip in v2 only', () => {
  const original = { ...empty, tone: looks[1].settings }
  const previous = JSON.parse(serialize(photo, original))
  assert.equal(previous.version, 1)
  const old = parseRecipe(JSON.stringify(previous), photo)
  const pass = { ...old, curves: { rgb: diagonal, green: diagonal } }
  assert.deepEqual(develop(raw, old).data, develop(raw, pass).data)
  const edit = { ...old, curves: { rgb: sCurve, blue: lift } }
  const text = serialize(photo, edit)
  assert.equal(JSON.parse(text).version, 2)
  assert.deepEqual(parseRecipe(text, photo), edit)
  assert.throws(() => parseRecipe(text.replace('"version": 2', '"version": 1'), photo))
  for (const value of [
    null,
    {},
    [],
    { yellow: lift },
    { rgb: [] },
    {
      rgb: [
        [0, 0],
        [255, 257],
      ],
    },
    {
      red: [
        [0, 0],
        [1, 50],
        [255, 255],
      ],
    },
    {
      green: [
        [0, 0],
        [180, 128],
        [120, 40],
        [255, 255],
      ],
    },
    {
      blue: [
        [0, 0],
        ['128', 45],
        [255, 255],
      ],
    },
    {
      rgb: [
        [1, 0],
        [255, 255],
      ],
    },
  ])
    assert.throws(() => readCurves(value))
})

test('master precedes channel curves, while RAW export and preview use the same table', () => {
  const edit = { ...empty, curves: { red: lift } }
  const full = develop(raw, edit).data,
    base = develop(raw, empty).data
  assert.ok(full[0] > base[0])
  assert.deepEqual([...full.slice(1, 4)], [...base.slice(1, 4)])
  assert.deepEqual(develop(resize(raw, 1), edit).data, full.slice(0, 4))
  assert.equal(raw.data[0], 5100)
  const jpg = { width: 1, height: 1, data: new Uint8ClampedArray([64, 64, 64, 255]) }
  const result = develop(jpg, { ...empty, curves: { rgb: sCurve, red: lift } }).data
  assert.deepEqual([...result], [Math.round(curveTable(lift)[48]), 48, 48, 255])
})
