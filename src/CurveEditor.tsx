import { useRef, useState, useMemo, type PointerEvent, type KeyboardEvent } from 'react'
import { RotateCcw, Trash2 } from 'lucide-react'
import {
  channels,
  curveTable,
  diagonal,
  gap,
  maxPoints,
  movePoint,
  type Points,
  type Channel,
} from './curves'
import { limit, neutral, defaults, type Edit } from './model'
import type { Photo } from './engine'
import { develop } from './engine'
import './curves.css'

const labels = { rgb: 'RGB', red: '红', green: '绿', blue: '蓝' }
const presets: Record<string, Points> = {
  '轻微 S 型': [
    [0, 0],
    [64, 51],
    [128, 128],
    [192, 205],
    [255, 255],
  ],
  提亮中间调: [
    [0, 0],
    [60, 70],
    [128, 151],
    [202, 211],
    [255, 255],
  ],
  柔和褪黑: [
    [0, 22],
    [66, 70],
    [176, 180],
    [255, 243],
  ],
}

type Props = {
  photo: Photo
  edit: Edit
  onEdit: (edit: Edit, drag?: boolean) => void
  commit: () => void
}

// A stable input histogram makes it easier to position points while dragging.
function density(photo: Photo, channel: Channel) {
  const { data } = develop(photo.thumb, { tone: neutral, geo: defaults })
  const bins = new Uint32Array(128)
  for (let i = 0; i < data.length; i += 4) {
    if (channel === 'rgb') {
      bins[data[i] >> 1]++
      bins[data[i + 1] >> 1]++
      bins[data[i + 2] >> 1]++
    } else bins[data[i + channels.indexOf(channel) - 1] >> 1]++
  }
  const scale = 198 / Math.sqrt(Math.max(1, ...bins))
  return (
    'M0,255 ' +
    Array.from(bins, (n, i) => 'L' + (i * 2 + 1) + ',' + (255 - scale * Math.sqrt(n)).toFixed(1)).join(
      ' ',
    ) +
    ' L255,255 Z'
  )
}

export default function CurveEditor({ photo, edit, onEdit, commit }: Props) {
  const [channel, setChannel] = useState<Channel>('rgb')
  const [selected, select] = useState(0)
  const active = useRef<{ index: number; pointer: number } | null>(null)
  const points = edit.curves?.[channel] ?? diagonal
  const index = Math.min(selected, points.length - 1)
  const [input, output] = points[index]
  const histogram = useMemo(() => density(photo, channel), [photo, channel])
  const path = Array.from(curveTable(points), (value, x) => x + ',' + (255 - value).toFixed(2)).join(' ')
  function change(next: Points, preview = false) {
    const curves = { ...edit.curves }
    if (next.length === 2 && next[0][1] === 0 && next[1][1] === 255) delete curves[channel]
    else curves[channel] = next
    onEdit({ ...edit, curves: Object.keys(curves).length ? curves : undefined }, preview)
  }
  function remove() {
    if (index === 0 || index === points.length - 1) return
    change(points.filter((_, i) => i !== index))
    select(index - 1)
  }
  function coords(e: PointerEvent<SVGSVGElement>) {
    const { left, top, width, height } = e.currentTarget.getBoundingClientRect()
    return [
      limit(Math.round((255 * (e.clientX - left)) / width), 0, 255),
      limit(Math.round(255 * (1 - (e.clientY - top) / height)), 0, 255),
    ]
  }
  function start(e: PointerEvent<SVGSVGElement>) {
    if (e.button !== 0 || active.current) return
    e.preventDefault()
    const [x, y] = coords(e)
    let i = points.findIndex(([px, py]) => Math.hypot(px - x, py - y) < 10)
    if (i < 0) {
      if (points.length >= maxPoints || points.some(([px]) => Math.abs(px - x) < gap)) return
      i = points.findIndex(([px]) => px > x)
      change([...points.slice(0, i), [x, y], ...points.slice(i)], true)
    }
    select(i)
    e.currentTarget.focus({ preventScroll: true })
    active.current = { index: i, pointer: e.pointerId }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  function drag(e: PointerEvent<SVGSVGElement>) {
    if (active.current?.pointer !== e.pointerId) return
    const [x, y] = coords(e)
    change(movePoint(points, active.current.index, x, y), true)
  }
  function finish() {
    if (!active.current) return
    active.current = null
    commit()
  }
  function keyboard(e: KeyboardEvent<SVGSVGElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const step = e.shiftKey ? 10 : 1
    const horizontal = e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0
    const vertical = e.key === 'ArrowDown' ? -step : e.key === 'ArrowUp' ? step : 0
    if (horizontal || vertical) change(movePoint(points, index, input + horizontal, output + vertical))
    else if (e.key === 'Delete' || e.key === 'Backspace') remove()
    else if (e.key === '[' || e.key === ']')
      select(limit(index + (e.key === '[' ? -1 : 1), 0, points.length - 1))
    else if (e.key === 'Enter') {
      const next = points.findIndex(([x], i) => i > 0 && x - points[i - 1][0] >= 2 * gap)
      if (next > 0 && points.length < maxPoints) {
        const x = Math.round((points[next][0] + points[next - 1][0]) / 2)
        change([...points.slice(0, next), [x, Math.round(curveTable(points)[x])], ...points.slice(next)])
        select(next)
      }
    } else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <div className="curve-editor" data-channel={channel}>
      <div className="curve-header">
        <strong>色调曲线</strong>
        <button
          className="curve-reset"
          disabled={!edit.curves?.[channel]}
          title="还原当前通道"
          onClick={() => {
            change(diagonal)
            select(0)
          }}
        >
          <RotateCcw />
          还原通道
        </button>
      </div>
      <div className="switch curve-modes">
        {channels.map((c) => (
          <button
            key={c}
            aria-pressed={channel === c}
            onClick={() => {
              setChannel(c)
              select(0)
            }}
          >
            <i className={c} />
            {labels[c]}
            {edit.curves?.[c] && <span className="curve-dot" />}
          </button>
        ))}
      </div>
      <div className="curve-grid">
        <svg
          viewBox="0 0 255 255"
          tabIndex={0}
          role="group"
          aria-label="曲线控制点"
          aria-describedby="curve-help"
          onPointerDown={start}
          onPointerMove={drag}
          onPointerUp={finish}
          onPointerCancel={finish}
          onLostPointerCapture={finish}
          onKeyDown={keyboard}
        >
          <path className="curve-histogram" d={histogram} />
          <path className="curve-guide" d="M0 255L255 0" />
          <polyline points={path} className="curve-line" />
          {points.map(([px, py], i) => (
            <circle
              key={i}
              cx={px}
              cy={255 - py}
              r={i === index ? 5 : 4}
              className={i === index ? 'active' : ''}
            />
          ))}
        </svg>
      </div>
      <div className="curve-values">
        <span>
          输入 <b>{input}</b>
        </span>
        <span>
          输出 <b>{output}</b>
        </span>
        <button
          title="删除控制点"
          aria-label="删除控制点"
          disabled={index === 0 || index === points.length - 1}
          onClick={remove}
        >
          <Trash2 />
        </button>
      </div>
      <div id="curve-help">
        点击添加，拖动调整。用方向键微调，Delete 删除。<span>Enter 加点，[ 和 ] 切换控制点。</span>
      </div>
      <div className="curve-presets">
        {Object.entries(presets).map(([name, preset]) => (
          <button
            key={name}
            onClick={() => {
              change(preset)
              select(1)
            }}
          >
            <svg viewBox="0 0 255 255" aria-hidden>
              <polyline
                points={Array.from(curveTable(preset), (y, x) => x + ',' + (255 - y).toFixed()).join(
                  ' ',
                )}
              />
            </svg>
            {name}
          </button>
        ))}
      </div>
      <button
        className="soft curve-all"
        disabled={!edit.curves}
        onClick={() => {
          onEdit({ ...edit, curves: undefined })
          select(0)
        }}
      >
        还原全部曲线
      </button>
    </div>
  )
}
