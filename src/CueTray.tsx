import { useState } from 'react'
import { ArrowUp, ChevronDown, ChevronUp, Sparkle } from 'lucide-react'
import type { Photo } from './engine'
import { Look } from './Filmstrip'
import type { Edit, Tone } from './model'
import { defaultsForTray, variants } from './variants'

export type Tray = 'none' | 'cue' | 'versions' | 'film'
const example = '让阳光暖一点，保留云层细节'

export default function CueTray({
  tray,
  change,
  photo,
  edit,
  setTone,
  notify,
  disabled,
}: {
  tray: Tray
  change: (t: Tray) => void
  photo: Photo
  edit: Edit
  setTone: (t: Tone) => void
  notify: (s: string) => void
  disabled: boolean
}) {
  const [text, setText] = useState('')
  const [choices, setChoices] = useState(defaultsForTray)
  const expanded = tray === 'versions'
  if (tray === 'none' || tray === 'film') return null
  function run() {
    const message = text.trim() || example
    const next = variants(message, edit.tone)
    if (!next) {
      notify('试试「提亮暗部」「暖一点」或「黑白，高对比」')
      return
    }
    setChoices(next)
    setTone(next[0].tone)
    setText('')
    change('versions')
  }
  return (
    <div className="phrase glass" inert={disabled}>
      {expanded && (
        <div className="options" role="group" aria-label="调色方案">
          {choices.map(({ name, tone }) => (
            <Look
              key={name}
              photo={photo}
              geo={edit.geo}
              curves={edit.curves}
              finish={edit.finish}
              tone={tone}
              label={name}
              selected={JSON.stringify(tone) === JSON.stringify(edit.tone)}
              apply={() => setTone(tone)}
            />
          ))}
        </div>
      )}
      <form
        className="command"
        onSubmit={(e) => {
          e.preventDefault()
          run()
          e.currentTarget.querySelector('input')?.blur()
        }}
      >
        <button
          type="button"
          title="片语 · 本地调色指令"
          aria-label="显示片语方案"
          aria-expanded={expanded}
          onClick={() => change(expanded ? 'cue' : 'versions')}
        >
          <Sparkle fill="currentColor" />
        </button>
        <input
          aria-label="片语调色"
          autoComplete="off"
          value={text}
          maxLength={100}
          placeholder={example}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setText('')
              e.currentTarget.blur()
              change('cue')
            }
          }}
        />
        <button
          type="button"
          title={expanded ? '收起方案' : '展开方案'}
          aria-label={expanded ? '收起方案' : '展开方案'}
          onClick={() => change(expanded ? 'cue' : 'versions')}
        >
          {expanded ? <ChevronDown /> : <ChevronUp />}
        </button>
        <button className="submit" aria-label="应用片语" title="本地解析并预览">
          <ArrowUp />
        </button>
      </form>
    </div>
  )
}
