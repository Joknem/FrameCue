import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import {
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  FolderOpen,
  Images,
  Minus,
  Square,
  Camera,
  Columns2,
  Scan,
  Share,
  Redo2,
  Undo2,
  Sun,
  Moon,
  X,
  ImagePlus,
  LoaderCircle,
  Aperture,
  FileDown,
  FileUp,
} from 'lucide-react'
import { empty, initial, transition, equal, cropRect, type Edit } from './model'
import type { Photo } from './engine'
import {
  accepted,
  loadShot,
  type Poster,
  load,
  exportPhoto,
  exportRecipe,
  type ExportOptions,
} from './io'
import { parseRecipe } from './recipe'
import Canvas, { QuickPreview } from './Canvas'
import type { Draft } from './CueTray'
import Studio, { type Mode } from './Studio'
import { hydrate } from './styleStore'
import Panel, { groups } from './Panel'
import Gallery from './Gallery'
import { identify, isWarm, clearWorkingFrames } from './io'
import { preload, clearPreviews } from './previews'
import { demoTone } from './variants'

import type { Picker } from './ColorPanel'
import { Slider } from './Slider'
import { useNativeFrame, win } from './native'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { isTauri } from '@tauri-apps/api/core'
import { organize, webAsset, noPick, type Pick, type Shot } from './library'
import { folder } from './folder'
import { readRecords, restore, autoSave, markShot, waitForWrites, type Records } from './records'

function ExportDialog({
  photo,
  edit,
  close,
  notify,
}: {
  photo: Photo
  edit: Edit
  close: () => void
  notify: (msg: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [opts, setOpts] = useState<ExportOptions>({ format: 'jpg', quality: 95, size: 0 })
  const [progress, setProgress] = useState('正在导出')
  const [saving, setSaving] = useState(false),
    [error, setError] = useState('')
  useEffect(() => {
    dialog.current?.showModal()
  }, [])
  const { width, height } = cropRect(photo.full.width, photo.full.height, edit.geo)
  const edge = Math.max(width, height)
  const f = opts.size ? Math.min(1, opts.size / edge) : 1
  async function submit() {
    if (saving) return
    setProgress('正在导出')
    setSaving(true)
    setError('')
    try {
      await new Promise((resolve) => setTimeout(resolve, 40))
      const done = await exportPhoto(photo, edit, opts, setProgress)
      if (done) {
        close()
        notify('已生成 ' + (opts.format === 'jpg' ? 'JPEG' : 'PNG') + ' 副本')
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '无法导出，请重试')
    } finally {
      setSaving(false)
    }
  }
  return (
    <dialog
      className="export-dialog"
      ref={dialog}
      aria-label="导出照片"
      onCancel={(e) => {
        e.preventDefault()
        if (!saving) close()
      }}
    >
      <div className="dialog-title">
        <h2>导出照片</h2>
        <button aria-label="关闭" disabled={saving} onClick={close}>
          <X />
        </button>
      </div>
      <p>
        {photo.name.replace(/\.[^.]+$/, '')}-FrameCue.{opts.format}
      </p>
      <div className="switch" inert={saving}>
        {(['jpg', 'png'] as const).map((format) => (
          <button
            key={format}
            aria-pressed={opts.format === format}
            onClick={() => setOpts({ ...opts, format })}
          >
            {format === 'jpg' ? 'JPEG' : 'PNG'}
          </button>
        ))}
      </div>
      <div inert={saving} style={{ display: 'contents' }}>
        {opts.format === 'jpg' && (
          <Slider
            label="画质"
            value={opts.quality}
            min={20}
            max={100}
            display={opts.quality + '%'}
            onValue={(quality) => setOpts({ ...opts, quality })}
          />
        )}
        <label className="export-size">
          长边
          <select value={opts.size} onChange={(e) => setOpts({ ...opts, size: +e.target.value })}>
            <option value="0">原始尺寸</option>
            {[4096, 2560, 2048, 1600, 1080]
              .filter((n) => n < edge)
              .map((n) => (
                <option key={n} value={n}>
                  {n} px
                </option>
              ))}
          </select>
        </label>
      </div>
      <div className="exp-note">
        {Math.max(1, Math.round(width * f))} × {Math.max(1, Math.round(height * f))} px · sRGB · 不含原始
        EXIF
      </div>
      {!!error && <div role="alert">{error}</div>}
      <div className="dialog-actions">
        <button disabled={saving} onClick={close}>
          取消
        </button>
        <button className="primary" onClick={submit} disabled={saving}>
          {saving ? (
            <>
              <LoaderCircle className="spin" />
              {progress}
            </>
          ) : (
            '导出副本'
          )}
        </button>
      </div>
    </dialog>
  )
}

export default function App() {
  const nativeControls = useNativeFrame()
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [library, setLibrary] = useState<{ shots: Shot[]; records: Records }>({
    shots: [],
    records: new Map(),
  })
  const { shots, records } = library
  const [at, setAt] = useState(0)
  const [state, dispatch] = useReducer(transition, initial(empty))
  const [compare, setCompare] = useState(false),
    [focus, setFocus] = useState(false),
    [crop, setCrop] = useState(false)
  const [album, setAlbum] = useState(library)
  const [albumId, nextAlbum] = useReducer((n: number) => n + 1, 0)
  const [browse, setBrowse] = useState(false)
  const [revision, refresh] = useReducer((n: number) => n + 1, 0)
  const [film, setFilm] = useState(true)
  const [right, setRight] = useState(true)
  const [hideGroup, setHideGroup] = useState<keyof typeof groups | null>(null)
  const [clipboard, setClipboard] = useState<Edit>()
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem('fc:theme') === 'light'
    } catch {
      return false
    }
  })
  const [exporting, setExporting] = useState(false),
    [info, setInfo] = useState(false)
  const [busy, setBusy] = useState('准备工作区'),
    [drag, setDrag] = useState(false),
    [notice, setNotice] = useState('')
  const [jpg, setJpg] = useState<Photo | null>(null)
  const [poster, setPoster] = useState<Poster>()
  const [failed, setFailed] = useState(false)
  const [mark, setMark] = useState(noPick)
  const [status, setStatus] = useState('')
  const hist = useRef<HTMLCanvasElement>(null),
    input = useRef<HTMLInputElement>(null),
    directory = useRef<HTMLInputElement>(null),
    recipe = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController | null>(null),
    timeout = useRef<number | undefined>(undefined)
  const [rgb, setRgb] = useState(true)
  const [warnings, setWarnings] = useState({ shadows: false, highlights: false })
  const [picker, setPicker] = useState<Picker>(null)
  const [mode, setMode] = useState<Mode | null>(null)
  const [dock, setDock] = useState<HTMLDivElement | null>(null)
  const [seed, setSeed] = useState<string>()
  const assistant = mode !== null
  const [draft, setDraft] = useState<Draft | null>(null)
  const edit = state.now
  const trial = assistant && draft?.photo === photo && draft.base === edit ? draft : null
  const toggleAssistant = () => openStudio(mode === 'cue' ? null : 'cue')
  function openStudio(next: Mode | null, id?: string) {
    setHideGroup(null)
    setInfo(false)
    setPicker(null)
    setCrop(false)
    setFocus(false)
    setCompare(false)
    setDraft(null)
    setSeed(id)
    setMode(next)
  }
  const shot = shots[at]
  const locked = browse || !!busy || failed || !!jpg
  const notify = useCallback((message: string) => {
    setNotice(message)
    clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => setNotice(''), 3300)
  }, [])
  const begin = useCallback(() => {
    setMode(null)
    setDraft(null)
    request.current?.abort()
    const ctrl = new AbortController()
    request.current = ctrl
    setInfo(false)
    setPicker(null)
    return ctrl.signal
  }, [])
  const lastStep = useRef(-500)
  const navigation = useRef(0)
  const show = useCallback(
    async (collection: typeof library, index: number) => {
      const signal = begin()
      const recent = lastStep.current + 240 > performance.now()
      lastStep.current = performance.now()
      navigation.current = index
      setBrowse(false)
      setHideGroup(null)
      const current = collection.shots[index]
      setPoster(undefined)
      setLibrary(collection)
      if (!current) {
        clearWorkingFrames()
        clearPreviews()
        setAlbum(collection)
      }
      setAt(index)
      setJpg(null)
      setCompare(false)
      setFailed(false)
      const entry = current && collection.records.get(current.key)
      setMark(entry?.mark ?? noPick)
      setStatus('')
      setBusy(current ? '正在载入 ' + current.image.name : '准备工作区')
      try {
        if (current && !isWarm(current) && recent) {
          // Let arrow repeats settle before starting a CPU-heavy decode.
          await new Promise((resolve) => setTimeout(resolve, 105))
          signal.throwIfAborted()
        }
        const loaded = current ? await loadShot(current, signal, setPoster) : await load(null, signal)
        signal.throwIfAborted()
        if (current) loaded.id = current.key
        const base = entry ? restore(entry, loaded) : { ...empty, tone: demoTone }
        const ready = await hydrate(base.lut)
        signal.throwIfAborted()
        if (!ready) notify('本机缺少这张照片的 LUT，请到风格库重新导入')
        setPoster(undefined)
        setPhoto(loaded)
        setMark(entry?.mark ?? noPick)
        setStatus(entry?.status ?? '')
        dispatch({ kind: 'load', edit: base })
      } catch (e) {
        if (signal.aborted) return
        setFailed(true)
        notify(e instanceof Error ? e.message : '照片加载失败')
      } finally {
        if (!signal.aborted) setBusy('')
      }
    },
    [begin, notify],
  )
  useEffect(() => {
    void show({ shots: [], records: new Map() }, 0)
    const unlisten = isTauri()
      ? getCurrentWindow().onCloseRequested(async () => {
          await waitForWrites()
        })
      : null
    return () => {
      request.current?.abort()
      clearTimeout(timeout.current)
      void unlisten?.then((f) => f())
    }
  }, [show])
  useEffect(() => {
    if (directory.current) directory.current.setAttribute('webkitdirectory', '')
  }, [])
  useEffect(() => {
    if (shot && !browse) return preload(shots, at)
  }, [shots, at, browse, shot])
  const openAssets = async (files?: File[]) => {
    const signal = begin()
    setBusy('正在读取照片')
    try {
      const assets = files ? files.map(webAsset) : await folder(signal)
      if (!assets) return
      signal.throwIfAborted()
      await waitForWrites()
      const items = await organize(assets, signal, assets.length > 100)
      if (!items.length) throw Error('没有找到可打开的照片')
      const entries = await readRecords(items, signal)
      signal.throwIfAborted()
      const next = { shots: items, records: entries }
      clearPreviews()
      clearWorkingFrames()
      nextAlbum()
      setAlbum(next)
      setFocus(false)
      setJpg(null)
      setCompare(false)
      setCrop(false)
      setFilm(true)
      setFailed(false)
      if (items.length > 1 || !files || files[0]?.webkitRelativePath) {
        setPhoto(null)
        setLibrary({ shots: [], records: entries })
        setAt(0)
        setBrowse(true)
      } else await show(next, 0)
    } catch (e) {
      if (!signal.aborted) notify(e instanceof Error ? e.message : '读取失败，请检查文件夹权限')
    } finally {
      if (!signal.aborted) setBusy('')
    }
  }
  function open(list: FileList | null) {
    if (list?.length) void openAssets(Array.from(list))
  }
  function openFolder() {
    if (isTauri()) void openAssets()
    else directory.current?.click()
  }
  function go(i: number) {
    if (i >= 0 && i < shots.length && (navigation.current !== i || failed)) void show(library, i)
  }
  function back() {
    if (!album.shots.length) return
    begin()
    setBusy('')
    setJpg(null)
    setCompare(false)
    setFailed(false)
    setFocus(false)
    setBrowse(true)
  }
  function galleryRate(s: Shot, patch: Partial<Pick>) {
    const entry = album.records.get(s.key)!
    const next = { ...entry.mark, ...patch }
    markShot(s, entry, next, identify, (message) => {
      if (currentKey.current === s.key) setStatus(message)
      if (message.includes('失败') || message.includes('异常')) notify(message)
    })
    if (s === shot) setMark(next)
    refresh()
  }
  async function toggleCamera() {
    if (jpg) {
      setJpg(null)
      return
    }
    if (!shot?.jpeg || busy) return
    const signal = begin()
    setBusy('正在载入相机直出')
    setCompare(false)
    try {
      const file = await shot.jpeg.file()
      signal.throwIfAborted()
      const loaded = await load(file, signal)
      if (!signal.aborted) setJpg(loaded)
    } catch {
      if (!signal.aborted) notify('无法读取配对的 JPEG')
    } finally {
      if (!signal.aborted) setBusy('')
    }
  }
  const currentKey = useRef('')
  currentKey.current = shot?.key ?? ''
  useEffect(() => {
    if (!shot || !photo || photo.id !== shot.key || state.start || locked) return
    const entry = records.get(shot.key)!
    if (equal(entry.edit ?? empty, edit) && entry.mark === mark) return
    autoSave(shot, entry, photo, edit, mark, (message) => {
      if (currentKey.current === shot.key) setStatus(message)
      if (message.includes('失败')) notify(message)
    })
  }, [shot, photo, mark, edit, state.start, records, locked, notify])
  function rate(patch: Partial<Pick>) {
    if (shot && !failed && !jpg) galleryRate(shot, patch)
  }
  function onEdit(next: Edit, preview = false) {
    if (!locked) dispatch({ kind: preview ? 'preview' : 'set', edit: next })
  }
  async function saveEdit() {
    if (!photo || locked) return
    setInfo(false)
    try {
      if (await exportRecipe(photo, edit, shot ? records.get(shot.key)?.text : undefined))
        notify('已保存编辑记录')
    } catch {
      notify('保存失败，请检查文件名和目标位置')
    }
  }
  async function readEdit(file: File) {
    if (!photo || locked) return
    const id = request.current
    try {
      if (file.size > 65536) throw Error('编辑记录文件过大')
      const text = await file.text()
      const next = parseRecipe(text, photo)
      const meta = JSON.parse(text)
      if (shot && meta.bytes !== undefined && meta.bytes !== shot.image.size)
        throw Error('原片大小不匹配')
      const ready = await hydrate(next.lut)
      if (id !== request.current) return
      onEdit(next)
      if (
        meta.mark &&
        Number.isInteger(meta.mark.stars) &&
        meta.mark.stars >= 0 &&
        meta.mark.stars <= 5 &&
        ['', 'yes', 'no'].includes(meta.mark.flag)
      )
        rate({ stars: meta.mark.stars, flag: meta.mark.flag })
      notify(ready ? '已恢复编辑记录' : '记录已恢复，请到风格库补充缺失的 LUT')
    } catch (e) {
      notify(e instanceof Error ? e.message : '无法读取编辑记录')
    }
  }
  const displayed = jpg ?? photo
  const box = displayed
    ? cropRect(displayed.full.width, displayed.full.height, jpg ? empty.geo : edit.geo)
    : null
  const portrait = !!box && box.width <= box.height
  const viewing = trial
    ? trial.next
    : hideGroup
      ? { ...edit, tone: { ...edit.tone, ...groups[hideGroup] } }
      : edit
  function paste() {
    if (clipboard && !locked) {
      onEdit({ ...clipboard, geo: edit.geo })
      notify('已粘贴调色 · 保留当前构图')
    }
  }
  function copy() {
    setClipboard(edit)
    notify('已复制调整 · 可粘贴到下一张')
  }
  const toggleFocus = () => {
    setInfo(false)
    setPicker(null)
    setFocus((v) => !v)
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        exporting ||
        e.isComposing ||
        (e.target instanceof HTMLInputElement && e.target.type !== 'range')
      )
        return
      const k = e.key.toLowerCase(),
        cmd = e.metaKey || e.ctrlKey
      if (cmd && k === 'o' && !busy) {
        e.preventDefault()
        if (e.shiftKey) openFolder()
        else input.current?.click()
        return
      }
      if (browse || e.target instanceof HTMLSelectElement) return
      if (state.start && (k === 'arrowleft' || k === 'arrowright' || k === 'escape')) return
      if (k === 'escape') {
        if (assistant && !info && !focus) {
          setMode(null)
          return
        }
        if (picker) {
          setPicker(null)
          return
        }
        if (!focus && !compare && !info && !jpg && !drag) {
          if (crop) setCrop(false)
          else back()
          return
        }
        setFocus(false)
        setCompare(false)
        setInfo(false)
        setDrag(false)
        setJpg(null)
        return
      }
      if (!cmd && !(e.target instanceof HTMLInputElement) && (k === 'arrowleft' || k === 'arrowright')) {
        e.preventDefault()
        go(navigation.current + (k === 'arrowleft' ? -1 : 1))
        return
      }
      if (!cmd && shot && !jpg) {
        if (/^[0-5]$/.test(k)) {
          rate({ stars: Number(k) })
          return
        }
        if ((k === 'p' || k === 'x') && !e.repeat) {
          const flag = k === 'p' ? 'yes' : 'no'
          rate({ flag: mark.flag === flag ? '' : flag })
          return
        }
      }
      if (!cmd && k === 'g' && !e.repeat && mode !== 'style') {
        setFilm((v) => !v)
        return
      }
      if (!displayed || busy) return
      if (
        !cmd &&
        !e.repeat &&
        (k === 'f' ||
          (k === 'tab' &&
            !e.shiftKey &&
            (e.target === document.body ||
              focus ||
              (e.target instanceof HTMLButtonElement && !e.target.matches(':focus-visible')))))
      ) {
        e.preventDefault()
        toggleFocus()
      }
      if (!cmd && k === 'j' && !e.repeat) void toggleCamera()
      if (locked) return
      if (!cmd && !e.repeat && !state.start && (k === 's' || k === 'm')) {
        const next = k === 's' ? 'style' : 'match'
        openStudio(mode === next ? null : next)
        return
      }
      if (!cmd && k === 'a' && !e.repeat && !state.start) {
        toggleAssistant()
        return
      }
      if (assistant && !cmd && k === 'y') {
        notify('按住「对比」查看调整前')
        return
      }
      if (assistant && cmd) {
        if (['e', 's', 'v', 'z'].includes(k)) {
          e.preventDefault()
          notify('请先应用方案或退出试调')
        }
        return
      }
      if (cmd && k === 'c') {
        e.preventDefault()
        copy()
        return
      }
      if (cmd && k === 'v') {
        e.preventDefault()
        paste()
        return
      }
      if (!cmd && k === 'w' && !e.repeat) {
        const both = !(warnings.shadows && warnings.highlights)
        setWarnings({ shadows: both, highlights: both })
      }
      if (cmd && k === 's') {
        e.preventDefault()
        void saveEdit()
      } else if (cmd && k === 'z') {
        e.preventDefault()
        dispatch({ kind: e.shiftKey ? 'redo' : 'undo' })
      } else if (cmd && k === 'e') {
        e.preventDefault()
        setExporting(true)
      } else if (!cmd && k === 'y') setCompare((v) => !v)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  const brand = (
    <div className="head-side" data-tauri-drag-region>
      <div className="brand">
        <Scan size={25} strokeWidth={1.8} />
        <span>FrameCue</span>
      </div>
      <i className="divider" />
      {album.shots.length > 0 && !browse ? (
        <button className="back-library" onClick={back}>
          <ChevronLeft />
          图库
        </button>
      ) : null}
      <button
        disabled={!!busy}
        className="open-button"
        title="打开照片 (⌘/Ctrl O)"
        aria-label="打开"
        onClick={() => input.current?.click()}
      >
        <Images />
        <span>打开</span>
      </button>
      <button
        className="open-folder"
        disabled={!!busy}
        title="打开文件夹 (⌘/Ctrl ⇧ O)"
        aria-label="打开文件夹"
        onClick={openFolder}
      >
        <FolderOpen />
        <span>文件夹</span>
      </button>
    </div>
  )
  const controls = nativeControls && win && (
    <div className="win-controls">
      <button aria-label="最小化" onClick={() => win?.minimize()}>
        <Minus />
      </button>
      <button aria-label="最大化或还原" onClick={() => win?.toggleMaximize()}>
        <Square />
      </button>
      <button aria-label="关闭窗口" onClick={() => win?.close()}>
        <X />
      </button>
    </div>
  )
  return (
    <main
      className={'app' + (light ? ' light' : '') + (focus ? ' focused' : '')}
      onDragOver={(e) => {
        e.preventDefault()
        if (!exporting && mode !== 'style' && mode !== 'match') setDrag(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrag(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDrag(false)
        if (!exporting && mode !== 'style' && mode !== 'match') open(e.dataTransfer.files)
      }}
    >
      <input
        type="file"
        ref={input}
        multiple
        hidden
        accept={accepted}
        aria-label="打开照片"
        onChange={(e) => {
          open(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        type="file"
        hidden
        multiple
        ref={directory}
        aria-label="照片文件夹"
        onChange={(e) => {
          open(e.target.files)
          e.target.value = ''
        }}
      />
      <input
        type="file"
        ref={recipe}
        hidden
        accept=".json"
        aria-label="读取编辑记录"
        onChange={(e) => {
          const file = e.target.files?.[0]
          if (file) void readEdit(file)
          e.target.value = ''
        }}
      />
      {!!album.shots.length && (
        <Gallery
          key={albumId}
          shots={album.shots}
          records={album.records}
          current={shot}
          visible={browse}
          brand={brand}
          controls={controls}
          windows={nativeControls}
          revision={revision}
          open={openFolder}
          edit={(list, i) => void show({ shots: list, records: album.records }, i)}
          rate={galleryRate}
        />
      )}
      <header
        hidden={focus || browse}
        className={nativeControls ? 'topbar windows' : 'topbar'}
        data-tauri-drag-region
      >
        {brand}
        <div className="document">
          {shots.length > 1 && (
            <button disabled={!at} aria-label="上一张" onClick={() => go(at - 1)}>
              <ChevronLeft />
            </button>
          )}
          <button
            className="title"
            disabled={!photo || !!busy || failed}
            aria-expanded={info}
            onClick={() => setInfo(!info)}
          >
            <span>{shot?.image.name ?? photo?.name ?? '片语'}</span>
            {shot?.jpeg && <em className="format-badge">RAW + JPG</em>}
            {shot && status && (
              <i
                className="saved"
                title={status}
                data-warning={/失败|异常|不符/.test(status)}
                aria-label={status}
              />
            )}
            <ChevronDown size={13} />
          </button>
          {shots.length > 1 && (
            <>
              <small>
                {at + 1}/{shots.length}
              </small>
              <button disabled={at === shots.length - 1} aria-label="下一张" onClick={() => go(at + 1)}>
                <ChevronRight />
              </button>
            </>
          )}
          {info && photo && (
            <>
              <div className="scrim" onClick={() => setInfo(false)} />
              <div className="info pop">
                <strong>{photo.name}</strong>
                {(edit.curves || edit.finish) && (
                  <span>
                    编辑记录需要 FrameCue {edit.finish ? 'v0.3.0-alpha.2' : 'v0.3.0-alpha.1'} 或更新版本
                  </span>
                )}
                <span>
                  {photo.full.width} × {photo.full.height} · {photo.type} ·{' '}
                  {photo.preview.data instanceof Uint16Array ? '16 位' : '8 位'}
                </span>
                {photo.info.length > 0 && <span>{photo.info.join(' · ')}</span>}
                {photo.full.rendering && (
                  <span>
                    默认显影 ·{' '}
                    {photo.full.rendering.source === 'embedded' ? '参考机内预览' : 'R8 基础曲线'}
                  </span>
                )}
                {shot && (
                  <span>
                    {status || (shot.image.path ? '调整后自动保存至原片旁' : '调整后自动保存到本机')}
                  </span>
                )}
                {shot?.jpeg && (
                  <button
                    onClick={() => {
                      setInfo(false)
                      void toggleCamera()
                    }}
                  >
                    <Camera />
                    {jpg ? '返回编辑' : '查看相机直出'}
                  </button>
                )}
                <button
                  disabled={locked || assistant}
                  onClick={() => {
                    onEdit(empty)
                    setInfo(false)
                  }}
                >
                  还原全部调整
                </button>
                <button disabled={locked || assistant} onClick={saveEdit}>
                  <FileDown />
                  保存编辑记录
                </button>
                <button
                  disabled={locked || assistant}
                  onClick={() => {
                    setInfo(false)
                    recipe.current?.click()
                  }}
                >
                  <FileUp />
                  加载编辑记录
                </button>
                {photo.id !== 'sample' && (
                  <button onClick={() => show({ shots: [], records: new Map() }, 0)}>
                    <Aperture />
                    返回示例照片
                  </button>
                )}
              </div>
            </>
          )}
        </div>
        <div className="head-side right" data-tauri-drag-region>
          <div className="history">
            <button
              title="撤销 (⌘/Ctrl Z)"
              aria-label="撤销"
              disabled={locked || assistant || !state.past.length}
              onClick={() => dispatch({ kind: 'undo' })}
            >
              <Undo2 />
            </button>
            <button
              title="重做 (⌘/Ctrl ⇧ Z)"
              aria-label="重做"
              disabled={locked || assistant || !state.future.length}
              onClick={() => dispatch({ kind: 'redo' })}
            >
              <Redo2 />
            </button>
          </div>
          <div className="history">
            <button
              aria-label="对比"
              title="调整前后对比 (Y)"
              disabled={locked || assistant}
              aria-pressed={compare}
              onClick={() => setCompare(!compare)}
            >
              <Columns2 />
              <span>对比</span>
            </button>
            <button
              className="theme"
              title="切换明暗外观"
              aria-label="切换外观"
              onClick={() => {
                setLight(!light)
                try {
                  localStorage.setItem('fc:theme', light ? 'dark' : 'light')
                } catch {
                  /* transient */
                }
              }}
            >
              {light ? <Moon /> : <Sun />}
            </button>
          </div>
          <button
            className="primary"
            disabled={!photo || locked || assistant}
            onClick={() => setExporting(true)}
            title="导出 (⌘/Ctrl E)"
            aria-label="导出"
          >
            <Share />
            <span>导出</span>
          </button>
        </div>
        {controls}
      </header>
      {!browse && !displayed && shot && busy && (
        <div className="workspace" data-side={right ? 'right' : 'left'} aria-busy="true">
          <section className="studio">
            <div className="stage">
              <QuickPreview key={shot.key} shot={shot} poster={poster} />
            </div>
            <div className="photo-tools" aria-hidden />
            {film && <div className="dock" aria-hidden />}
          </section>
          <div className="side glass opening" aria-hidden>
            <Aperture />
            正在准备调整工具
          </div>
        </div>
      )}
      {!browse && displayed && (
        <div
          className="workspace"
          style={{ '--ratio': box ? box.width / box.height : 1 } as React.CSSProperties}
          data-side={right ? 'right' : 'left'}
          data-portrait={portrait}
          data-film={film || mode === 'style'}
        >
          <Canvas
            rgb={rgb}
            warnings={warnings}
            pick={!locked && !focus ? picker : null}
            photo={displayed}
            poster={poster}
            roll={{
              shots,
              records,
              index: at,
              go,
              mark,
              rate,
              locked: locked || assistant,
              changed: !equal(edit, empty),
            }}
            camera={!!jpg}
            toggleCamera={() => void toggleCamera()}
            loading={!!busy || (failed && !jpg)}
            edit={jpg ? empty : viewing}
            light={light}
            hist={hist}
            compare={compare}
            film={film || mode === 'style'}
            toggleFilm={() => setFilm(!film)}
            focus={focus}
            flipFocus={toggleFocus}
            base={edit}
            styleDock={mode === 'style' ? setDock : undefined}
            openStyle={(id) => openStudio('style', id)}
            dragging={!!state.start || !!trial?.dragging}
          />
          <div className="side glass" hidden={focus} inert={locked}>
            {mode && !locked && photo && (
              <Studio
                show={openStudio}
                mode={mode}
                dock={dock}
                seed={seed}
                notify={notify}
                key={photo.id}
                photo={photo}
                edit={edit}
                preview={setDraft}
                close={() => setMode(null)}
                apply={(next) => {
                  onEdit(next)
                  setMode(null)
                  notify('已应用方案，可撤销')
                }}
              />
            )}
            <Panel
              styles={() => openStudio('style')}
              assistant={assistant}
              toggleAssistant={toggleAssistant}
              rgb={rgb}
              toggleRgb={() => setRgb((v) => !v)}
              crop={crop}
              toggleCrop={() => {
                setPicker(null)
                setCrop(!crop)
              }}
              copy={copy}
              paste={paste}
              copied={!!clipboard}
              hide={setHideGroup}
              right={right}
              flip={() => setRight((v) => !v)}
              warnings={warnings}
              setWarnings={setWarnings}
              picking={!!picker}
              setPicker={setPicker}
              photo={displayed}
              edit={jpg ? empty : edit}
              hist={hist}
              onEdit={onEdit}
              modified={!equal(edit, empty)}
              commit={() => dispatch({ kind: 'commit' })}
              reset={() => onEdit(empty)}
            />
          </div>
        </div>
      )}
      {drag && (
        <div className="drop">
          <ImagePlus />
          松开以打开照片
        </div>
      )}
      {!browse && failed && !jpg && !busy && (
        <div className="load-error">
          <span>无法显影这张照片</span>
          <button onClick={() => go(at)}>重试</button>
          {shot?.jpeg && <button onClick={toggleCamera}>查看直出</button>}
          <button onClick={() => show({ shots: [], records: new Map() }, 0)}>返回示例</button>
        </div>
      )}
      {!!busy && (
        <div role="status" className={shot && !browse ? 'loading switching' : 'loading'}>
          <LoaderCircle className="spin" />
          <span>{busy}</span>
        </div>
      )}
      {!!notice && (
        <div role="status" className="toast">
          {notice}
        </div>
      )}
      {exporting && photo && (
        <ExportDialog photo={photo} edit={edit} close={() => setExporting(false)} notify={notify} />
      )}
    </main>
  )
}
