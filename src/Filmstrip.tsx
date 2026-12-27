import { usePhotoWindow } from './usePhotoWindow'
import type { Finish } from './color'
import type { Curves } from './curves'
import { memo, useEffect, useRef, useState } from 'react'
import { Star, Flag, CircleX, Layers, Image as Picture, Check, SlidersHorizontal } from 'lucide-react'
import { noPick, type Shot, type Pick } from './library'
import { thumbs, large } from './previews'
import { type Photo, develop, paint } from './engine'
import { type Tone, type Edit, defaults, looks, equal, empty } from './model'
import type { Records } from './records'

export function Rating({ mark, rate }: { mark: Pick; rate: (patch: Partial<Pick>) => void }) {
  return (
    <div className="rating">
      <button
        title="精选 (P)"
        aria-label="精选"
        aria-pressed={mark.flag === 'yes'}
        onClick={() => rate({ flag: mark.flag === 'yes' ? '' : 'yes' })}
      >
        <Flag fill={mark.flag === 'yes' ? 'currentColor' : 'none'} />
      </button>
      {[1, 2, 3, 4, 5].map((stars) => (
        <button
          key={stars}
          title={stars + ' 星'}
          aria-label={stars + ' 星'}
          aria-pressed={stars <= mark.stars}
          onClick={() => rate({ stars: mark.stars === stars ? 0 : stars })}
        >
          <Star fill={stars <= mark.stars ? 'currentColor' : 'none'} />
        </button>
      ))}
      <button
        title="淘汰 (X)"
        aria-label="淘汰"
        aria-pressed={mark.flag === 'no'}
        onClick={() => rate({ flag: mark.flag === 'no' ? '' : 'no' })}
      >
        <CircleX />
      </button>
    </div>
  )
}

export const Preview = memo(function Preview({ shot, big = false }: { shot: Shot; big?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const pool = big ? large : thumbs
  const [url, setUrl] = useState(() => pool.get(shot) ?? thumbs.get(shot))
  const [broken, setBroken] = useState(false)
  useEffect(() => {
    let active = true
    let visible = true
    const fetch = () =>
      pool
        .load(shot, () => active && visible)
        .then((src) => {
          if (active && visible) setUrl(src)
        })
        .catch(() => {
          if (active && visible) setBroken(true)
        })
    if (big) {
      const timer = setTimeout(() => void fetch(), pool.get(shot) ? 0 : 45)
      return () => {
        clearTimeout(timer)
        active = false
      }
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting
        if (!visible) {
          setUrl(undefined)
          return
        }
        void fetch()
      },
      { rootMargin: '180px' },
    )
    observer.observe(ref.current!)
    return () => {
      active = false
      observer.disconnect()
    }
  }, [pool, shot, big])
  return (
    <div className="thumbnail" ref={ref}>
      {url ? (
        <img
          src={url}
          onLoad={(e) =>
            e.currentTarget.classList.toggle(
              'portrait',
              e.currentTarget.naturalHeight > e.currentTarget.naturalWidth,
            )
          }
          decoding="async"
          draggable={false}
          alt=""
          onError={() => {
            setUrl(undefined)
            setBroken(true)
          }}
        />
      ) : broken ? (
        <span>无预览</span>
      ) : (
        <Picture />
      )}
    </div>
  )
})

export function Look({
  geo = defaults,
  photo,
  tone,
  curves,
  finish,
  texture,
  lut,
  selected,
  label,
  apply,
}: {
  photo: Photo
  tone: Tone
  curves?: Curves
  finish?: Finish
  texture?: Edit['texture']
  lut?: Edit['lut']
  geo?: typeof defaults
  selected: boolean
  label: string
  apply: () => void
}) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    paint(ref.current!, develop(photo.thumb, { geo, tone, curves, finish, texture, lut }))
  }, [photo, tone, curves, finish, geo, texture, lut])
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

const Reel = memo(
  function Reel({ shots, records, index, go, mark, changed }: Roll) {
    const tray = useRef<HTMLDivElement>(null)
    const range = usePhotoWindow(tray, shots.length, index, true)
    return (
      <div
        ref={tray}
        className="frames"
        role="group"
        aria-label="照片胶片"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
        }}
      >
        {range.before > 0 && <div aria-hidden style={{ width: range.before, flex: 'none' }} />}
        {shots.slice(range.first, range.last).map((shot, j) => {
          const i = range.first + j
          const entry = records.get(shot.key)
          const m = i === index ? mark : (entry?.mark ?? noPick)
          const edited = i === index ? changed : !!entry?.edit && !equal(entry.edit, empty)
          return (
            <button
              key={shot.key}
              aria-pressed={i === index}
              title={shot.image.relative}
              aria-label={shot.image.name}
              className={'tile ' + (m.flag === 'no' ? 'reject' : '')}
              onClick={(e) => {
                go(i)
                e.currentTarget.blur()
              }}
            >
              <Preview shot={shot} />
              {m.flag === 'yes' && (
                <span className="flag">
                  <Flag fill="currentColor" />
                </span>
              )}
              {edited && (
                <span className="changed-dot">
                  <SlidersHorizontal />
                </span>
              )}
              {!!m.stars && <span className="tile-stars">{'★'.repeat(m.stars)}</span>}
            </button>
          )
        })}
        {range.after > 0 && <div aria-hidden style={{ width: range.after, flex: 'none' }} />}
      </div>
    )
  },
  (a, b) =>
    a.shots === b.shots &&
    a.index === b.index &&
    a.mark === b.mark &&
    a.changed === b.changed &&
    a.locked === b.locked,
)

export default function Filmstrip({
  roll,
  photo,
  edit,
  openStyle,
}: {
  roll: Roll
  photo: Photo
  edit: Edit
  openStyle: (id?: string) => void
}) {
  const film = roll.shots.length > 0
  return (
    <div className="dock">
      {roll.shots.length > 0 && (
        <button
          className="style-toggle"
          title="风格库 (S)"
          disabled={roll.locked}
          onClick={() => openStyle()}
        >
          <Layers />
        </button>
      )}
      {film ? (
        <Reel {...roll} />
      ) : (
        <div className="looks" inert={roll.locked}>
          {looks.map(({ name, settings }, i) => (
            <Look
              key={name}
              photo={photo}
              {...edit}
              tone={settings}
              selected={JSON.stringify(settings) === JSON.stringify(edit.tone)}
              label={name}
              apply={() => openStyle('look-' + i)}
            />
          ))}
        </div>
      )}
    </div>
  )
}
