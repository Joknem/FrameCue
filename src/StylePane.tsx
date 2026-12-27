import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Download, Images, Layers, Star, Trash2, Upload, X, RotateCcw } from 'lucide-react'
import { develop, paint, type Photo } from './engine'
import { equal, type Edit } from './model'
import { clearTexture, hasTexture, type Texture } from './texture'
import { tableOf, lutAmount } from './lut'
import { blendStyle, builtins, stocks, type Style } from './styles'
import { library, persist, hydrate, importStyle, exportStyle, type Library } from './styleStore'
import { useTrial, Actions, Amount, SavePreset, type Shared } from './Trial'

const tabs = { film: '胶片', look: '经典', lut: 'LUT', custom: '我的', stars: '收藏' }
type Tab = keyof typeof tabs
const textures = { grain: '颗粒', size: '颗粒大小', bloom: '柔光', halation: '红晕' }
type TileProps = {
  photo: Photo
  base: Edit
  style: Style
  selected: boolean
  star: boolean
  pick: () => void
  hover: (style?: Style) => void
}
function Tile({ photo, base, style, selected, star, pick, hover }: TileProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const [error, fail] = useState(false)
  useEffect(() => {
    const el = ref.current!
    let alive = true
    const observer = new IntersectionObserver((entries) => {
      if (!entries[0].isIntersecting) return
      observer.disconnect()
      void hydrate(style.patch.lut).then((ready) => {
        if (!alive) return
        fail(!ready)
        if (ready) paint(el, develop(photo.thumb, blendStyle(base, style.patch, 1)))
      })
    })
    observer.observe(el)
    return () => {
      alive = false
      observer.disconnect()
    }
  }, [photo, base, style])
  useLayoutEffect(() => {
    if (selected) ref.current?.parentElement?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [selected])
  return (
    <button
      aria-pressed={selected}
      title={style.name + ' · ' + style.note}
      onClick={pick}
      onPointerEnter={(e) => {
        if (e.pointerType === 'mouse') hover(style)
      }}
      onPointerLeave={() => hover()}
    >
      <canvas ref={ref} aria-hidden />
      {selected && (
        <i>
          <Check />
        </i>
      )}
      {star && <Star className="tile-star" fill="currentColor" />}
      <span>{error ? '缺少 LUT' : style.name}</span>
    </button>
  )
}
type Props = Shared & { dock: HTMLDivElement | null; seed?: string; match: () => void }
export default function StylePane(props: Props) {
  const { photo, edit, close, apply, notify, dock, seed, match } = props
  const [book, update] = useState(library)
  const [tab, category] = useState<Tab>(seed ? 'look' : 'film')
  const [selected, select] = useState<Style | undefined>(() => builtins.find((s) => s.id === seed))
  const [hovered, over] = useState<Style>()
  const timer = useRef<number | undefined>(undefined)
  const [amount, strength] = useState(100),
    [lock, lockExp] = useState(false),
    [wb, lockWB] = useState(false)
  const [adjust, tweak] = useState<Partial<Texture>>({}),
    [lut, setLut] = useState<number>()
  const [group, filter] = useState(''),
    [saving, save] = useState(false),
    [confirm, del] = useState(false)
  const [busy, wait] = useState(false),
    [error, warn] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const request = useRef(0)
  useEffect(
    () => () => {
      clearTimeout(timer.current)
      request.current++
    },
    [],
  )
  const groups = Array.from(new Set(book.styles.filter((s) => s.kind === 'custom').map((s) => s.group)))
  const list = [...stocks, ...builtins, ...book.styles].filter((s) =>
    tab === 'stars'
      ? book.stars.includes(s.id)
      : s.kind === tab && (tab !== 'custom' || !group || s.group === group),
  )
  const style = hovered ?? selected
  const star = !!selected && book.stars.includes(selected.id)
  const removable = selected?.kind === 'custom' || selected?.kind === 'lut'
  const defaults = style?.patch.parts.includes('texture') ? style.patch.texture : edit.texture
  const texture = useMemo(
    () => ({ ...clearTexture, ...defaults, ...(hovered ? {} : adjust) }),
    [defaults, adjust, hovered],
  )
  const current = useMemo(() => {
    const patch = style?.patch
    if (!patch) return { ...edit, texture: hasTexture(texture) ? texture : undefined }
    if (hovered || !Object.keys(adjust).length) return blendStyle(edit, patch, amount / 100, lock, wb)
    return blendStyle(
      edit,
      { ...patch, parts: [...patch.parts, 'texture'], texture },
      amount / 100,
      lock,
      wb,
    )
  }, [style, edit, amount, lock, wb, texture, hovered, adjust])
  const next = useMemo(() => {
    const link = current.lut
    if (!link || lut === undefined || hovered || (style && amount === 0)) return current
    return { ...current, lut: lut ? lutAmount(link, lut) : undefined }
  }, [current, lut, hovered, style, amount])
  const trial = useTrial(props, next)
  const missing = !!next.lut && !tableOf(next.lut)
  const modified = !equal(edit, next)
  function hover(s?: Style) {
    clearTimeout(timer.current)
    over(undefined)
    if (s && s !== selected && !busy && !saving && !confirm && (!s.patch.lut || tableOf(s.patch.lut)))
      timer.current = window.setTimeout(() => over(s), 190)
  }
  function commit(value: Library) {
    try {
      persist(value)
      update(value)
      return true
    } catch {
      warn('风格库写入失败，请检查本机空间')
      return false
    }
  }
  function choose(s?: Style) {
    hover()
    del(false)
    warn('')
    tweak({})
    setLut(undefined)
    strength(100)
    select(s)
  }
  async function pick(s: Style) {
    const id = ++request.current
    const ready = await hydrate(s.patch.lut)
    if (id !== request.current) return
    if (!ready) {
      warn('请重新导入缺失的 LUT')
      return
    }
    choose(s)
  }
  async function add(file?: File) {
    if (!file || busy) return
    const id = ++request.current
    warn('')
    wait(true)
    hover()
    try {
      const s = await importStyle(file)
      if (id !== request.current) return
      if (!commit({ ...book, styles: [s, ...book.styles.filter((v) => v.id !== s.id)] })) return
      category(s.kind)
      filter('')
      choose(s)
      if (s.kind === 'lut' && edit.lut && edit.lut.key === s.patch.lut?.key && !tableOf(edit.lut))
        strength(edit.lut.amount)
      notify('已导入 ' + s.name)
    } catch (e) {
      warn(e instanceof Error && !(e instanceof SyntaxError) ? e.message : '无法读取风格文件')
    } finally {
      wait(false)
    }
  }
  function remove() {
    if (!selected || !removable) return
    if (
      !commit({
        styles: book.styles.filter((s) => s.id !== selected.id),
        stars: book.stars.filter((id) => id !== selected.id),
      })
    )
      return
    choose()
  }
  if (saving)
    return (
      <>
        {dock &&
          createPortal(
            <div className="empty-shelf saving-hint">保存当前试调 · 返回后仍可继续调整</div>,
            dock,
          )}
        <SavePreset
          edit={next}
          notify={notify}
          cancel={() => save(false)}
          done={(s) => {
            update({ ...book, styles: [s, ...book.styles] })
            save(false)
          }}
        />
      </>
    )
  const pickFile = () => input.current?.click()
  const note = style?.note ?? '在下方试选风格，或直接微调胶片质感。'
  return (
    <aside
      className="cue-panel styles-pane"
      aria-label="风格库"
      onDragOver={(e) => {
        e.preventDefault()
        e.stopPropagation()
      }}
      onDrop={(e) => {
        e.preventDefault()
        e.stopPropagation()
        void add(e.dataTransfer.files[0])
      }}
    >
      <input
        ref={input}
        type="file"
        accept=".cube,.fcpreset"
        hidden
        aria-label="导入风格文件"
        onChange={(e) => {
          void add(e.target.files?.[0])
          e.target.value = ''
        }}
      />
      <div className="ai-heading">
        <Layers />
        <strong>风格库</strong>
        <button className="provider" onClick={pickFile} disabled={busy} title="导入 .cube 或 .fcpreset">
          <Upload />
          {busy ? '导入中' : '导入'}
        </button>
        <button onClick={close} aria-label="退出风格库" title="退出风格库 (Esc)">
          <X />
        </button>
      </div>
      <div className="cue-scroll">
        <div className="style-tabs">
          {(Object.keys(tabs) as Tab[]).map((k) => (
            <button
              key={k}
              aria-pressed={tab === k}
              disabled={busy}
              onClick={() => {
                category(k)
                filter('')
                hover()
                del(false)
              }}
            >
              {tabs[k]}
            </button>
          ))}
        </div>
        {tab === 'custom' && groups.length > 0 && (
          <select aria-label="分组" value={group} onChange={(e) => filter(e.target.value)}>
            <option value="">全部分组</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
        {tab === 'lut' && <p>支持 2–65 阶 3D .cube，使用 sRGB 创意 LUT。可拖到此处导入。</p>}
        <div className="style-summary">
          <div className="style-row">
            <strong>{style?.name ?? '当前调整'}</strong>
            {selected && (
              <button
                aria-label={star ? '取消收藏' : '收藏风格'}
                aria-pressed={star}
                disabled={busy}
                onClick={() =>
                  commit({
                    ...book,
                    stars: star
                      ? book.stars.filter((id) => id !== selected.id)
                      : [...book.stars, selected.id],
                  })
                }
              >
                <Star fill={star ? 'currentColor' : 'none'} />
              </button>
            )}
            {selected && (
              <button
                title="导出预设文件"
                aria-label="导出预设"
                onClick={() =>
                  void exportStyle(selected)
                    .then((ok) => {
                      if (ok) notify('已导出预设')
                    })
                    .catch(() => warn('预设导出失败，请检查目标位置'))
                }
              >
                <Download />
              </button>
            )}
            {removable && (
              <button aria-label="从风格库移除" disabled={busy} onClick={() => del(!confirm)}>
                <Trash2 />
              </button>
            )}
            {(selected || modified) && (
              <button title="回到本次试调前" aria-label="还原试调" onClick={() => choose()}>
                <RotateCcw />
              </button>
            )}
          </div>
          <p>{style?.kind === 'custom' ? style.group + ' · ' + note : note}</p>
          {confirm && (
            <div className="style-row confirm">
              <span>从库中移除？</span>
              <button onClick={() => del(false)}>取消</button>
              <button disabled={busy} onClick={remove}>
                移除
              </button>
            </div>
          )}
        </div>
        {error && <p role="alert">{error}</p>}
        {style && (
          <>
            <Amount label="风格强度" value={amount} change={strength} drag={trial.drag} />
            {style.kind !== 'lut' && (
              <div className="part-grid">
                <label title="胶片默认保留曝光">
                  <input
                    type="checkbox"
                    checked={lock || style.kind === 'film'}
                    disabled={style.kind === 'film'}
                    onChange={(e) => lockExp(e.target.checked)}
                  />
                  保留曝光
                </label>
                <label>
                  <input type="checkbox" checked={wb} onChange={(e) => lockWB(e.target.checked)} />
                  保留白平衡
                </label>
              </div>
            )}
          </>
        )}
        {current.lut && (
          <div className="style-block">
            <div className="style-row">
              <strong>
                {missing
                  ? '缺少 LUT'
                  : (book.styles.find((s) => s.kind === 'lut' && s.patch.lut?.key === current.lut?.key)
                      ?.name ?? '已嵌入 LUT')}
              </strong>
              <button
                disabled={!!style && amount === 0}
                onClick={() => setLut(lut === 0 ? undefined : 0)}
              >
                {lut === 0 ? '恢复' : '移除 LUT'}
              </button>
            </div>
            {missing ? (
              <p role="alert">请重新导入原 .cube 或移除后应用。</p>
            ) : (
              style?.kind !== 'lut' && (
                <Amount
                  label="LUT 强度"
                  value={next.lut?.amount ?? 0}
                  change={setLut}
                  drag={trial.drag}
                />
              )
            )}
          </div>
        )}
        <div className="style-block">
          <div className="style-row">
            <strong>胶片质感</strong>
            {style && amount < 100 && <small>随风格强度混合</small>}
            <button onClick={() => tweak(hasTexture(texture) ? clearTexture : {})}>
              {hasTexture(texture) ? '清除' : '恢复默认'}
            </button>
          </div>
          {(Object.keys(textures) as (keyof Texture)[]).map((k) => (
            <Amount
              key={k}
              label={textures[k]}
              value={texture[k]}
              disabled={k === 'size' && !texture.grain}
              reset={defaults?.[k] ?? clearTexture[k]}
              change={(v) => tweak((prev) => ({ ...prev, [k]: v }))}
              drag={trial.drag}
            />
          ))}
        </div>
        <button className="match-link" onClick={match}>
          <Images />
          参考图匹配 <kbd>M</kbd>
        </button>
      </div>
      <Actions
        trial={trial}
        next={next}
        base={edit}
        apply={apply}
        save={() => save(true)}
        disabled={busy || !!hovered}
      />
      {dock &&
        createPortal(
          list.length ? (
            <div
              className="looks shelf"
              key={tab + group}
              onWheel={(e) => {
                if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY
              }}
            >
              {list.map((s) => (
                <Tile
                  key={s.id}
                  style={s}
                  selected={selected?.id === s.id}
                  star={book.stars.includes(s.id)}
                  photo={photo}
                  base={edit}
                  pick={() => {
                    if (!busy) void pick(s)
                  }}
                  hover={hover}
                />
              ))}
            </div>
          ) : (
            <button
              className="empty-shelf"
              onClick={tab === 'stars' ? () => category('film') : pickFile}
            >
              {tab === 'stars' ? (
                <>
                  <Star />
                  选择风格后点击星标收藏
                </>
              ) : (
                <>
                  <Upload />
                  {tab === 'lut' ? '导入 .cube 文件' : '导入 .fcpreset 或保存当前调整'}
                </>
              )}
            </button>
          ),
          dock,
        )}
    </aside>
  )
}
