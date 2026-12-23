import test from 'node:test'
import assert from 'node:assert/strict'
import { organize, webAsset } from '../src/library.ts'
import { autoSave, readRecords, restore, markShot, waitForWrites } from '../src/records.ts'
import { empty, looks } from '../src/model.ts'
import { serialize } from '../src/recipe.ts'

function asset(path, contents = '2025:03:02 11:04:17') {
  const file = new File([contents], path.split('/').at(-1), { lastModified: 123456 })
  return { ...webAsset(file), relative: path }
}
const signal = new AbortController().signal
const memory = new Map()
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: { getItem: (k) => memory.get(k), setItem: (k, v) => memory.set(k, v) },
})

test('RAW and JPEG need a shared directory, unique stem and matching capture time', async () => {
  const input = [
    asset('A/IMG10.CR3'),
    asset('A/img10.jpeg'),
    asset('A/IMG2.JPG'),
    asset('B/IMG2.CR3'),
    asset('A/IMG1.CR3'),
    asset('A/IMG1.JPG', '2025:03:02 11:04:18'),
    asset('A/video.mp4'),
  ]
  const shots = await organize(input)
  assert.equal(shots.length, 5)
  assert.equal(shots.filter((s) => s.jpeg).length, 1)
  assert.equal(shots.find((s) => s.jpeg).jpeg.name, 'img10.jpeg')
  assert.equal(shots[2].image.name, 'IMG2.JPG')
  for (const group of [
    [asset('a.cr3', ''), asset('a.jpg', '')],
    [asset('a.cr3'), asset('a.jpeg'), asset('a.jpg')],
  ]) {
    assert.equal((await organize(group)).length, group.length)
  }
  await assert.rejects(organize(input, AbortSignal.abort()))
})
test('autosave restores a single shot, along with its rating, after reopening', async () => {
  const shots = await organize([asset('a/p.cr3'), asset('b/p.cr3')])
  const photo = { name: 'p.cr3', full: { width: 6000, height: 4000 } }
  const edit = { ...empty, tone: looks[3].settings }
  const mark = { stars: 4, flag: 'yes' }
  const entries = await readRecords(shots, signal)
  assert.equal(memory.size, 0)
  autoSave(shots[0], entries.get(shots[0].key), photo, edit, mark, () => {})
  const loaded = await readRecords(shots, signal)
  assert.deepEqual(restore(loaded.get(shots[0].key), photo), edit)
  assert.deepEqual(loaded.get(shots[0].key).mark, mark)
  assert.deepEqual(restore(loaded.get(shots[1].key), photo), empty)
})
test('companion records are portable, invalid or mismatched ones remain untouched', async () => {
  const photo = { name: 'x.CR3', full: { width: 4000, height: 6000 } }
  const edit = { ...empty, tone: looks[4].settings }
  const file = asset('folder/x.CR3')
  const mark = { stars: 5, flag: 'no' }
  const record = serialize(photo, edit, { mark, bytes: file.size, updated: 1 })
  for (const text of [
    record,
    record.replace('"width": 4000', '"width": 111'),
    '{}',
    'x'.repeat(66000),
  ]) {
    const shots = await organize([file, asset('folder/x.CR3.framecue.json', text)])
    const entry = (await readRecords(shots, signal)).get(shots[0].key)
    assert.deepEqual(restore(entry, photo), text === record ? edit : empty)
    assert.equal(!!entry.blocked, text !== record)
    if (text === record) assert.deepEqual(entry.mark, mark)
  }
})

test('curve preview reads old local edits without replacing the v0.2 copy', async () => {
  const [shot] = await organize([asset('trial/demo.cr3')])
  const photo = { name: 'demo.cr3', full: { width: 6000, height: 4000 } }
  const original = { ...empty, tone: looks[2].settings }
  const legacyKey = 'framecue.v2.' + shot.key
  const legacy = serialize(photo, original)
  memory.set(legacyKey, legacy)
  const entry = (await readRecords([shot], signal)).get(shot.key)
  assert.deepEqual(restore(entry, photo), original)
  const trial = {
    ...original,
    curves: {
      rgb: [
        [0, 0],
        [140, 150],
        [255, 255],
      ],
    },
  }
  autoSave(shot, entry, photo, trial, entry.mark, () => {})
  assert.equal(memory.get(legacyKey), legacy)
  const restored = (await readRecords([shot], signal)).get(shot.key)
  assert.deepEqual(restore(restored, photo), trial)
})

test('rapid ratings merge while metadata loads and preserve existing edits', async () => {
  const [shot] = await organize([asset('ratings/portrait.CR3')])
  const src = { name: 'portrait.CR3', full: { width: 4000, height: 6000 } }
  const before = { ...empty, tone: looks[3].settings }
  const entry = (await readRecords([shot], signal)).get(shot.key)
  autoSave(shot, entry, src, before, { flag: '', stars: 1 }, () => {})
  const pending = (await readRecords([shot], signal)).get(shot.key)
  let calls = 0
  const get = async () => {
    calls++
    return src
  }
  for (const stars of [2, 3, 5]) markShot(shot, pending, { flag: 'yes', stars }, get, () => {})
  assert.equal(pending.mark.stars, 5)
  await waitForWrites()
  const saved = (await readRecords([shot], signal)).get(shot.key)
  assert.equal(calls, 1)
  assert.deepEqual(saved.mark, { flag: 'yes', stars: 5 })
  assert.deepEqual(restore(saved, src), before)
})
test('metadata failure does not overwrite existing edits and can be retried', async () => {
  const [shot] = await organize([asset('ratings/offline.jpg')])
  const entry = (await readRecords([shot], signal)).get(shot.key)
  let message
  const notify = (text) => {
    message = text
  }
  const mark = { flag: 'yes', stars: 5 }
  markShot(
    shot,
    entry,
    mark,
    async () => {
      throw Error()
    },
    notify,
  )
  await waitForWrites()
  assert.ok(message.includes('失败'))
  assert.equal(entry.text, undefined)
  markShot(
    shot,
    entry,
    mark,
    async () => ({ name: 'offline.jpg', full: { width: 3, height: 2 } }),
    notify,
  )
  await waitForWrites()
  assert.deepEqual(JSON.parse(entry.text).mark, mark)
})
