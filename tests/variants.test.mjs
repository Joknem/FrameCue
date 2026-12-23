import test from 'node:test'
import assert from 'node:assert/strict'
import { neutral, fields, keys } from '../src/model.ts'
import { variants, defaultsForTray } from '../src/variants.ts'

test('片语从同一份调整生成三档预览，保留未改动的参数', () => {
  const base = Object.freeze({ ...neutral, exposure: 0.27, tint: 7 })
  const choices = variants('让阳光暖一点，保留云层细节', base)
  assert.deepEqual(
    choices.map(({ name, tone }) => [name, tone.warmth, tone.highlights]),
    [
      ['自然', 13, -35],
      ['柔和', 7, -19],
      ['浓郁', 20, -54],
    ],
  )
  for (const { tone } of choices) {
    assert.deepEqual({ ...tone, warmth: 0, highlights: 0 }, base)
  }
})

test('预设和浓郁预览都在调节范围内', () => {
  const base = { ...neutral, warmth: 96, highlights: -95 }
  const choices = variants('偏暖，保留高光', base)
  assert.equal(choices[2].tone.warmth, 100)
  assert.equal(choices[2].tone.highlights, -100)
  for (const { tone } of [...choices, ...defaultsForTray]) {
    for (const k of keys) assert.ok(Math.abs(tone[k]) <= fields[k][1], k)
  }
})

test('无法解析的片语不生成预览，还原只提供原色', () => {
  const base = defaultsForTray[0].tone
  assert.equal(variants('不知道', base), null)
  assert.deepEqual(variants('还原', base), [{ name: '原色', tone: neutral }])
})
