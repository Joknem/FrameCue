import { usePhotoWindow } from './usePhotoWindow'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  Check,
  Columns2,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ArrowDownWideNarrow,
  Flag,
  Folder,
  Grid2X2,
  Grid3X3,
  Image,
  Layers,
  LayoutGrid,
  Search,
  SlidersHorizontal,
  Star,
  Filter,
  X,
  CircleX,
} from 'lucide-react'
import { Preview, Rating } from './Filmstrip'
import { type Shot, type Pick, noPick, readCaptureDates } from './library'
import { empty, equal, limit } from './model'
import type { Records } from './records'
import { preload } from './previews'

type View = 'grid' | 'one' | 'two'
type Props = {
  shots: Shot[]
  records: Records
  current?: Shot
  visible: boolean
  brand: ReactNode
  controls: ReactNode
  windows: boolean
  open: () => void
  edit: (list: Shot[], index: number) => void
  rate: (shot: Shot, patch: Partial<Pick>) => void
  revision: number
}
const modes = [
  ['grid', '网格', LayoutGrid],
  ['one', '快速预览', Image],
  ['two', '并排对比', Columns2],
] as const
const filters = [
  ['全部', Grid2X2],
  ['精选', Flag],
  ['已编辑', SlidersHorizontal],
  ['未评级', Star],
] as const

function Loupe({ shot }: { shot: Shot }) {
  const [zoom, setZoom] = useState(false)
  const [center, setCenter] = useState('50% 50%')
  return (
    <div
      className={'loupe' + (zoom ? ' enlarged' : '')}
      onMouseMove={(e) => {
        if (!zoom) return
        const r = e.currentTarget.getBoundingClientRect()
        setCenter(
          ((e.clientX - r.left) / r.width) * 100 + '% ' + ((e.clientY - r.top) / r.height) * 100 + '%',
        )
      }}
      onDoubleClick={() => setZoom(!zoom)}
      style={{ '--origin': center } as React.CSSProperties}
    >
      <Preview shot={shot} big />
    </div>
  )
}
export default function Gallery({
  shots,
  records,
  current,
  visible,
  brand,
  controls,
  windows,
  edit,
  open,
  rate,
  revision,
}: Props) {
  const [mode, setMode] = useState<View>('grid')
  const [filter, setFilter] = useState(0),
    [kind, setKind] = useState('全部格式'),
    [sort, setSort] = useState(() => (shots.some((s) => s.datePending) ? '文件名' : '拍摄时间'))
  const [sorting, setSorting] = useState(false)
  useEffect(() => {
    if (!sorting) return
    const ctrl = new AbortController()
    readCaptureDates(shots, ctrl.signal)
      .then(() => {
        if (!ctrl.signal.aborted) {
          setSorting(false)
          setSort('拍摄时间')
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setSorting(false)
      })
    return () => ctrl.abort()
  }, [shots, sorting])
  const [query, setQuery] = useState(''),
    [search, setSearch] = useState(false)
  const [scale, setScale] = useState(5)
  const [selected, select] = useState<Shot[]>([shots[0]])
  const [pinned, pin] = useState<Shot>()
  const viewport = useRef<HTMLDivElement>(null),
    anchor = useRef(shots[0])
  const mark = (s: Shot) => records.get(s.key)?.mark ?? noPick
  const changed = (s: Shot) => !equal(records.get(s.key)?.edit ?? empty, empty)
  const list = useMemo(() => {
    const result = shots.filter((s) => {
      if (query && !s.image.relative.toLowerCase().includes(query.trim().toLowerCase())) return false
      const m = mark(s)
      if (
        (filter === 1 && m.flag !== 'yes') ||
        (filter === 2 && !changed(s)) ||
        (filter === 3 && m.stars)
      )
        return false
      if (kind === '已淘汰') return m.flag === 'no'
      if (kind === '未淘汰') return m.flag !== 'no'
      if (kind === 'RAW + JPG') return !!s.jpeg
      if (kind === '4 星以上') return m.stars >= 4
      return true
    })
    if (sort === '星级') result.sort((a, b) => mark(b).stars - mark(a).stars)
    if (sort === '拍摄时间')
      result.sort(
        (a, b) =>
          (a.captured ?? '9999').localeCompare(b.captured ?? '9999') ||
          (!a.captured && !b.captured ? a.image.modified - b.image.modified : 0),
      )
    return result
  }, [shots, query, filter, sort, kind, revision, visible])
  const visibleSet = useMemo(() => new Set(list), [list])
  const chosen = useMemo(() => selected.filter((s) => visibleSet.has(s)), [selected, visibleSet])
  const active = chosen.at(-1) ?? list[0]
  const index = useMemo(() => list.indexOf(active), [list, active])
  const set = useMemo(() => new Set(chosen.length ? chosen : active ? [active] : []), [chosen, active])
  const pair = pinned && visibleSet.has(pinned) && pinned !== active ? pinned : list[index === 0 ? 1 : 0]
  const view = mode === 'two' && list.length < 2 ? 'one' : mode
  const grid = view === 'grid'
  function choose(s: Shot) {
    if (!s) return
    anchor.current = s
    select([s])
  }
  function switchMode(next: View) {
    if (next === 'two') {
      if (list.length < 2) return
      if (chosen.length >= 2) pin(chosen.at(-2))
      else {
        pin(active)
        choose(list[index + 1] ?? list[index - 1])
      }
    }
    setMode(next)
  }
  function move(delta: number) {
    let i = index + delta
    if (view === 'two' && list[i] === pair) i += Math.sign(delta)
    if (list[i]) choose(list[i])
  }
  function start(s = active) {
    if (s) edit(list, list.indexOf(s))
  }
  function rateSelection(patch: Partial<Pick>) {
    for (const s of set) rate(s, patch)
  }
  useLayoutEffect(() => {
    if (visible && current && visibleSet.has(current)) {
      choose(current)
      setMode('grid')
    }
  }, [visible, current])
  const range = usePhotoWindow(viewport, visible && grid ? list.length : 0, index, false, scale)
  useEffect(() => {
    if (visible && !grid && active) return preload(list, index)
  }, [visible, list, index, grid])
  useEffect(() => {
    if (!visible) return
    const key = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase()
      if (e.isComposing) return
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
        if (k === 'escape') {
          e.target.blur()
          setSearch(false)
          setQuery('')
        }
        return
      }
      if (k === 'escape') {
        if (!grid) setMode('grid')
        else if (search) {
          setSearch(false)
          setQuery('')
        } else choose(active)
        return
      }
      if (e.ctrlKey || e.metaKey) {
        if (k === 'a' && grid) {
          e.preventDefault()
          select(list)
        }
        return
      }
      if (!active) return
      const columns = viewport.current
        ? getComputedStyle(viewport.current).gridTemplateColumns.split(' ').length
        : 1
      if (
        (k === ' ' || k === 'enter') &&
        e.target instanceof HTMLButtonElement &&
        e.target.matches(':focus-visible') &&
        !e.target.classList.contains('shot')
      )
        return
      if (k === 'arrowleft') move(-1)
      else if (k === 'arrowright') move(1)
      else if (k === 'arrowup') move(-columns)
      else if (k === 'arrowdown') move(columns)
      else if (k === 'enter') start()
      else if (k === ' ' && !e.repeat) switchMode(grid ? 'one' : 'grid')
      else if (k === 'g') switchMode('grid')
      else if (k === 'c' && !e.repeat) switchMode(view === 'two' ? 'grid' : 'two')
      else if (/^[0-5]$/.test(k)) rateSelection({ stars: Number(k) })
      else if ((k === 'p' || k === 'x') && !e.repeat) {
        const flag = k === 'p' ? 'yes' : 'no'
        rateSelection({ flag: mark(active).flag === flag ? '' : flag })
      } else return
      e.preventDefault()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const wheelTime = useRef(0)
  if (!visible) return null
  const folder = shots[0].image.relative.split('/').slice(0, -1)[0] ?? '图库'
  return (
    <section className="gallery">
      <header className={'topbar' + (windows ? ' windows' : '')} data-tauri-drag-region>
        {brand}
        <button className="folder-title" onClick={open} title="打开其他文件夹">
          <Folder />
          <b>{folder}</b>
          <ChevronDown />
        </button>
        <div className="head-side right">
          <button
            aria-label="搜索照片"
            aria-pressed={search}
            onClick={() => {
              setSearch(!search)
              setQuery('')
            }}
          >
            <Search />
          </button>
          <i className="divider" />
          <button
            disabled={list.length < 2}
            title="并排对比 (C)"
            aria-pressed={view === 'two'}
            onClick={() => switchMode(view === 'two' ? 'grid' : 'two')}
          >
            <Columns2 />
            <span>对比</span>
          </button>
          <button disabled={!active} className="primary" onClick={() => start()}>
            编辑
            <ChevronRight />
          </button>
        </div>
        {controls}
      </header>
      <div className="filterbar">
        {search ? (
          <div className="searchbox">
            <Search size={16} />
            <input
              autoFocus
              placeholder="搜索文件名"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <button
              aria-label="关闭搜索"
              onClick={() => {
                setSearch(false)
                setQuery('')
              }}
            >
              <X />
            </button>
          </div>
        ) : (
          <div className="switch filters" style={{ '--index': filter } as React.CSSProperties}>
            {filters.map(([label, Icon], i) => (
              <button key={label} aria-pressed={filter === i} onClick={() => setFilter(i)}>
                {Icon && <Icon />}
                {label}
              </button>
            ))}
          </div>
        )}
        <div className="menus">
          <label>
            <Filter size={16} />
            {kind === '全部格式' ? '筛选' : kind}
            <ChevronDown size={13} />
            <select
              aria-label="筛选"
              value={kind}
              onChange={(e) => {
                setKind(e.target.value)
                e.target.blur()
              }}
            >
              {['全部格式', 'RAW + JPG', '4 星以上', '未淘汰', '已淘汰'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
          <label>
            <ArrowDownWideNarrow size={17} />
            {sorting ? '读取拍摄时间…' : sort}
            <ChevronDown size={13} />
            <select
              aria-label="排序"
              value={sorting ? '拍摄时间' : sort}
              onChange={(e) => {
                const lazy = e.target.value === '拍摄时间' && shots.some((s) => s.datePending)
                setSorting(lazy)
                if (!lazy) setSort(e.target.value)
                e.target.blur()
              }}
            >
              {['拍摄时间', '文件名', '星级'].map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {!active ? (
        <div className="empty-grid">
          没有符合条件的照片
          <button
            className="soft"
            onClick={() => {
              setFilter(0)
              setKind('全部格式')
              setQuery('')
            }}
          >
            清除筛选
          </button>
        </div>
      ) : grid ? (
        <div className="contact" ref={viewport} style={{ '--cols': scale } as React.CSSProperties}>
          {range.before > 0 && (
            <div aria-hidden style={{ height: range.before, gridColumn: '1 / -1' }} />
          )}
          {list.slice(range.first, range.last).map((s, j) => {
            const i = range.first + j
            const m = mark(s)
            return (
              <article
                key={s.key}
                className={
                  'card' +
                  (active === s ? ' active-shot' : '') +
                  (set.has(s) ? ' selected' : '') +
                  (m.flag === 'no' ? ' rejected' : '')
                }
              >
                <button
                  className="shot"
                  aria-label={s.image.name}
                  aria-pressed={set.has(s)}
                  title={s.image.relative}
                  onClick={(e) => {
                    e.currentTarget.blur()
                    if (e.shiftKey) {
                      const from = Math.max(0, list.indexOf(anchor.current))
                      select(from <= i ? list.slice(from, i + 1) : list.slice(i, from + 1).reverse())
                    } else if (e.ctrlKey || e.metaKey) {
                      select(set.has(s) ? chosen.filter((v) => v !== s) : [...set, s])
                      anchor.current = s
                    } else choose(s)
                  }}
                  onDoubleClick={() => start(s)}
                >
                  <Preview shot={s} />
                  {set.has(s) && (
                    <span className="checked">
                      <Check />
                    </span>
                  )}
                  {s.jpeg && (
                    <span className="pair">
                      <Layers />
                    </span>
                  )}
                  {changed(s) && (
                    <span className="adjusted">
                      <SlidersHorizontal />
                    </span>
                  )}
                </button>
                <button
                  className="flag"
                  aria-label={'精选 ' + s.image.name}
                  aria-pressed={m.flag === 'yes'}
                  data-mark={m.flag}
                  onClick={() => rate(s, { flag: m.flag === 'yes' ? '' : 'yes' })}
                >
                  {m.flag === 'no' ? <CircleX /> : <Flag fill={m.flag ? 'currentColor' : 'none'} />}
                </button>
                <div className="meta">
                  <span>{s.image.name}</span>
                  <div className="stars" data-empty={!m.stars}>
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        aria-label={n + ' 星'}
                        aria-pressed={n <= m.stars}
                        onClick={() => rate(s, { stars: n === m.stars ? 0 : n })}
                      >
                        <Star fill={n <= m.stars ? 'currentColor' : 'none'} />
                      </button>
                    ))}
                  </div>
                </div>
              </article>
            )
          })}
          {range.after > 0 && <div aria-hidden style={{ height: range.after, gridColumn: '1 / -1' }} />}
        </div>
      ) : (
        <div
          className="proof"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > 3 && performance.now() - wheelTime.current > 110) {
              move(Math.sign(e.deltaY))
              wheelTime.current = performance.now()
            }
          }}
        >
          <button aria-label="上一张" disabled={!index} onClick={() => move(-1)}>
            <ChevronLeft />
          </button>
          {(view === 'two' ? [pair, active] : [active]).map((s) => (
            <div className="proof-cell" key={s.key}>
              <Loupe shot={s} />
              <div className="proof-caption">
                <b>{s.image.name}</b>
                <Rating mark={mark(s)} rate={(patch) => rate(s, patch)} />
              </div>
            </div>
          ))}
          <button aria-label="下一张" disabled={index === list.length - 1} onClick={() => move(1)}>
            <ChevronRight />
          </button>
        </div>
      )}
      <footer className="library-foot">
        <div>
          {list.length} 张照片
          <i className="divider" />
          {grid ? '已选 ' + set.size + ' 张' : index + 1 + ' / ' + list.length}
        </div>
        <div
          className="switch"
          style={{ '--index': modes.findIndex(([id]) => view === id) } as React.CSSProperties}
        >
          {modes.map(([id, label, Icon]) => (
            <button
              key={id}
              disabled={!active || (id === 'two' && list.length < 2)}
              aria-pressed={view === id}
              title={label}
              aria-label={label}
              onClick={() => switchMode(id)}
            >
              <Icon />
            </button>
          ))}
        </div>
        {grid ? (
          <div className="size">
            <Grid3X3 size={16} />
            <input
              type="range"
              aria-label="缩略图大小"
              value={11 - scale}
              min="3"
              max="9"
              onChange={(e) => setScale(limit(11 - Number(e.target.value), 2, 8))}
              onPointerUp={(e) => e.currentTarget.blur()}
            />
            <Grid2X2 size={18} />
          </div>
        ) : (
          <button onClick={() => setMode('grid')}>返回网格</button>
        )}
      </footer>
    </section>
  )
}
