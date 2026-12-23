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
  PanelsLeftBottom,
  Layers,
  Camera,
  ChevronsLeftRight,
  Maximize,
  Minus,
  Plus,
  Scan,
  Minimize,
} from 'lucide-react'
import { markClipping, type Warnings } from './detail'
import { closestBand, hueAngle } from './color'
import { develop, resize, paint, histogram, type Frame, type Photo } from './engine'
import { neutral, limit, cropRect, type Edit, type Tone } from './model'

import CueTray, { type Tray } from './CueTray'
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
  tray: Tray
  setTray: (t: Tray) => void
  portrait: boolean
  avoid: boolean
  toggleAvoid: () => void
  safe: boolean
  onZoom: (active: boolean) => void
  notify: (s: string) => void
  focus: boolean
  flipFocus: () => void
  setTone: (tone: Tone) => void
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
  tray,
  setTray,
  portrait,
  avoid,
  toggleAvoid,
  safe,
  onZoom,
  notify,
  focus,
  flipFocus,
  setTone,
  dragging,
}: Props) {
  const stage = useRef<HTMLDivElement>(null),
    before = useRef<HTMLCanvasElement>(null),
    after = useRef<HTMLCanvasElement>(null)
  const [rect, setRect] = useState({ w: 1, h: 1 })
  const [scale, setScale] = useState<number | null>(null),
    [pan, setPan] = useState({ x: 0, y: 0 })
  const [cut, setCut] = useState(50)
  const ambient = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    if (ambient.current) paint(ambient.current, develop(photo.thumb, { tone: neutral, geo: edit.geo }))
  }, [photo, edit.geo])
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
  useLayoutEffect(() => {
    onZoom(scale !== null)
  }, [onZoom, scale])
  const actualSize = 1 / (fit * window.devicePixelRatio)
  const zoomLimit = Math.max(8, Number.isFinite(actualSize) ? actualSize * 1.5 : 8)
  // The welcome example may fill a wide window. Imported photographs always fit in full.
  const cover =
    photo.id === 'sample' &&
    !safe &&
    !focus &&
    zoom === 1 &&
    edit.geo.ratio === '原画幅' &&
    rect.w / rect.h < 2 &&
    rect.w > rect.h
  const factor = cover ? Math.max(rect.w / bounds.width, rect.h / bounds.height) : fit * zoom
  const width = Math.round(bounds.width * factor),
    height = Math.round(bounds.height * factor)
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
      if (hist.current) histogram(hist.current, img.data, light, rgb)
      if (!camera && (warnings.shadows || warnings.highlights)) markClipping(img, warnings)
      paint(after.current, img)
    })
    return () => cancelAnimationFrame(id)
  }, [src, edit, light, hist, focus, camera, warnings, rgb])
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
  }, [zoomLimit, zoom, fit])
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
      <canvas className="ambient" ref={ambient} aria-hidden />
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

      {!focus && (
        <div className="corner start">
          <button
            className="tray-toggle"
            title="胶片与风格 (G)"
            aria-label="胶片与风格"
            aria-pressed={tray === 'film'}
            onClick={() => setTray(tray === 'film' ? 'cue' : 'film')}
          >
            <Layers />
            <span>{current ? roll.index + 1 + ' / ' + roll.shots.length : '风格'}</span>
          </button>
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
            </button>
          )}
          {!camera && !portrait && (
            <button
              aria-pressed={avoid}
              aria-label="面板避让"
              title={avoid ? '允许工具浮在照片上 (V)' : '让照片避开面板 (V)'}
              onClick={toggleAvoid}
            >
              <PanelsLeftBottom />
            </button>
          )}
        </div>
      )}
      <div className="corner end">
        <button title="专注模式 (F)" aria-label="切换专注模式" aria-pressed={focus} onClick={flipFocus}>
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
      {!camera && (
        <CueTray
          key={photo.id}
          tray={tray}
          change={setTray}
          edit={edit}
          photo={photo}
          setTone={setTone}
          notify={notify}
          disabled={loading || focus}
        />
      )}
      {camera && !focus && tray !== 'film' && (
        <button className="return-edit glass" onClick={toggleCamera}>
          返回 RAW 编辑 <kbd>J</kbd>
        </button>
      )}
      {!focus && tray === 'film' && (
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
