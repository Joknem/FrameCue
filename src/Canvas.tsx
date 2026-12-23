import {
  useEffect,
  useRef,
  useState,
  useLayoutEffect,
  useMemo,
  type RefObject,
  type PointerEvent,
} from 'react'
import {
  ChevronDown,
  Camera,
  ChevronsLeftRight,
  Maximize,
  Minus,
  Plus,
  Sparkles,
  ArrowUp,
  Scan,
  Minimize,
  Columns2,
  GalleryHorizontalEnd,
} from 'lucide-react'
import { develop, paint, histogram, type Photo } from './engine'
import { neutral, limit, cropRect, type Edit, type Tone } from './model'

import Filmstrip, { type Roll } from './Filmstrip'
import { quickImage } from './io'
import { rawPattern, type Shot } from './library'

function QuickPreview({ shot }: { shot: Shot }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const req = new AbortController()
    let src = ''
    if (!shot.jpeg && rawPattern.test(shot.image.name)) return
    const timer = setTimeout(
      () =>
        void quickImage(shot, req.signal)
          .then(({ blob }) => {
            if (!req.signal.aborted) {
              src = URL.createObjectURL(blob)
              setUrl(src)
            }
          })
          .catch(() => {}),
      55,
    )
    return () => {
      clearTimeout(timer)
      req.abort()
      if (src) URL.revokeObjectURL(src)
    }
  }, [shot])
  return <div className="quick">{url && <img src={url} alt="载入预览" />}</div>
}

type Props = {
  roll: Roll
  camera: boolean
  toggleCamera: () => void
  loading: boolean
  photo: Photo
  edit: Edit
  hist: RefObject<HTMLCanvasElement | null>
  light: boolean
  compare: boolean
  flipCompare: () => void
  focus: boolean
  flipFocus: () => void
  setTone: (tone: Tone) => void
  applyCue: (text: string) => boolean
  dragging: boolean
}
const suggestions = ['提亮暗部，保留高光', '稍微暖一点', '清冷通透', '柔和一点', '黑白，高对比']
export default function Canvas({
  photo,
  roll,
  camera,
  toggleCamera,
  loading,
  edit,
  hist,
  light,
  compare,
  flipCompare,
  focus,
  flipFocus,
  setTone,
  applyCue,
  dragging,
}: Props) {
  const stage = useRef<HTMLDivElement>(null),
    before = useRef<HTMLCanvasElement>(null),
    after = useRef<HTMLCanvasElement>(null)
  const [rect, setRect] = useState({ w: 1, h: 1 })
  const [zoom, setZoom] = useState(1),
    [pan, setPan] = useState({ x: 0, y: 0 })
  const [cut, setCut] = useState(50),
    [open, setOpen] = useState(false),
    [text, setText] = useState('')
  const [styles, setStyles] = useState(true)
  const drag = useRef<{ x: number; y: number } | null>(null)
  const current = roll.shots[roll.index]
  const bounds = useMemo(
    () => cropRect(photo.full.width, photo.full.height, edit.geo),
    [photo, edit.geo],
  )
  const fit = Math.min(rect.w / bounds.width, rect.h / bounds.height)
  const width = Math.round(bounds.width * fit * zoom),
    height = Math.round(bounds.height * fit * zoom)
  const mx = Math.max(0, (width - rect.w) / 2),
    my = Math.max(0, (height - rect.h) / 2)
  const x = limit(pan.x, -mx, mx),
    y = limit(pan.y, -my, my)
  const pct = Math.round(100 * fit * zoom * window.devicePixelRatio)
  const [hiRes, setHiRes] = useState(false)
  useLayoutEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setHiRes(false)
    setOpen(false)
    setText('')
  }, [current?.key])
  const src = hiRes && !dragging ? photo.full : photo.preview
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      setRect({ w: e.contentRect.width, h: e.contentRect.height }),
    )
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    setHiRes(false)
    if (zoom <= 1 || dragging) return
    const timer = setTimeout(() => setHiRes(true), 220)
    return () => clearTimeout(timer)
  }, [zoom, dragging])
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!after.current) return
      const img = develop(src, edit)
      paint(after.current, img)
      if (hist.current) histogram(hist.current, img.data, light)
    })
    return () => cancelAnimationFrame(id)
  }, [src, edit, light, hist, focus])
  useLayoutEffect(() => {
    if (before.current && compare) paint(before.current, develop(src, { tone: neutral, geo: edit.geo }))
  }, [src, edit.geo, compare])
  useEffect(() => {
    function wheel(e: WheelEvent) {
      e.preventDefault()
      setZoom((v) => limit(v * Math.exp(-e.deltaY * 0.0025), 1, 8))
    }
    const el = stage.current!
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  useEffect(() => {
    if (zoom === 1) setPan({ x: 0, y: 0 })
  }, [zoom])
  useEffect(() => {
    if (compare) {
      setCut(50)
      setZoom(1)
    }
  }, [compare])
  const toggleZoom = () => setZoom(zoom > 1 ? 1 : limit(1 / (fit * devicePixelRatio), 1.01, 8))
  const move = (e: PointerEvent) => {
    if (drag.current)
      setPan({
        x: limit(e.clientX - drag.current.x, -mx, mx),
        y: limit(e.clientY - drag.current.y, -my, my),
      })
  }
  const run = (msg: string) => {
    if (applyCue(msg)) {
      setText('')
      setOpen(false)
    }
  }
  useEffect(() => {
    function space(e: KeyboardEvent) {
      if (
        e.code !== 'Space' ||
        e.metaKey ||
        e.ctrlKey ||
        e.repeat ||
        loading ||
        document.querySelector('dialog[open]') ||
        (e.target instanceof HTMLElement &&
          e.target.matches('input, select, summary, button:focus-visible'))
      )
        return
      e.preventDefault()
      toggleZoom()
    }
    window.addEventListener('keydown', space)
    return () => window.removeEventListener('keydown', space)
  })
  return (
    <section className={'studio' + (focus ? ' focus' : '')} aria-label="照片工作区">
      <div className="stage" ref={stage}>
        <div
          className={'photo' + (zoom > 1 ? ' pan' : '')}
          style={{ width, height, left: (rect.w - width) / 2 + x, top: (rect.h - height) / 2 + y }}
          onDoubleClick={toggleZoom}
          onPointerDown={(e) => {
            if (zoom > 1) {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x: e.clientX - x, y: e.clientY - y }
            }
          }}
          onPointerMove={move}
          onLostPointerCapture={() => (drag.current = null)}
        >
          <canvas className="after" ref={after} aria-label="调色预览" />
          {compare && (
            <canvas
              ref={before}
              className="before"
              style={{ clipPath: 'inset(0 ' + (100 - cut) + '% 0 0)' }}
              aria-label="调整前"
            />
          )}
        </div>
        {compare && (
          <>
            <div
              className="compareline"
              style={{
                left: (rect.w - width) / 2 + x + (width * cut) / 100,
                top: Math.max(0, (rect.h - height) / 2),
                height: Math.min(rect.h, height),
              }}
            >
              <span>
                <ChevronsLeftRight size={18} />
              </span>
              <input
                type="range"
                min="0"
                max="100"
                aria-label="对比分界线"
                value={cut}
                onChange={(e) => setCut(+e.target.value)}
                onPointerDown={(e) => {
                  e.preventDefault()
                  e.currentTarget.focus()
                  e.currentTarget.setPointerCapture(e.pointerId)
                }}
                onPointerMove={(e) => {
                  if (e.currentTarget.hasPointerCapture(e.pointerId))
                    setCut(
                      limit(
                        ((e.clientX -
                          stage.current!.getBoundingClientRect().left -
                          (rect.w - width) / 2 -
                          x) /
                          width) *
                          100,
                        0,
                        100,
                      ),
                    )
                }}
              />
            </div>
            <span className="img-tag">调整前</span>
            <span className="img-tag end">调整后</span>
          </>
        )}
        {loading && current && <QuickPreview key={current.key} shot={current} />}
        {camera && (
          <span className="img-tag camera-tag">
            <Camera size={14} /> 相机直出 · JPEG
          </span>
        )}
      </div>
      <div className="tools">
        <div className="zoom">
          <button
            title="缩小"
            aria-label="缩小"
            disabled={zoom <= 1}
            onClick={() => setZoom(Math.max(1, zoom / 1.35))}
          >
            <Minus />
          </button>
          <button className="fit" title="适应窗口 / 100%" onClick={toggleZoom}>
            {zoom === 1 ? (
              <>
                <Scan />
                适应
              </>
            ) : (
              pct + '%'
            )}
          </button>
          <button
            title="放大"
            aria-label="放大"
            disabled={zoom >= 8}
            onClick={() => setZoom(Math.min(8, zoom * 1.35))}
          >
            <Plus />
          </button>
        </div>
        {camera ? (
          <button className="return-edit" onClick={toggleCamera}>
            返回 RAW 编辑 <kbd>J</kbd>
          </button>
        ) : (
          <form
            className="cue"
            inert={loading}
            onSubmit={(e) => {
              e.preventDefault()
              if (text.trim()) run(text)
              else setOpen(!open)
            }}
            onBlur={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
            }}
          >
            <button
              type="button"
              className="stars"
              title="片语 · 本地调色指令"
              aria-label="调色指令"
              onClick={() => setOpen(!open)}
            >
              <Sparkles />
            </button>
            <input
              aria-label="片语调色"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setOpen(false)
              }}
              onFocus={() => {
                if (!text) setOpen(true)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  setOpen(false)
                  e.currentTarget.blur()
                }
              }}
              placeholder="试试「提亮暗部，保留高光」"
              maxLength={100}
            />
            <button aria-label="应用片语" className={'send' + (text ? ' ready' : '')}>
              {text ? <ArrowUp /> : <ChevronDown />}
            </button>
            {open && (
              <div className="suggestions pop">
                <strong>片语 · 本地调色指令</strong>
                {suggestions.map((s) => (
                  <button
                    type="button"
                    key={s}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => run(s)}
                  >
                    {s}
                    <ArrowUp size={14} />
                  </button>
                ))}
              </div>
            )}
          </form>
        )}
        <div className="view-buttons">
          {current?.jpeg && (
            <button
              className="view-camera"
              aria-label="相机直出"
              title="相机直出 (J)"
              aria-pressed={camera}
              disabled={loading}
              onClick={toggleCamera}
            >
              <Camera />
              <span>直出</span>
            </button>
          )}
          {!focus && (
            <button
              className="tray-toggle"
              title="显示或隐藏底栏"
              aria-label="切换底栏"
              aria-pressed={styles}
              onClick={() => setStyles(!styles)}
            >
              <GalleryHorizontalEnd />
            </button>
          )}
          <button
            title="对比 (Y)"
            disabled={camera || loading}
            aria-label="对比"
            aria-pressed={compare}
            onClick={() => {
              setZoom(1)
              flipCompare()
            }}
          >
            <Columns2 />
          </button>
          <button
            title="专注模式 (F)"
            aria-label="切换专注模式"
            aria-pressed={focus}
            onClick={flipFocus}
          >
            {focus ? <Minimize /> : <Maximize />}
          </button>
        </div>
      </div>
      {!focus && styles && (
        <Filmstrip roll={roll} photo={photo} tone={edit.tone} curves={edit.curves} setTone={setTone} />
      )}
    </section>
  )
}
