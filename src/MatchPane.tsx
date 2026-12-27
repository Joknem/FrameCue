import { useEffect, useMemo, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import {
  ArrowLeft,
  ChevronDown,
  ImagePlus,
  Images,
  LockKeyhole,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react'
import { Settings } from './CueTray'
import { fields, keys, empty } from './model'
import { develop, paint, resize, type Frame } from './engine'
import { load } from './io'
import type { Plan } from './assistant'
import { analyze, destination, providers, session } from './vision'
import { useTrial, Amount, Actions, SavePreset, type Shared } from './Trial'
import { matchEdit, type Fit } from './matching'
import MatchWorker from './match.worker?worker&inline'

const choices = [
  ['自然', 50, 30],
  ['风格', 80, 60],
  ['浓郁', 100, 100],
] as const
type Result = { frame: Frame; fit: Fit }
function Thumb({ frame }: { frame: Frame }) {
  const el = useRef<HTMLCanvasElement>(null)
  useEffect(() => paint(el.current!, develop(resize(frame, 450), empty)), [frame])
  return <canvas ref={el} aria-label="参考图预览" />
}
export default function MatchPane(props: Shared & { back: () => void }) {
  const { photo, edit, close, apply, notify, back } = props
  const [result, setResult] = useState<Result>()
  const [color, tint] = useState(80),
    [light, brightness] = useState(60)
  const [lock, lockExp] = useState(false),
    [skin, protect] = useState(true)
  const [saving, save] = useState(false),
    [busy, wait] = useState(false),
    [error, warn] = useState('')
  const [config, change] = useState(session.config),
    [settings, configure] = useState(false)
  const [confirm, ask] = useState(false),
    [pending, thinking] = useState(false)
  const [plan, advise] = useState<Plan>(),
    [enabled, enable] = useState(true)
  const reader = useRef<AbortController | null>(null),
    request = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const next = useMemo(
    () =>
      result
        ? matchEdit(edit, result.fit, color, light, lock, skin, enabled ? plan?.tone : undefined)
        : edit,
    [edit, result, color, light, lock, skin, plan, enabled],
  )
  const trial = useTrial(props, next)
  useEffect(
    () => () => {
      reader.current?.abort()
      request.current?.abort()
    },
    [],
  )
  function cancel() {
    request.current?.abort()
    request.current = null
    thinking(false)
    ask(false)
  }
  async function choose(file?: File) {
    if (!file) return
    if (!/\.(jpe?g|png|webp)$/i.test(file.name)) {
      warn('请选择 JPG、PNG 或 WebP 参考图')
      return
    }
    reader.current?.abort()
    const ctrl = (reader.current = new AbortController())
    cancel()
    warn('')
    wait(true)
    setResult(undefined)
    advise(undefined)
    try {
      const ref = await load(file, ctrl.signal)
      const frame = resize(ref.preview, 768)
      const worker = new MatchWorker()
      try {
        const fit = await new Promise<Fit>((ok, fail) => {
          ctrl.signal.onabort = () => fail(ctrl.signal.reason)
          worker.onerror = () => fail(Error('无法启动本地分析'))
          worker.onmessage = ({ data }) => (data.error ? fail(Error(data.error)) : ok(data.fit))
          worker.postMessage({
            source: develop(resize(photo.thumb, 96), edit),
            reference: develop(resize(frame, 96), empty),
          })
        })
        if (!ctrl.signal.aborted) setResult({ fit, frame })
      } finally {
        ctrl.signal.onabort = null
        worker.terminate()
      }
    } catch (e) {
      if (!ctrl.signal.aborted)
        warn(
          e instanceof Error && !(e instanceof DOMException)
            ? e.message
            : '参考图读取失败，请选择其他图片',
        )
    } finally {
      if (reader.current === ctrl) wait(false)
    }
  }
  async function run() {
    if (!result || !confirm || pending) return
    const ctrl = (request.current = new AbortController())
    ask(false)
    thinking(true)
    warn('')
    try {
      const plans = await analyze(
        photo,
        edit,
        config,
        '提取第二张的配色和明暗氛围，适配第一张画面的主体。',
        ctrl.signal,
        result.frame,
      )
      if (!ctrl.signal.aborted) {
        advise(plans[0])
        enable(true)
      }
    } catch (e) {
      if (!ctrl.signal.aborted)
        warn(
          (typeof e === 'string' ? e.slice(0, 160) : e instanceof Error ? e.message : '分析失败') +
            ' 可继续使用本地匹配。',
        )
    } finally {
      if (request.current === ctrl) {
        request.current = null
        thinking(false)
      }
    }
  }
  if (settings)
    return (
      <Settings
        current={config}
        cancel={() => configure(false)}
        save={(v) => {
          session.config = v
          change(v)
          advise(undefined)
          configure(false)
          warn('')
        }}
      />
    )
  if (saving)
    return <SavePreset edit={next} notify={notify} cancel={() => save(false)} done={() => save(false)} />
  const setup = () => {
    cancel()
    configure(true)
  }
  const local = config.provider === 'local'
  const changes = keys.filter((k) => edit.tone[k] !== next.tone[k])
  return (
    <aside className="cue-panel match-pane" aria-label="参考图匹配">
      <div className="ai-heading">
        <Images />
        <strong>参考图匹配</strong>
        <button className="provider" title="模型设置" onClick={setup}>
          {local ? '本地匹配' : providers[config.provider]}
          <ChevronDown />
        </button>
        <button onClick={close} aria-label="退出匹配" title="退出匹配 (Esc)">
          <X />
        </button>
      </div>
      <div className="cue-scroll">
        <input
          type="file"
          accept=".jpeg,.jpg,.png,.webp"
          hidden
          ref={input}
          aria-label="选择参考图"
          onChange={(e) => {
            void choose(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <button
          className="reference-drop"
          aria-label={result ? '更换参考图' : '添加参考图'}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault()
            e.stopPropagation()
          }}
          onDrop={(e) => {
            e.preventDefault()
            e.stopPropagation()
            void choose(e.dataTransfer.files[0])
          }}
        >
          {result ? (
            <>
              <Thumb frame={result.frame} />
              <small>
                <RefreshCw />
                更换
              </small>
            </>
          ) : (
            <>
              <ImagePlus />
              <b>{busy ? '正在本机分析…' : '拖入或点击选择参考图'}</b>
              <span>JPG · PNG · WebP</span>
            </>
          )}
        </button>
        {result ? (
          <>
            <div className="palette">
              {result.fit.palette.map((hex, i) => (
                <span key={i} style={{ backgroundColor: hex }} title={hex} />
              ))}
            </div>
            <p className="match-reason">{enabled && plan ? plan.reason : result.fit.reason}</p>
            <div className="style-tabs">
              {choices.map(([title, c, l]) => (
                <button
                  key={title}
                  aria-pressed={color === c && light === l}
                  onClick={() => {
                    tint(c)
                    brightness(l)
                  }}
                >
                  {title}
                </button>
              ))}
            </div>
            <Amount label="色彩匹配" value={color} drag={trial.drag} change={tint} reset={80} />
            <Amount label="明暗匹配" value={light} drag={trial.drag} change={brightness} reset={60} />
            <div className="part-grid">
              <label>
                <input type="checkbox" checked={lock} onChange={(e) => lockExp(e.target.checked)} />
                保留曝光
              </label>
              <label title="减弱红橙分色、中间调染色与白平衡偏移，作用于整张照片">
                <input type="checkbox" checked={skin} onChange={(e) => protect(e.target.checked)} />
                保护肤色
              </label>
            </div>
            <details className="match-changes">
              <summary>调整明细</summary>
              {changes.map((k) => {
                const v = +(next.tone[k] - edit.tone[k]).toFixed(2)
                return (
                  <div key={k}>
                    {fields[k][0]}
                    <output>
                      {v > 0 ? '+' : ''}
                      {v}
                      {k === 'exposure' ? ' EV' : ''}
                    </output>
                  </div>
                )
              })}
              {edit.curves !== next.curves && <div>明度曲线</div>}
              {edit.finish !== next.finish && <div>HSL 分色 · 色彩分级</div>}
              <p>保护肤色会减弱红橙分色、中间调染色与白平衡偏移，不做人脸分割。</p>
            </details>
          </>
        ) : (
          <div className="style-block">
            <h4>把喜欢的色调带到这张照片</h4>
            <p>片语在本机提取参考图的代表色、明暗和冷暖。只改变显影参数，保留原有的构图与细节。</p>
            <p>选择光线和题材相近的照片，效果通常更自然。</p>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="style-block model-pair">
          {plan && (
            <label>
              <input type="checkbox" checked={enabled} onChange={(e) => enable(e.target.checked)} />
              使用 AI 建议 · {plan.name}
            </label>
          )}
          {confirm ? (
            <div className="consent">
              <h4>发送两张预览至 {destination(config)}？</h4>
              <p>
                {config.model} 将收到当前照片和参考图的两张 JPEG 预览（长边最多 768
                px）、基础调色值及匹配指令。预览中可见的人物与文字也会发送。服务可能收费。
              </p>
              <div className="cue-actions">
                <button onClick={cancel}>取消</button>
                <button className="primary" onClick={() => void run()}>
                  确认发送
                </button>
              </div>
            </div>
          ) : pending ? (
            <button className="match-link" onClick={cancel}>
              AI 分析中 · 取消
            </button>
          ) : (
            <button
              className="match-link"
              onClick={local ? setup : () => ask(true)}
              disabled={!local && !result}
            >
              <Sparkles />
              {local ? '设置视觉模型' : plan ? '重新分析' : 'AI 双图分析'}
            </button>
          )}
          {!confirm && !pending && (
            <p>
              <LockKeyhole />
              {!isTauri()
                ? 'HTML 版在本地匹配，桌面版可选 AI 双图分析。'
                : local
                  ? '默认在本机匹配。可选支持双图输入的视觉模型。'
                  : '只有确认发送后才会调用模型。'}
            </p>
          )}
        </div>
        <button className="back-styles" onClick={back}>
          <ArrowLeft />
          风格库
        </button>
      </div>
      {result && (
        <Actions
          next={next}
          base={edit}
          trial={trial}
          apply={apply}
          save={() => save(true)}
          disabled={pending || confirm}
        />
      )}
    </aside>
  )
}
