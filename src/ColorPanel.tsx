import { useEffect, useState, type CSSProperties, type PointerEvent } from 'react'
import { Pipette, RotateCcw, Blend, Palette } from 'lucide-react'
import { clean, bands, mixed, zones, unchanged, type Mix, type Finish, type Grade } from './color'
import type { Edit } from './model'
import { Slider } from './Slider'
import './color.css'

type Props = { edit: Edit; onEdit: (edit: Edit, drag?: boolean) => void; commit: () => void }
export type Picker = ((band: number) => void) | null
function update({ edit, onEdit }: Props, f: Finish, drag = false) {
  onEdit({ ...edit, finish: unchanged(f) ? undefined : f }, drag)
}
const signed = (x: number) => (x > 0 ? '+' : '') + x
const effects = [
  ['clarity', '清晰度'],
  ['sharpness', '锐化'],
  ['vignette', '暗角'],
] as const
export function DetailPanel(props: Props) {
  const f = props.edit.finish ?? clean
  return effects.map(([k, label]) => (
    <Slider
      key={k}
      kind={k}
      label={label}
      min={k === 'sharpness' ? 0 : -100}
      max={100}
      value={f[k]}
      display={signed(f[k])}
      onValue={(v) => update(props, { ...f, [k]: v }, true)}
      reset={() => update(props, { ...f, [k]: 0 })}
      commit={props.commit}
    />
  ))
}

const mixFields = [
  ['hue', '色相'],
  ['saturation', '饱和度'],
  ['lightness', '明度'],
] as const
export default function ColorPanel(
  props: Props & { picking: boolean; setPicker: React.Dispatch<React.SetStateAction<Picker>> },
) {
  const { commit, picking, setPicker } = props
  const [band, setBand] = useState(1),
    [zone, setZone] = useState(1),
    [gray, setGray] = useState(false)
  useEffect(() => () => setPicker(null), [setPicker])
  const f = props.edit.finish ?? clean
  const m = f.mix[band],
    g = f.grade[zone],
    h = bands[band][1]
  function setMix(values: Partial<Mix>, drag = true) {
    update(props, { ...f, mix: f.mix.map((v, i) => (i === band ? { ...v, ...values } : v)) }, drag)
  }
  function setGrade(values: Partial<Grade>, drag = true) {
    update(props, { ...f, grade: f.grade.map((v, i) => (i === zone ? { ...v, ...values } : v)) }, drag)
  }
  function choose(i: number) {
    setGray(i < 0)
    if (i >= 0) {
      setBand(i)
      setPicker(null)
    }
  }
  function wheel(e: PointerEvent<HTMLDivElement>) {
    const box = e.currentTarget.getBoundingClientRect()
    const x = ((e.clientX - box.left) * 2) / box.width - 1,
      y = ((e.clientY - box.top) * 2) / box.height - 1
    const saturation = Math.round(Math.min(1, Math.hypot(x, y)) * 100)
    const hue = saturation ? (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360 : g.hue
    setGrade({ hue, saturation })
  }
  const angle = (g.hue * Math.PI) / 180
  return (
    <div className="color-panel" style={{ '--hue': h, '--tint-angle': g.hue } as CSSProperties}>
      <section>
        <div className="color-title">
          <Palette size={16} /> HSL 分色
          <span>{bands[band][0]}色</span>
          <button
            className="pipette"
            title="从画面选取色系"
            aria-label="从画面选取色系"
            aria-pressed={picking}
            onClick={() => {
              setGray(false)
              setPicker(picking ? null : () => choose)
            }}
          >
            <Pipette size={15} />
          </button>
          <button
            title="还原当前色系"
            aria-label="还原当前色系"
            disabled={!mixed(m)}
            onClick={() => setMix(clean.mix[band], false)}
          >
            <RotateCcw size={14} />
          </button>
        </div>
        {picking && gray && <small>这里接近灰色，请再选一个有颜色的位置</small>}
        <div className="swatches">
          {bands.map(([name, hue], i) => (
            <button
              key={name}
              title={name + '色'}
              aria-label={name + '色'}
              aria-pressed={i === band}
              data-mixed={mixed(f.mix[i])}
              style={{ '--chip': hue } as CSSProperties}
              onClick={() => choose(i)}
            >
              <i />
            </button>
          ))}
        </div>
        {mixFields.map(([k, label]) => (
          <Slider
            key={k}
            label={label}
            kind={'mix-' + k}
            min={-100}
            max={100}
            value={m[k]}
            display={signed(m[k])}
            onValue={(v) => setMix({ [k]: v })}
            reset={() => setMix({ [k]: 0 }, false)}
            commit={commit}
          />
        ))}
      </section>
      <section>
        <div className="color-title">
          <Blend size={16} /> 色彩分级
          <i style={{ background: 'hsl(' + g.hue + ' ' + g.saturation + '% 58%)' }} />
          <button
            title="还原当前明暗区域"
            aria-label="还原当前明暗区域"
            disabled={!g.hue && !g.saturation}
            onClick={() => setGrade(clean.grade[zone], false)}
          >
            <RotateCcw size={14} />
          </button>
        </div>
        <div className="switch tone-zones">
          {zones.map((name, i) => (
            <button key={name} aria-pressed={i === zone} onClick={() => setZone(i)}>
              {name}
              {f.grade[i].saturation > 0 && (
                <i style={{ background: 'hsl(' + f.grade[i].hue + ' 74% 65%)' }} />
              )}
            </button>
          ))}
        </div>
        <div
          className="grade-wheel"
          title="拖动选择色相与饱和度，双击还原"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            wheel(e)
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) wheel(e)
          }}
          onLostPointerCapture={commit}
          onDoubleClick={() => setGrade(clean.grade[zone], false)}
        >
          <i
            style={{
              left: 50 + Math.cos(angle) * g.saturation * 0.5 + '%',
              top: 50 + Math.sin(angle) * g.saturation * 0.5 + '%',
            }}
          />
        </div>
        <Slider
          label="色相"
          kind="grade-hue"
          min={0}
          max={359}
          value={g.hue}
          display={g.hue + '°'}
          onValue={(hue) => setGrade({ hue })}
          reset={() => setGrade({ hue: 0 }, false)}
          commit={commit}
        />
        <Slider
          label="饱和度"
          kind="grade-sat"
          min={0}
          max={100}
          value={g.saturation}
          display={g.saturation + ''}
          onValue={(saturation) => setGrade({ saturation })}
          reset={() => setGrade({ saturation: 0 }, false)}
          commit={commit}
        />
      </section>
      <button
        className="soft"
        disabled={!f.mix.some(mixed) && !f.grade.some((v) => v.hue || v.saturation)}
        onClick={() => update(props, { ...f, mix: clean.mix, grade: clean.grade })}
      >
        还原分色与分级
      </button>
    </div>
  )
}
