import { tableOf } from './lut'
import { useRef, useLayoutEffect, type RefObject } from 'react'
import { develop, paint, histogram, type Frame, type Photo } from './engine'
import { markClipping, type Warnings } from './detail'
import type { Edit } from './model'
import RenderWorker from './render.worker?worker&inline'

type Canvas = RefObject<HTMLCanvasElement | null>
type Task = { edit: Edit; show: (img: ImageData) => void }

// Two independent queues so a full HSL render cannot block a new drag.
// Each worker retains one source; pending intermediate inputs collapse to the newest.
function renderer(source: Frame) {
  let worker: Worker | undefined,
    queued: Task | undefined,
    busy = false,
    idle: number | undefined,
    failed = false
  let lastKey: string | undefined
  function draw(task: Task) {
    clearTimeout(idle)
    if (busy) {
      queued = task
      return
    }
    const frame = worker ? undefined : source
    try {
      if (failed) {
        task.show(develop(source, task.edit))
        return
      }
      worker ??= new RenderWorker()
      busy = true
      worker.onmessage = ({ data }) => {
        busy = false
        task.show(data)
        if (queued) {
          const latest = queued
          queued = undefined
          draw(latest)
        } else
          idle = window.setTimeout(() => {
            worker?.terminate()
            worker = undefined
          }, 15000)
      }
      worker.onerror = () => {
        worker?.terminate()
        busy = false
        failed = true
        const latest = queued ?? task
        queued = undefined
        draw(latest)
      }
      const lut = task.edit.lut
      const key = tableOf(lut) ? lut?.key : undefined
      worker.postMessage({
        frame,
        edit: task.edit,
        cube: frame || lastKey !== key ? (tableOf(lut) ?? null) : undefined,
      })
      lastKey = key
    } catch {
      worker?.terminate()
      failed = true
      busy = false
      task.show(develop(source, task.edit))
    }
  }
  return {
    draw,
    stop: () => {
      clearTimeout(idle)
      queued = undefined
      worker?.terminate()
    },
  }
}
function createPipeline(photo: Photo, small: Frame) {
  return {
    detail: renderer(photo.preview),
    fast: renderer(small),
    id: 0,
    painted: 0,
    sharp: 0,
    drag: false,
  }
}
export function useRender(
  after: Canvas,
  hist: Canvas,
  photo: Photo,
  small: Frame,
  edit: Edit,
  light: boolean,
  rgb: boolean,
  warnings: Warnings | undefined,
  dragging: boolean,
) {
  const job = useRef<ReturnType<typeof createPipeline> | null>(null)
  useLayoutEffect(() => {
    const state = (job.current = createPipeline(photo, small))
    return () => {
      state.fast.stop()
      state.detail.stop()
      job.current = null
    }
  }, [photo, small])
  useLayoutEffect(() => {
    const state = job.current!
    const id = ++state.id
    state.drag = dragging
    const el = after.current!
    el.setAttribute('aria-busy', 'true')
    if (id === 1) {
      paint(el, develop(photo.thumb, edit))
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches)
        el.animate([{ opacity: 0.84 }, { opacity: 1 }], { duration: 145, easing: 'ease-out' })
    }
    function draw(image: ImageData, sharp: boolean) {
      if (job.current !== state || id < state.painted || id <= state.sharp) return
      if (id !== state.id && (sharp || !state.drag)) return
      state.painted = id
      if (sharp) {
        state.sharp = id
        el.setAttribute('aria-busy', 'false')
      }
      if (hist.current) histogram(hist.current, image.data, light, rgb)
      if (warnings && (warnings.shadows || warnings.highlights)) markClipping(image, warnings)
      paint(el, image)
    }
    if (dragging || (id !== 1 && (edit.finish || edit.texture || edit.lut)))
      state.fast.draw({ edit, show: (image) => draw(image, false) })
    if (dragging) return
    const render = () => state.detail.draw({ edit, show: (image) => draw(image, true) })
    if (id === 1) {
      render()
      return
    }
    const timer = setTimeout(render, 22)
    return () => clearTimeout(timer)
  }, [photo, small, edit, light, rgb, warnings, dragging, after, hist])
}
