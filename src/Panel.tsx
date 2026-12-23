import { useState, type ReactNode, type RefObject } from 'react'
import {
  ChevronDown,
  Crop,
  FlipHorizontal2,
  RotateCcw,
  RotateCw,
  PanelLeft,
  PanelRight,
  Copy,
  ClipboardPaste,
  Eye,
  Sparkles,
  Triangle,
} from 'lucide-react'
import { Slider } from './Slider'
import ColorPanel, { DetailPanel, type Picker } from './ColorPanel'
import type { Warnings } from './detail'
import CurveEditor from './CurveEditor'
import CueTray, { type Tray } from './CueTray'
import { autoTone } from './auto'
import { fields, type Field, ratios, cropRect, type Edit, defaults } from './model'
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

export const groups = {
  light: { exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0 },
  color: { warmth: 0, vibrance: 0, tint: 0, saturation: 0 },
}
type Props = {
  rgb: boolean
  toggleRgb: () => void
  crop: boolean
  toggleCrop: () => void
  copy: () => void
  paste: () => void
  copied: boolean
  hide: (k: keyof typeof groups | null) => void
  notify: (s: string) => void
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
  crop,
  toggleCrop,
  copy,
  paste,
  copied,
  hide,
  notify,
  right,
  flip,
}: Props) {
  const [tray, setTray] = useState<Tray>('none')
  const [expanded, expand] = useState({ curve: false, hsl: false, detail: false })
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
  function adjustment(k: keyof typeof groups, title: string) {
    const list = Object.keys(groups[k]) as Field[]
    const split = k === 'light' ? 4 : 2
    return (
      <details open className="group adjust-group">
        <summary>
          <ChevronDown className="caret" />
          {title}
          <button
            title="按住查看调整前"
            aria-label={'预览关闭' + title}
            onClick={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId)
              hide(k)
            }}
            onLostPointerCapture={() => hide(null)}
            onKeyDown={(e) => {
              if (e.key === ' ') hide(k)
            }}
            onKeyUp={() => hide(null)}
            onBlur={() => hide(null)}
          >
            <Eye />
          </button>
          <button
            title={'还原' + title}
            aria-label={'还原' + title}
            onClick={(e) => {
              e.preventDefault()
              onEdit({ ...edit, tone: { ...tone, ...groups[k] } })
            }}
          >
            <RotateCcw />
          </button>
        </summary>
        {list.slice(0, split).map(field)}
        <details className="more-parameters">
          <summary>
            {k === 'light' ? '白色与黑色' : '色调与饱和度'}
            <ChevronDown />
          </summary>
          {list.slice(split).map(field)}
        </details>
      </details>
    )
  }
  function section(k: keyof typeof expanded, label: string, children: ReactNode) {
    return (
      <details
        className="group advanced"
        open={expanded[k]}
        onToggle={(e) => {
          const open = e.currentTarget.open
          expand((v) => (v[k] === open ? v : { ...v, [k]: open }))
          if (!open && k === 'hsl') setPicker(null)
        }}
      >
        <summary>
          <ChevronDown className="caret" />
          {label}
        </summary>
        {expanded[k] && children}
      </details>
    )
  }
  return (
    <aside className="inspector" aria-label="编辑面板">
      <div className="inspector-title">
        <strong>{crop ? '裁剪' : '调整'}</strong>
        <button title="裁剪" aria-label="裁剪" aria-pressed={crop} onClick={toggleCrop}>
          <Crop />
        </button>
        <button title="复制调整 (⌘/Ctrl C)" aria-label="复制调整" onClick={copy}>
          <Copy />
        </button>
        {copied && (
          <button title="粘贴调整 (⌘/Ctrl V)" aria-label="粘贴调整" onClick={paste}>
            <ClipboardPaste />
          </button>
        )}
        <button className="move-panel" title="将面板移到另一侧" aria-label="切换面板位置" onClick={flip}>
          {right ? <PanelLeft /> : <PanelRight />}
        </button>
        <button title="还原全部调整" aria-label="还原全部调整" disabled={!modified} onClick={reset}>
          <RotateCcw />
        </button>
      </div>
      <div className="inspector-body">
        <div className="plot" hidden={crop}>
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
        <div hidden={crop}>
          <button
            className="auto"
            onClick={() => onEdit({ ...edit, tone: autoTone(photo.thumb, edit) })}
          >
            <Sparkles />
            自动优化
          </button>
          {adjustment('light', '光线')}
          {adjustment('color', '色彩')}
          {section(
            'curve',
            '曲线',
            <CurveEditor key={photo.id} photo={photo} edit={edit} onEdit={onEdit} commit={commit} />,
          )}
          {section(
            'hsl',
            'HSL 分色',
            <ColorPanel
              key={photo.id}
              edit={edit}
              onEdit={onEdit}
              commit={commit}
              picking={picking}
              setPicker={setPicker}
            />,
          )}
          {section('detail', '细节', <DetailPanel edit={edit} onEdit={onEdit} commit={commit} />)}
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
      <div className="assistant-foot">
        {crop ? (
          <button className="primary" onClick={toggleCrop}>
            完成裁剪
          </button>
        ) : tray === 'none' ? (
          <button className="assistant-toggle" onClick={() => setTray('versions')}>
            <Sparkles />
            片语助手
            <ChevronDown />
          </button>
        ) : (
          <div>
            <button className="shut" onClick={() => setTray('none')}>
              收起
            </button>
            <CueTray
              key={photo.id}
              tray={tray}
              change={setTray}
              photo={photo}
              edit={edit}
              setTone={(t) => onEdit({ ...edit, tone: t })}
              notify={notify}
              disabled={false}
            />
          </div>
        )}
      </div>
    </aside>
  )
}
