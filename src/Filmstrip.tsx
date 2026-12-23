import type { Finish } from './color'
import type { Curves } from './curves'
import { useEffect, useRef, useState } from 'react'
import {
  Star,
  Flag,
  XCircle,
  ChevronLeft,
  ChevronRight,
  Image as Picture,
  Check,
  Layers,
  SlidersHorizontal,
  Folder,
  GalleryHorizontalEnd,
} from 'lucide-react'
import { noPick, rawPattern, type Shot, type Pick } from './library'
import { quickImage } from './io'
import { type Photo, develop, paint } from './engine'
import { type Tone, defaults, looks, equal, empty } from './model'
import type { Records } from './records'

// Limit the number of simultaneous full JPEG decodes even on fast scrolling.
const thumbnails = new WeakMap<Shot, string>()
const waiting: (() => void)[] = []
let active = 0
async function thumbnail(shot: Shot, signal: AbortSignal) {
  if (thumbnails.has(shot)) return thumbnails.get(shot)!
  if (active >= 3) await new Promise<void>((resolve) => waiting.push(resolve))
  else active++
  try {
    signal.throwIfAborted()
    const { blob, flip } = await quickImage(shot, signal)
    signal.throwIfAborted()
    const bmp = await createImageBitmap(blob, { resizeWidth: 192, resizeQuality: 'medium' })
    const canvas = document.createElement('canvas')
    try {
      const ratio = Math.min(192 / bmp.width, 192 / bmp.height)
      const w = Math.max(1, Math.round(bmp.width * ratio)),
        h = Math.max(1, Math.round(bmp.height * ratio))
      canvas.width = flip & 4 ? h : w
      canvas.height = flip & 4 ? w : h
      const ctx = canvas.getContext('2d')!
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate(flip === 6 ? Math.PI / 2 : flip === 5 ? -Math.PI / 2 : flip === 3 ? Math.PI : 0)
      ctx.drawImage(bmp, -w / 2, -h / 2, w, h)
    } finally {
      bmp.close()
    }
    const url = canvas.toDataURL('image/jpeg', 0.83)
    thumbnails.set(shot, url)
    return url
  } finally {
    const next = waiting.shift()
    if (next) next()
    else active--
  }
}

function Tile({
  preview,
  shot,
  current,
  mark,
  changed,
  open,
}: {
  preview?: Photo
  shot: Shot
  current: boolean
  mark: Pick
  changed: boolean
  open: () => void
}) {
  const [url, setUrl] = useState(() => thumbnails.get(shot))
  const ref = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (url) return
    if (current && !shot.jpeg && rawPattern.test(shot.image.name)) {
      if (!preview || preview.id !== shot.key) return
      const canvas = document.createElement('canvas')
      paint(canvas, develop(preview.thumb, empty))
      const src = canvas.toDataURL('image/jpeg', 0.83)
      thumbnails.set(shot, src)
      setUrl(src)
      return
    }
    let request: AbortController | undefined
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) {
          request?.abort()
          request = undefined
          return
        }
        if (request) return
        const job = (request = new AbortController())
        thumbnail(shot, job.signal)
          .then((src) => {
            if (!job.signal.aborted) setUrl(src)
          })
          .catch(() => {})
      },
      { root: ref.current!.parentElement, rootMargin: '0px 180px' },
    )
    observer.observe(ref.current!)
    return () => {
      request?.abort()
      observer.disconnect()
    }
  }, [shot, url, current, preview])
  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [current])
  return (
    <button
      ref={ref}
      className={'tile ' + (mark.flag === 'no' ? 'reject' : '')}
      aria-label={shot.image.name}
      aria-pressed={current}
      title={shot.image.relative}
      onClick={open}
    >
      {url ? <img src={url} alt="" draggable={false} /> : <Picture />}
      {shot.jpeg ? (
        <span className="pair">
          <Layers />
        </span>
      ) : rawPattern.test(shot.image.name) ? (
        <small className="pair">R</small>
      ) : null}
      {mark.flag && (
        <span className="flag">{mark.flag === 'yes' ? <Flag fill="currentColor" /> : <XCircle />}</span>
      )}
      {changed && (
        <span className="changed-dot">
          <SlidersHorizontal />
        </span>
      )}
      {!!mark.stars && <span className="tile-stars">{'★'.repeat(mark.stars)}</span>}
    </button>
  )
}

export function Look({
  geo = defaults,
  photo,
  tone,
  curves,
  finish,
  selected,
  label,
  apply,
}: {
  photo: Photo
  tone: Tone
  curves?: Curves
  finish?: Finish
  geo?: typeof defaults
  selected: boolean
  label: string
  apply: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    paint(ref.current!, develop(photo.thumb, { geo, tone, curves, finish }))
  }, [photo, tone, curves, finish, geo])
  return (
    <button aria-pressed={selected} onClick={apply}>
      <canvas ref={ref} aria-hidden />
      {selected && (
        <i>
          <Check />
        </i>
      )}
      <span>{label}</span>
    </button>
  )
}

export type Roll = {
  shots: Shot[]
  records: Records
  index: number
  go: (i: number) => void
  mark: Pick
  rate: (patch: Partial<Pick>) => void
  locked: boolean
  changed: boolean
}
export default function Filmstrip({
  roll,
  photo,
  tone,
  curves,
  finish,
  setTone,
}: {
  roll: Roll
  photo: Photo
  tone: Tone
  curves?: Curves
  finish?: Finish
  setTone: (tone: Tone) => void
}) {
  const { shots, index, go, mark, records, rate, locked } = roll
  const [presets, setPresets] = useState(false)
  const tray = useRef<HTMLDivElement>(null)
  const film = !!shots.length && !presets
  const current = shots[index]
  const dir = current?.image.relative
    .slice(0, -current.image.name.length)
    .split('/')
    .filter(Boolean)
    .pop()
  useEffect(() => {
    setPresets(false)
  }, [shots])
  function scroll(dir: number) {
    tray.current?.scrollBy({ left: dir * tray.current.clientWidth * 0.75, behavior: 'smooth' })
  }
  return (
    <div className="dock glass">
      {!!shots.length && (
        <div className="roll-tools">
          <div className="roll-tabs switch">
            <button aria-pressed={film} onClick={() => setPresets(false)}>
              <GalleryHorizontalEnd />
              胶片
            </button>
            <button aria-pressed={!film} onClick={() => setPresets(true)}>
              <Layers />
              风格
            </button>
          </div>
          <div className="roll-count">
            {dir && (
              <>
                <Folder />
                <span>{dir}</span>
              </>
            )}
            <b>
              {index + 1} / {shots.length}
            </b>
          </div>
          <div className="rating">
            {[1, 2, 3, 4, 5].map((stars) => (
              <button
                key={stars}
                title={stars + ' 星'}
                aria-label={stars + ' 星'}
                disabled={locked}
                aria-pressed={stars <= mark.stars}
                onClick={() => rate({ stars: stars === mark.stars ? 0 : stars })}
              >
                <Star fill={stars <= mark.stars ? 'currentColor' : 'none'} />
              </button>
            ))}
            <i className="divider" />
            <button
              title="精选 (P)"
              aria-label="精选"
              disabled={locked}
              aria-pressed={mark.flag === 'yes'}
              onClick={() => rate({ flag: mark.flag === 'yes' ? '' : 'yes' })}
            >
              <Flag />
            </button>
            <button
              title="淘汰 (X) · 保留原片"
              aria-label="淘汰"
              disabled={locked}
              aria-pressed={mark.flag === 'no'}
              onClick={() => rate({ flag: mark.flag === 'no' ? '' : 'no' })}
            >
              <XCircle />
            </button>
          </div>
        </div>
      )}
      <div className={'strip' + (film ? ' film' : '')}>
        <button aria-label="向左滚动" className="nudge" onClick={() => scroll(-1)}>
          <ChevronLeft />
        </button>
        <div
          ref={tray}
          key={film ? 'roll' : 'looks'}
          className={film ? 'frames' : 'looks'}
          role="group"
          aria-label={film ? '照片胶片' : '风格'}
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
          }}
        >
          {film
            ? shots.map((shot, i) => {
                const record = records.get(shot.key)
                return (
                  <Tile
                    shot={shot}
                    preview={index === i ? photo : undefined}
                    key={shot.key}
                    current={index === i}
                    mark={i === index ? mark : (record?.mark ?? noPick)}
                    changed={
                      i === index && !locked
                        ? roll.changed
                        : !!record?.edit && !equal(record.edit, empty)
                    }
                    open={() => go(i)}
                  />
                )
              })
            : looks.map(({ name, settings }) => (
                <Look
                  key={name}
                  photo={photo}
                  tone={settings}
                  curves={curves}
                  finish={finish}
                  selected={JSON.stringify(settings) === JSON.stringify(tone)}
                  label={name}
                  apply={() => setTone(settings)}
                />
              ))}
        </div>
        <button aria-label="向右滚动" className="nudge" onClick={() => scroll(1)}>
          <ChevronRight />
        </button>
      </div>
    </div>
  )
}
