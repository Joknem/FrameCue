import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { photoWindow } from './window'

export function usePhotoWindow(
  ref: RefObject<HTMLDivElement | null>,
  total: number,
  index: number,
  horizontal = false,
  scale = 0,
) {
  const scroll = useRef(0)
  const restore = useRef<number | null>(null)
  const [range, setRange] = useState({ first: 0, last: horizontal ? 20 : 42, before: 0, after: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || !total) return
    let frame = 0
    const axis = horizontal ? 'scrollLeft' : 'scrollTop'
    const measure = (reveal: boolean) => {
      const item = el.querySelector(horizontal ? '.tile' : '.card')
      if (!item) return
      const rect = item.getBoundingClientRect(),
        style = getComputedStyle(el)
      const gap = parseFloat(horizontal ? style.columnGap : style.rowGap)
      const stride = (horizontal ? rect.width : rect.height) + gap
      const cols = horizontal ? 1 : style.gridTemplateColumns.split(' ').length
      const size = horizontal
        ? el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        : el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
      if (size <= 0 || !(stride > gap)) return
      const { offset, ...next } = photoWindow(
        total,
        index,
        cols,
        stride,
        gap,
        size,
        scroll.current,
        reveal,
      )
      if (reveal) {
        scroll.current = offset
        el[axis] = offset
        // A taller grid may still have its old spacer heights at this point.
        restore.current = Math.abs(el[axis] - offset) > 1 ? offset : null
      }
      setRange((prev) =>
        prev.first === next.first &&
        prev.last === next.last &&
        prev.before === next.before &&
        prev.after === next.after
          ? prev
          : next,
      )
    }
    const update = () => {
      scroll.current = el[axis]
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0
          measure(false)
        })
    }
    measure(true)
    const observer = new ResizeObserver(() => measure(true))
    observer.observe(el)
    el.addEventListener('scroll', update, { passive: true })
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      el.removeEventListener('scroll', update)
    }
  }, [ref, total, index, horizontal, scale])
  useLayoutEffect(() => {
    const el = ref.current
    if (el && restore.current !== null) {
      el[horizontal ? 'scrollLeft' : 'scrollTop'] = restore.current
      scroll.current = restore.current
    }
    restore.current = null
  }, [range, ref, horizontal])
  // Filtering a long album can remove the entire old window in one render.
  return range.first < total ? range : { first: 0, last: horizontal ? 20 : 42, before: 0, after: 0 }
}
