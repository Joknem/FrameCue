import { useLayoutEffect, useState } from 'react'
import { BookmarkPlus, Check, Eye, X } from 'lucide-react'
import { equal, type Edit } from './model'
import { tableOf } from './lut'
import type { TrialProps } from './CueTray'
import { captureStyle, sections, type Section, type Style } from './styles'
import { safeLabel, library, persist } from './styleStore'

export type Shared = TrialProps & { notify: (message: string) => void }
export function useTrial({ photo, edit, preview }: TrialProps, next: Edit) {
  const [dragging, drag] = useState(false),
    [held, peek] = useState(false)
  useLayoutEffect(() => {
    preview({ photo, base: edit, next: held ? edit : next, dragging })
    return () => preview(null)
  }, [photo, edit, next, preview, held, dragging])
  return { drag, held, peek }
}
export function Amount({
  label,
  value,
  change,
  drag,
  reset = 100,
  disabled = false,
}: {
  label: string
  value: number
  change: (v: number) => void
  drag: (v: boolean) => void
  reset?: number
  disabled?: boolean
}) {
  return (
    <label className="strength" style={{ '--value': value + '%' } as React.CSSProperties}>
      {label}
      <output>{value}%</output>
      <input
        type="range"
        min="0"
        max="100"
        value={value}
        aria-label={label}
        disabled={disabled}
        onChange={(e) => change(+e.target.value)}
        onDoubleClick={() => change(reset)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          drag(true)
        }}
        onLostPointerCapture={() => drag(false)}
        onBlur={() => drag(false)}
      />
    </label>
  )
}
export function Actions({
  trial,
  next,
  base,
  apply,
  save,
  disabled,
}: {
  trial: ReturnType<typeof useTrial>
  next: Edit
  base: Edit
  apply: (e: Edit) => void
  save: () => void
  disabled?: boolean
}) {
  const { held, peek } = trial
  const recovered = base.lut && !tableOf(base.lut) && tableOf(next.lut)
  const blocked = disabled || !!(next.lut && !tableOf(next.lut))
  return (
    <div className="cue-bottom trial-bottom">
      <button className="save-preset" onClick={save} disabled={blocked || held}>
        <BookmarkPlus />
        保存为预设
      </button>
      <div className="cue-actions">
        <button
          className="peek"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId)
            peek(true)
          }}
          onLostPointerCapture={() => peek(false)}
          onKeyDown={(e) => {
            if (e.key === ' ') peek(true)
          }}
          onKeyUp={() => peek(false)}
          onBlur={() => peek(false)}
        >
          <Eye />
          按住对比
        </button>
        <button
          className="primary"
          disabled={blocked || held || (!recovered && equal(base, next))}
          onClick={() => apply(next)}
        >
          <Check />
          应用风格
        </button>
      </div>
    </div>
  )
}

export function SavePreset({
  edit,
  cancel,
  done,
  notify,
}: {
  edit: Edit
  cancel: () => void
  done: (style: Style) => void
  notify: Shared['notify']
}) {
  const [name, label] = useState(''),
    [group, category] = useState('我的风格')
  const [parts, select] = useState<Section[]>(() => [
    'light',
    'color',
    'curves',
    'mix',
    'grade',
    'wb',
    ...(edit.texture ? ['texture' as const] : []),
    ...(edit.lut ? ['lut' as const] : []),
  ])
  return (
    <form
      className="cue-panel preset-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!safeLabel(name) || !parts.length) return
        const style: Style = {
          id: crypto.randomUUID(),
          name: safeLabel(name),
          group: safeLabel(group) || '我的风格',
          note: '自定义预设',
          kind: 'custom',
          patch: captureStyle(edit, parts),
        }
        try {
          const book = library()
          persist({ ...book, styles: [style, ...book.styles] })
          done(style)
          notify('已保存到风格库 · 我的')
        } catch {
          notify('保存失败，请检查本机存储空间')
        }
      }}
    >
      <div className="ai-heading">
        <BookmarkPlus />
        <strong>保存为预设</strong>
        <button type="button" aria-label="取消保存" onClick={cancel}>
          <X />
        </button>
      </div>
      <div className="cue-scroll">
        <label>
          预设名称
          <input
            placeholder="给这组色彩起个名字"
            autoFocus
            value={name}
            maxLength={32}
            onChange={(e) => label(e.target.value)}
          />
        </label>
        <label>
          分组
          <input value={group} maxLength={32} onChange={(e) => category(e.target.value)} />
        </label>
        <h4>包含的调整</h4>
        <div className="part-grid">
          {(Object.keys(sections) as Section[]).map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={parts.includes(k)}
                onChange={(e) => select(e.target.checked ? [...parts, k] : parts.filter((p) => p !== k))}
              />
              {sections[k]}
            </label>
          ))}
        </div>
        <p>仅保存勾选的参数。构图和照片不会写入预设。未勾选的项目在套用时保留原值。</p>
      </div>
      <div className="cue-bottom">
        <div className="cue-actions">
          <button type="button" onClick={cancel}>
            取消
          </button>
          <button className="primary" disabled={!safeLabel(name) || !parts.length}>
            保存预设
          </button>
        </div>
      </div>
    </form>
  )
}
