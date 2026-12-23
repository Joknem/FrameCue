import { useState, type CSSProperties } from 'react'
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
    <div className={'slider ' + kind} style={marks} onDoubleClick={reset}>
      <span>{label}</span>
      <input
        className={'number' + (value !== 0 ? ' changed' : '')}
        type="text"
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
        onPointerUp={(e) => {
          commit?.()
          e.currentTarget.blur()
        }}
        onBlur={commit}
        onPointerCancel={commit}
        onKeyUp={commit}
      />
    </div>
  )
}
