import { useLayoutEffect, useRef } from 'react'
import { markClipping, type Warnings } from './detail'
import { develop, type Frame, type Region } from './engine'
import { cropRect, type Edit } from './model'

// The working preview stays underneath during panning. Render only the visible part
// at native resolution, yielding between strips so a new pan or edit can cancel.
export default function ZoomLayer({
  frame,
  edit,
  view,
  warnings,
}: {
  frame: Frame
  edit: Edit
  view: Region
  warnings?: Warnings
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const full = cropRect(frame.width, frame.height, edit.geo)
  useLayoutEffect(() => {
    const el = canvas.current!
    if (!view.width || !view.height) return
    el.style.visibility = 'hidden'
    const ctx = el.getContext('2d')!
    const rows = Math.max(1, Math.floor(900000 / view.width))
    let row = 0,
      request = 0
    function paintNext() {
      const height = Math.min(rows, view.height - row)
      const image = develop(frame, edit, { ...view, y: view.y + row, height })
      if (warnings && (warnings.highlights || warnings.shadows)) markClipping(image, warnings)
      ctx.putImageData(image, 0, row)
      row += height
      if (row < view.height) request = requestAnimationFrame(paintNext)
      else el.style.visibility = 'visible'
    }
    const delay = setTimeout(() => {
      request = requestAnimationFrame(paintNext)
    }, 35)
    return () => {
      clearTimeout(delay)
      cancelAnimationFrame(request)
    }
  }, [frame, edit, view, warnings])
  return (
    <canvas
      ref={canvas}
      aria-hidden
      className="zoom-detail"
      width={view.width}
      height={view.height}
      style={{
        left: (100 * view.x) / full.width + '%',
        top: (100 * view.y) / full.height + '%',
        width: (100 * view.width) / full.width + '%',
        height: (100 * view.height) / full.height + '%',
      }}
    />
  )
}
