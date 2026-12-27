import {
  useEffect,
  useRef,
  useState,
  useLayoutEffect,
  useMemo,
  type RefObject,
  type PointerEvent,
} from 'react'
import { Layers, Camera, ChevronsLeftRight, Maximize, Minus, Plus, Scan, Minimize } from 'lucide-react'
import { type Warnings } from './detail'
import { closestBand, hueAngle } from './color'
import { develop, resize, paint, type Frame, type Photo } from './engine'
import { neutral, limit, cropRect, type Edit } from './model'

import { useRender } from './useRender'
import ZoomLayer from './ZoomLayer'
import Filmstrip, { Rating, type Roll } from './Filmstrip'
import { type Poster } from './io'
import { rawPattern, type Shot } from './library'
import { thumbs, large } from './previews'

export function QuickPreview({ shot, poster }: { shot: Shot; poster?: Poster }) {
  const [fallback, setFallback] = useState(() => large.get(shot) ?? thumbs.get(shot))
  const [embedded, setEmbedded] = useState<string>()
  const url = embedded ?? fallback
  useEffect(() => {
    if (poster && !large.get(shot)) {
      const src = URL.createObjectURL(poster.blob)
      setEmbedded(src)
      return () => URL.revokeObjectURL(src)
    }
    setEmbedded(undefined)
    if (!shot.jpeg && rawPattern.test(shot.image.name)) return
    let active = true
    const timer = setTimeout(
      () =>
        void large
          .load(shot, () => active)
          .then((url) => {
            if (active) setFallback(url)
          })
          .catch(() => {}),
      large.get(shot) ? 0 : 42,
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [shot, poster])
  const turn = !embedded
    ? 0
    : poster?.flip === 6
      ? 90
      : poster?.flip === 5
        ? -90
        : poster?.flip === 3
          ? 180
          : 0
  return (
    <div className={'quick' + (Math.abs(turn) === 90 ? ' quarter-turn' : '')}>
      {url && <img style={{ transform: 'rotate(' + turn + 'deg)' }} src={url} alt="载入预览" />}
    </div>
  )
}

type Props = {
  rgb: boolean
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
  film: boolean
  toggleFilm: () => void
  focus: boolean
  flipFocus: () => void
  openStyle: (id?: string) => void
  base: Edit
  styleDock?: (node: HTMLDivElement | null) => void
  dragging: boolean
}
export default function Canvas({
  rgb,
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
  film,
  toggleFilm,
  focus,
  flipFocus,
  base: baseline,
  openStyle,
  styleDock,
  dragging,
}: Props) {
  const stage = useRef<HTMLDivElement>(null),
    before = useRef<HTMLCanvasElement>(null),
    after = useRef<HTMLCanvasElement>(null)
  const [rect, setRect] = useState({ w: 1, h: 1 })
  const [scale, setScale] = useState<number | null>(null),
    [pan, setPan] = useState({ x: 0, y: 0 })
  const [cut, setCut] = useState(50)

  const drag = useRef<{ x: number; y: number } | null>(null)
  const current = roll.shots[roll.index]
  const bounds = useMemo(
    () => cropRect(photo.full.width, photo.full.height, edit.geo),
    [photo, edit.geo],
  )
  const fit = Math.min(rect.w / bounds.width, rect.h / bounds.height)
  const zoom = scale === null ? 1 : Math.max(1.001, scale / fit)
  const setZoom = (value: number | ((z: number) => number)) => {
    const z = typeof value === 'number' ? value : value(zoom)
    setScale(z <= 1 ? null : z * fit)
  }
  const actualSize = 1 / (fit * window.devicePixelRatio)
  const zoomLimit = Math.max(8, Number.isFinite(actualSize) ? actualSize * 1.5 : 8)
  const factor = fit * zoom
  const width = zoom === 1 ? bounds.width * factor : Math.round(bounds.width * factor),
    height = zoom === 1 ? bounds.height * factor : Math.round(bounds.height * factor)
  const mx = Math.max(0, (width - rect.w) / 2),
    my = Math.max(0, (height - rect.h) / 2)
  const x = limit(pan.x, -mx, mx),
    y = limit(pan.y, -my, my)
  const pct = Math.round(100 * fit * zoom * window.devicePixelRatio)
  // React keeps the previous state tree alive. Don't put a full sensor buffer in it.
  const original = useRef<Frame | undefined>(undefined)
  const [hiRes, setHiRes] = useState<Photo>()
  const [fullError, setFullError] = useState(false)
  useLayoutEffect(() => {
    setZoom(1)
    setPan({ x: 0, y: 0 })
    setHiRes(undefined)
  }, [current?.key])
  const interaction = useMemo(() => resize(photo.preview, 560), [photo.preview])
  const src = dragging ? interaction : photo.preview
  const full = zoom > 1 && !dragging && !loading && hiRes === photo ? original.current : null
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
  useEffect(() => () => photo.cancelOriginal?.(), [photo])
  useEffect(() => {
    setHiRes(undefined)
    setFullError(false)
    if (zoom <= 1 || loading) {
      original.current = undefined
      photo.cancelOriginal?.()
      return
    }
    if (dragging) return
    let stopped = false
    const timer = setTimeout(() => {
      void photo
        .original()
        .then((frame) => {
          if (!stopped) {
            original.current = frame
            setHiRes(photo)
          }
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
  useRender(after, hist, photo, interaction, edit, light, rgb, camera ? undefined : warnings, dragging)
  useLayoutEffect(() => {
    if (before.current && compare) paint(before.current, develop(src, base))
  }, [src, base, compare])
  useEffect(() => {
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const next = limit(zoom * Math.exp(-e.deltaY * 0.0025), 1, zoomLimit)
      const r = el.getBoundingClientRect(),
        cx = e.clientX - r.left - r.width / 2,
        cy = e.clientY - r.top - r.height / 2
      setPan({ x: cx + ((x - cx) * next) / zoom, y: cy + ((y - cy) * next) / zoom })
      setZoom(next)
    }
    const el = stage.current!
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [zoomLimit, zoom, fit, x, y])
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
          e.target.matches('input, textarea, select, summary, button:focus-visible'))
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
          onDoubleClick={(e) => {
            if (pick) return
            const r = e.currentTarget.getBoundingClientRect()
            if (zoom === 1)
              setPan({
                x: (0.5 - (e.clientX - r.left) / r.width) * r.width * actualSize,
                y: (0.5 - (e.clientY - r.top) / r.height) * r.height * actualSize,
              })
            toggleZoom()
          }}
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

      <div className="photo-tools">
        {!focus && (
          <>
            <div className="corner start">
              <button
                className="tray-toggle"
                aria-pressed={film}
                title="胶片与风格 (G)"
                disabled={!!styleDock}
                onClick={toggleFilm}
              >
                <Layers />
              </button>
              {current && <Rating mark={roll.mark} rate={roll.rate} />}
              {current?.jpeg && (
                <button
                  className="view-camera"
                  aria-pressed={camera}
                  aria-label="相机直出"
                  title={camera ? '返回 RAW 编辑 (J)' : '相机直出 (J)'}
                  onClick={toggleCamera}
                  disabled={loading}
                >
                  <Camera />
                </button>
              )}
            </div>
            <div className="exif">
              {!loading &&
                (photo.info.length
                  ? photo.info
                  : [photo.type, photo.full.width + ' × ' + photo.full.height]
                ).map((t, i) => <span key={i}>{t}</span>)}
            </div>
          </>
        )}
        <div className="corner end">
          <button
            title="专注模式 (F)"
            aria-label="切换专注模式"
            aria-pressed={focus}
            onClick={flipFocus}
          >
            {focus ? <Minimize /> : <Maximize />}
          </button>
          {!focus && (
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
          )}
        </div>
      </div>
      {!focus && styleDock ? (
        <div className="dock styles-dock" ref={styleDock} />
      ) : (
        !focus && film && <Filmstrip roll={roll} photo={photo} edit={baseline} openStyle={openStyle} />
      )}
    </section>
  )
}
