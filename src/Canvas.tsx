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
import { markClipping, type Warnings } from './detail'
import { closestBand, hueAngle } from './color'
import { develop, resize, paint, histogram, type Frame, type Photo } from './engine'
import { neutral, limit, cropRect, type Edit, type Tone } from './model'

import ZoomLayer from './ZoomLayer'
import Filmstrip, { type Roll } from './Filmstrip'
import { quickImage, type Poster } from './io'
import { rawPattern, type Shot } from './library'

function QuickPreview({ shot, poster }: { shot: Shot; poster?: Poster }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    const req = new AbortController()
    let src = ''
    if (poster) {
      const url = URL.createObjectURL(poster.blob)
      setUrl(url)
      return () => URL.revokeObjectURL(url)
    }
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
  }, [shot, poster])
  const turn = poster?.flip === 6 ? 90 : poster?.flip === 5 ? -90 : poster?.flip === 3 ? 180 : 0
  return (
    <div className={'quick' + (Math.abs(turn) === 90 ? ' quarter-turn' : '')}>
      {url && <img style={{ transform: 'rotate(' + turn + 'deg)' }} src={url} alt="载入预览" />}
    </div>
  )
}

type Props = {
  warnings: Warnings
  pick: ((band: number) => void) | null
  poster?: Poster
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
  poster,
  warnings,
  pick,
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
  const actualSize = 1 / (fit * window.devicePixelRatio)
  const zoomLimit = Math.max(8, Number.isFinite(actualSize) ? actualSize * 1.5 : 8)
  const width = Math.round(bounds.width * fit * zoom),
    height = Math.round(bounds.height * fit * zoom)
  const mx = Math.max(0, (width - rect.w) / 2),
    my = Math.max(0, (height - rect.h) / 2)
  const x = limit(pan.x, -mx, mx),
    y = limit(pan.y, -my, my)
  const pct = Math.round(100 * fit * zoom * window.devicePixelRatio)
  const [hiRes, setHiRes] = useState<{ photo: Photo; frame: Frame }>()
  const [fullError, setFullError] = useState(false)
  useLayoutEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setHiRes(undefined)
    setOpen(false)
    setText('')
  }, [current?.key])
  const interaction = useMemo(() => resize(photo.preview, 864), [photo.preview])
  const src = dragging ? interaction : photo.preview
  const full = zoom > 1 && !dragging && !loading && hiRes?.photo === photo ? hiRes.frame : null
  const view = useMemo(() => {
    const scaleX = bounds.width / Math.max(1, width),
      scaleY = bounds.height / Math.max(1, height)
    const left = Math.max(0, Math.floor((mx - x) * scaleX)),
      top = Math.max(0, Math.floor((my - y) * scaleY))
    return {
      x: left,
      y: top,
      width: Math.min(bounds.width, Math.ceil((mx - x + rect.w) * scaleX)) - left,
      height: Math.min(bounds.height, Math.ceil((my - y + rect.h) * scaleY)) - top,
    }
  }, [bounds, width, height, mx, my, x, y, rect])
  const base = useMemo(() => ({ tone: neutral, geo: edit.geo }), [edit.geo])
  function sampleColor(e: PointerEvent<HTMLDivElement>) {
    if (!pick) return
    // Sample the image entering the mixer. Overlays and existing HSL moves must not change the selected band.
    const pixels = develop(interaction, { ...edit, finish: undefined })
    const rect = e.currentTarget.getBoundingClientRect()
    const px = limit(
      Math.floor(((e.clientX - rect.left) / rect.width) * pixels.width),
      0,
      pixels.width - 1,
    )
    const py = limit(
      Math.floor(((e.clientY - rect.top) / rect.height) * pixels.height),
      0,
      pixels.height - 1,
    )
    const j = 4 * (py * pixels.width + px),
      r = pixels.data[j],
      g = pixels.data[j + 1],
      b = pixels.data[j + 2]
    pick(Math.max(r, g, b) - Math.min(r, g, b) < 5 ? -1 : closestBand(hueAngle(r, g, b)))
  }
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([e]) =>
      setRect({ w: e.contentRect.width, h: e.contentRect.height }),
    )
    observer.observe(stage.current!)
    return () => observer.disconnect()
  }, [])
  useEffect(() => {
    setHiRes(undefined)
    setFullError(false)
    if (zoom <= 1 || dragging || loading) return
    let stopped = false
    const timer = setTimeout(() => {
      void photo
        .original()
        .then((frame) => {
          if (!stopped) setHiRes({ photo, frame })
        })
        .catch(() => {
          if (!stopped) setFullError(true)
        })
    }, 80)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [zoom, dragging, photo, loading])
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => {
      if (!after.current) return
      const img = develop(src, edit)
      if (hist.current) histogram(hist.current, img.data, light)
      if (!camera && (warnings.shadows || warnings.highlights)) markClipping(img, warnings)
      paint(after.current, img)
    })
    return () => cancelAnimationFrame(id)
  }, [src, edit, light, hist, focus, camera, warnings])
  useLayoutEffect(() => {
    if (before.current && compare) paint(before.current, develop(src, base))
  }, [src, base, compare])
  useEffect(() => {
    function wheel(e: WheelEvent) {
      e.preventDefault()
      setZoom((v) => limit(v * Math.exp(-e.deltaY * 0.0025), 1, zoomLimit))
    }
    const el = stage.current!
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [zoomLimit])
  useEffect(() => {
    if (zoom === 1) setPan({ x: 0, y: 0 })
  }, [zoom])
  useEffect(() => {
    if (compare) {
      setCut(50)
      setZoom(1)
    }
  }, [compare])
  const toggleZoom = () => setZoom(zoom > 1 ? 1 : limit(actualSize, 1.01, zoomLimit))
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
          className={'photo' + (pick ? ' picking' : zoom > 1 ? ' pan' : '')}
          style={{ width, height, left: (rect.w - width) / 2 + x, top: (rect.h - height) / 2 + y }}
          onDoubleClick={toggleZoom}
          onPointerDown={(e) => {
            if (pick) {
              sampleColor(e)
              return
            }
            if (zoom > 1) {
              e.currentTarget.setPointerCapture(e.pointerId)
              drag.current = { x: e.clientX - x, y: e.clientY - y }
            }
          }}
          onPointerMove={move}
          onLostPointerCapture={() => (drag.current = null)}
        >
          <canvas className="after" ref={after} aria-label="调色预览" />
          {full && (
            <ZoomLayer frame={full} edit={edit} view={view} warnings={camera ? undefined : warnings} />
          )}
          {compare && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                clipPath: 'inset(0 ' + (100 - cut) + '% 0 0)',
              }}
            >
              <canvas ref={before} className="before" aria-label="调整前" />
              {full && <ZoomLayer frame={full} edit={base} view={view} />}
            </div>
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
        {zoom > 1 && !dragging && !loading && !hiRes && photo.cancelOriginal && (
          <span className="img-tag full-status">
            {fullError ? '全尺寸读取失败 · 缩放重试' : '正在载入全尺寸…'}
          </span>
        )}
        {loading && current && <QuickPreview key={current.key} shot={current} poster={poster} />}
        {!loading && !camera && (pick || warnings.shadows || warnings.highlights) && (
          <span className="img-tag preview-mode">
            {pick ? (
              '单击画面选取颜色 · Esc 取消'
            ) : (
              <>
                {warnings.shadows && <span className="shadow-legend">阴影死黑</span>}
                {warnings.highlights && <span className="highlight-legend">高光溢出</span>}
              </>
            )}
          </span>
        )}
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
            disabled={zoom >= zoomLimit}
            onClick={() => setZoom(Math.min(zoomLimit, zoom * 1.35))}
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
        <Filmstrip
          roll={roll}
          photo={photo}
          tone={edit.tone}
          curves={edit.curves}
          finish={edit.finish}
          setTone={setTone}
        />
      )}
    </section>
  )
}
