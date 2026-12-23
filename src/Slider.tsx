import { useState, useRef, useEffect, type PointerEvent, type CSSProperties } from 'react'
type SliderProps = {
  label: string
  value: number
  min: number
  max: number
  step?: number
  display: string
  kind?: string
  onValue: (v: number) => void
  commit?: () => void
  reset?: () => void
}
export function Slider({
  label,
  min,
  max,
  value,
  step = 1,
  display,
  kind = '',
  onValue,
  commit,
  reset,
}: SliderProps) {
  const host = useRef<HTMLDivElement>(null)
  const gesture = useRef<{ x: number; v: number; width: number } | null>(null)
  const clamp = (n: number) =>
    Number(Math.min(max, Math.max(min, Math.round(n / step) * step)).toFixed(4))
  function down(e: PointerEvent<HTMLElement>) {
    if (e.button !== 0) return
    e.preventDefault()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    e.currentTarget.setPointerCapture(e.pointerId)
    const track = host.current!.querySelector('input[type=range]')!.getBoundingClientRect()
    const width = track.width - 12
    let v = value
    if (e.currentTarget.tagName === 'INPUT' && !e.shiftKey) {
      const x = e.clientX - track.left - 6
      if (Math.abs(x - ((value - min) / (max - min)) * width) > 6)
        v = clamp(min + (x / width) * (max - min))
    }
    gesture.current = { x: e.clientX, v, width }
    if (v !== value) onValue(v)
  }
  function move(e: PointerEvent<HTMLElement>) {
    const g = gesture.current
    if (!g || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    g.v = Math.min(
      max,
      Math.max(min, g.v + (((e.clientX - g.x) * (max - min)) / g.width) * (e.shiftKey ? 0.2 : 1)),
    )
    g.x = e.clientX
    const next = clamp(g.v)
    if (next !== value) onValue(next)
  }
  function release() {
    if (!gesture.current) return
    gesture.current = null
    commit?.()
  }
  const drag = {
    onPointerDown: down,
    onPointerMove: move,
    onLostPointerCapture: release,
    onPointerUp: release,
    onPointerCancel: release,
  }
  const latest = useRef({ value, onValue, commit, step, clamp })
  latest.current = { value, onValue, commit, step, clamp }
  useEffect(() => {
    const el = host.current!
    function wheel(e: WheelEvent) {
      if (
        e.ctrlKey ||
        e.metaKey ||
        !e.deltaY ||
        gesture.current ||
        !(e.target instanceof HTMLInputElement) ||
        (!e.shiftKey && e.target.type === 'range')
      )
        return
      e.preventDefault()
      const t = latest.current
      t.onValue(t.clamp(t.value - Math.sign(e.deltaY) * t.step))
      t.commit?.()
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [])
  const [draft, setDraft] = useState<string | null>(null)
  function finish() {
    if (draft === null) return
    const n = Number(draft)
    if (draft.trim() && Number.isFinite(n)) {
      const clamped = Math.max(min, Math.min(max, n))
      onValue(Number((Math.round(clamped / step) * step).toFixed(4)))
      commit?.()
    }
    setDraft(null)
  }
  const pos = ((value - min) / (max - min)) * 100
  const start = min < 0 ? 50 : 0
  const marks = {
    '--lo': Math.min(start, pos) + '%',
    '--hi': Math.max(start, pos) + '%',
  } as CSSProperties
  return (
    <div ref={host} className={'slider ' + kind} style={marks} onDoubleClick={reset}>
      <span {...drag} title="左右拖动 · Shift 精调 · 双击还原">
        {label}
      </span>
      <input
        className={'number' + (value !== 0 ? ' changed' : '')}
        type="text"
        title="输入数值或用滚轮微调"
        inputMode="decimal"
        aria-label={label + '数值'}
        value={draft ?? display ?? String(value)}
        onFocus={(e) => {
          setDraft(String(value))
          const el = e.currentTarget
          requestAnimationFrame(() => el.select())
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (e.key === 'Escape') {
            setDraft(null)
            const el = e.currentTarget
            requestAnimationFrame(() => el.blur())
          }
        }}
        onDoubleClick={(e) => {
          e.stopPropagation()
          e.currentTarget.select()
        }}
      />
      <input
        type="range"
        aria-label={label}
        aria-valuetext={display}
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onValue(e.currentTarget.valueAsNumber)}
        {...drag}
        title="按住 Shift 拖动或滚轮微调"
        onBlur={commit}

        onKeyUp={commit}
      />
    </div>
  )
}
