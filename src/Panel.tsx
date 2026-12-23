import { useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import {
  ChevronDown,
  Crop,
  ChartSpline,
  FlipHorizontal2,
  RotateCcw,
  RotateCw,
  PanelLeft,
  PanelRight,
  X,
  Sparkles,
  Thermometer,
  Sun,
  Blend,
  Triangle,
  Aperture,
} from 'lucide-react'
import { Slider } from './Slider'
import ColorPanel, { DetailPanel, type Picker } from './ColorPanel'
import type { Warnings } from './detail'
import CurveEditor from './CurveEditor'
import { fields, type Field, keys, ratios, cropRect, type Edit, defaults } from './model'
import type { Photo } from './engine'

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

const tools = [
  ['adjust', '光线', Sun],
  ['curve', '曲线', ChartSpline],
  ['color', '色彩', Blend],
  ['detail', '细节', Aperture],
  ['crop', '裁剪', Crop],
] as const
export type Tool = (typeof tools)[number][0]
export function ToolRail({
  tool,
  toggle,
  versions,
  showVersions,
  locked,
}: {
  tool: Tool | null
  toggle: (t: Tool) => void
  versions: boolean
  showVersions: () => void
  locked: boolean
}) {
  return (
    <nav className="tabs glass" aria-label="编辑工具" inert={locked}>
      {tools.map(([id, label, Icon]) => (
        <button
          key={id}
          aria-label={label}
          title={label}
          aria-pressed={tool === id}
          onClick={() => toggle(id)}
        >
          <Icon />
        </button>
      ))}
      <button
        aria-label="片语方案"
        title="展开或收起片语方案"
        aria-expanded={versions}
        onClick={showVersions}
      >
        <Sparkles />
      </button>
    </nav>
  )
}
type Props = {
  rgb: boolean
  toggleRgb: () => void
  tab: Tool
  close: () => void
  right: boolean
  flip: () => void
  photo: Photo
  edit: Edit
  hist: RefObject<HTMLCanvasElement | null>
  onEdit: (e: Edit, drag?: boolean) => void
  commit: () => void
  reset: () => void
  modified: boolean
  warnings: Warnings
  setWarnings: (w: Warnings) => void
  picking: boolean
  setPicker: React.Dispatch<React.SetStateAction<Picker>>
}
export default function Panel({
  rgb,
  toggleRgb,
  photo,
  edit,
  hist,
  onEdit,
  commit,
  reset,
  modified,
  warnings,
  setWarnings,
  picking,
  setPicker,
  tab,
  close,
  right,
  flip,
}: Props) {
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
      <div className="inspector-title">
        <strong>{tools.find(([id]) => id === tab)?.[1]}</strong>
        <button className="move-panel" title="将面板移到另一侧" aria-label="切换面板位置" onClick={flip}>
          {right ? <PanelLeft /> : <PanelRight />}
        </button>
        <button title="还原全部调整" aria-label="还原全部调整" disabled={!modified} onClick={reset}>
          <RotateCcw />
        </button>
        <button title="关闭面板" aria-label="关闭面板" onClick={close}>
          <X />
        </button>
      </div>
      <div className="inspector-body" ref={body}>
        <div className="plot" hidden={tab !== 'adjust' && tab !== 'curve'}>
          {(['shadows', 'highlights'] as const).map((key) => {
            const title = key === 'highlights' ? '高光溢出 · 红色标记' : '阴影死黑 · 蓝色标记'
            return (
              <button
                key={key}
                className={'clip-toggle ' + key}
                title={title + ' · W 同时切换'}
                aria-label={title}
                aria-pressed={warnings[key]}
                onClick={() => setWarnings({ ...warnings, [key]: !warnings[key] })}
              >
                <Triangle size={12} fill={warnings[key] ? 'currentColor' : 'none'} />
              </button>
            )
          })}
          <button
            className="histogram"
            aria-label="切换 RGB 直方图"
            aria-pressed={rgb}
            title={rgb ? 'RGB 直方图 · 点击查看亮度' : '亮度直方图 · 点击查看 RGB'}
            onClick={toggleRgb}
          >
            <canvas ref={hist} width={600} height={160} />
          </button>
        </div>
        {tab === 'color' && <div className="light-rows">{keys.slice(8).map(field)}</div>}
        {tab === 'color' && (
          <ColorPanel
            key={photo.id}
            edit={edit}
            onEdit={onEdit}
            commit={commit}
            picking={picking}
            setPicker={setPicker}
          />
        )}
        {tab === 'curve' && (
          <CurveEditor key={photo.id} photo={photo} edit={edit} onEdit={onEdit} commit={commit} />
        )}
        {tab === 'adjust' && (
          <>
            <div className="light-rows">
              {(['exposure', 'highlights', 'shadows', 'contrast', 'whites', 'blacks'] as const).map(
                field,
              )}
            </div>
            <details className="group balance">
              <summary>
                <Thermometer />
                白平衡
                <span>{tone.warmth === 0 ? '原始' : (tone.warmth > 0 ? '+' : '') + tone.warmth}</span>
                <ChevronDown className="caret" />
              </summary>
              <div className="group-fields">{keys.slice(6, 8).map(field)}</div>
            </details>
          </>
        )}
        {tab === 'detail' && (
          <div className="light-rows">
            <DetailPanel edit={edit} onEdit={onEdit} commit={commit} />
          </div>
        )}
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
    </aside>
  )
}
