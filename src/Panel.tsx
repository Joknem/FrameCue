import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react'
import {
  ChevronDown,
  Crop,
  ChartSpline,
  FlipHorizontal2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Sun,
  Blend,
} from 'lucide-react'
import CurveEditor from './CurveEditor'
import { fields, type Field, keys, ratios, cropRect, type Edit, defaults } from './model'
import type { Photo } from './engine'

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

function Group({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <details open className="group">
      <summary>
        {icon}
        {title}
        <ChevronDown className="caret" size={15} />
      </summary>
      <div className="group-fields">{children}</div>
    </details>
  )
}

type Props = {
  photo: Photo
  edit: Edit
  hist: RefObject<HTMLCanvasElement | null>
  onEdit: (e: Edit, drag?: boolean) => void
  commit: () => void
  reset: () => void
  modified: boolean
}
export default function Panel({ photo, edit, hist, onEdit, commit, reset, modified }: Props) {
  const [tab, setTab] = useState<'adjust' | 'curve' | 'crop'>('adjust')
  const body = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [tab])
  const crop = tab === 'crop'
  const { geo, tone } = edit
  const box = cropRect(photo.full.width, photo.full.height, geo)
  function field(k: Field) {
    const [label, max, step] = fields[k],
      v = tone[k]
    const display = (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(k === 'exposure' ? 2 : 0)
    const update = (value: number, drag = true) =>
      onEdit({ ...edit, tone: { ...tone, [k]: value } }, drag)
    return (
      <Slider
        key={k}
        label={label}
        kind={k}
        min={-max}
        max={max}
        step={step}
        value={v}
        display={display}
        onValue={update}
        reset={() => update(0, false)}
        commit={commit}
      />
    )
  }
  const changeGeo = (patch: Partial<typeof geo>, drag = false) =>
    onEdit({ ...edit, geo: { ...geo, ...patch } }, drag)
  return (
    <aside className="inspector" aria-label="编辑面板">
      <div className="switch tabs">
        <button aria-pressed={tab === 'adjust'} onClick={() => setTab('adjust')}>
          <SlidersHorizontal />
          调整
        </button>
        <button aria-pressed={tab === 'curve'} onClick={() => setTab('curve')}>
          <ChartSpline />
          曲线
        </button>
        <button aria-pressed={crop} onClick={() => setTab('crop')}>
          <Crop />
          裁剪
        </button>
      </div>
      <div className="inspector-body" ref={body}>
        <div className="plot">
          <canvas ref={hist} width={600} height={160} aria-label="RGB 直方图" />
        </div>
        <div className="meta">
          {photo.info.length > 2 ? (
            <>
              {photo.info.slice(1).map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </>
          ) : (
            <>
              <span>{photo.type}</span>
              <span>
                {photo.full.width} × {photo.full.height}
              </span>
              <span>sRGB</span>
            </>
          )}
        </div>
        {tab === 'curve' && (
          <CurveEditor key={photo.id} photo={photo} edit={edit} onEdit={onEdit} commit={commit} />
        )}
        <div hidden={tab !== 'adjust'}>
          <Group title="光线" icon={<Sun />}>
            {keys.slice(0, 6).map(field)}
          </Group>
          <Group title="颜色" icon={<Blend />}>
            {keys.slice(6).map(field)}
          </Group>
        </div>
        {crop && (
          <>
            <Group title="旋转与翻转" icon={<RotateCw />}>
              <div className="flip">
                <button onClick={() => changeGeo({ angle: (geo.angle + 3) % 4 })}>
                  <RotateCcw />
                  左转
                </button>
                <button onClick={() => changeGeo({ angle: (geo.angle + 1) % 4 })}>
                  <RotateCw />
                  右转
                </button>
                <button aria-pressed={geo.mirror} onClick={() => changeGeo({ mirror: !geo.mirror })}>
                  <FlipHorizontal2 />
                  镜像
                </button>
              </div>
            </Group>
            <Group title="画幅" icon={<Crop />}>
              <div className="ratios">
                {ratios.map((r) => (
                  <button
                    key={r}
                    aria-pressed={geo.ratio === r}
                    onClick={() => changeGeo({ ratio: r, x: 0.5, y: 0.5 })}
                  >
                    {r}
                  </button>
                ))}
              </div>
              {(['x', 'y'] as const).map(
                (axis) =>
                  (axis === 'x' ? box.width < box.w : box.height < box.h) && (
                    <Slider
                      key={axis}
                      label={axis === 'x' ? '水平取景' : '垂直取景'}
                      min={0}
                      max={100}
                      value={geo[axis] * 100}
                      display={Math.round(geo[axis] * 100) + '%'}
                      onValue={(v) => changeGeo({ [axis]: v / 100 }, true)}
                      commit={commit}
                      reset={() => changeGeo({ [axis]: 0.5 })}
                    />
                  ),
              )}
              <div className="dimensions">
                裁剪后尺寸{' '}
                <span>
                  {box.width} × {box.height}
                </span>
              </div>
              <button className="soft" onClick={() => changeGeo(defaults)}>
                还原构图
              </button>
            </Group>
          </>
        )}
      </div>
      <button
        className="reset"
        title="还原全部调整"
        aria-label="还原全部调整"
        disabled={!modified}
        onClick={reset}
      >
        <RotateCcw size={15} />
        还原全部调整
      </button>
    </aside>
  )
}
