import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import {
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronDown,
  Eye,
  LoaderCircle,
  LockKeyhole,
  Images,
  Settings2,
  ShieldCheck,
  Sparkles,
  Square,
  X,
} from 'lucide-react'
import { develop, type Photo } from './engine'
import { fields, keys, type Edit, type Field } from './model'
import { Look } from './Filmstrip'
import { blend, localPlans, meter, type Plan } from './assistant'
import { analyze, defaults, destination, providers, session, type Config, type Provider } from './vision'

export type TrialProps = {
  photo: Photo
  edit: Edit
  preview: (draft: Draft | null) => void
  close: () => void
  apply: (next: Edit) => void
}
export type Draft = { photo: Photo; base: Edit; next: Edit; dragging: boolean }
const modelNames = Object.keys(providers) as Provider[]
const describe = (k: Field, value: number) =>
  (value > 0 ? '+' : '') + value.toFixed(k === 'exposure' ? 2 : 0) + (k === 'exposure' ? ' EV' : '')

function Levels({ before, after }: { before: number[]; after: number[] }) {
  const max = Math.max(...before, ...after, 0.01)
  const path = (a: number[]) =>
    'M0 50 ' +
    a.map((v, i) => 'L' + i * 4 + ' ' + (49 - (47 * v) / max).toFixed(1)).join(' ') +
    ' L252 50 Z'
  return (
    <svg
      className="tone-graph"
      viewBox="0 0 252 50"
      preserveAspectRatio="none"
      aria-label="亮度分布，灰色为当前调整，绿色为方案"
      role="img"
    >
      <path d={path(before)} />
      <path d={path(after)} />
    </svg>
  )
}

export function Settings({
  current,
  save,
  cancel,
}: {
  current: Config
  save: (c: Config) => void
  cancel: () => void
}) {
  const [config, set] = useState(current)
  const { provider, apiKey, endpoint, model } = config
  const local = provider === 'local'
  const valid =
    local ||
    (isTauri() &&
      !!destination(config) &&
      !!model.trim() &&
      (provider !== 'openai' || !!apiKey.trim()) &&
      (provider !== 'ollama' || !/cloud/i.test(model)))
  return (
    <form
      className="model-settings"
      onSubmit={(e) => {
        e.preventDefault()
        if (valid)
          save({ ...config, model: model.trim(), apiKey: apiKey.trim(), endpoint: endpoint.trim() })
      }}
      autoComplete="off"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          cancel()
        }
      }}
    >
      <div className="ai-heading">
        <button type="button" onClick={cancel} aria-label="返回助手">
          <ChevronLeft />
        </button>
        <strong>模型设置</strong>
      </div>
      <div className="cue-scroll">
        <label>
          模型服务
          <select
            aria-label="模型服务"
            value={provider}
            onChange={(e) => set(defaults(e.target.value as Provider))}
          >
            {modelNames.map((p) => (
              <option key={p} value={p} disabled={p !== 'local' && !isTauri()}>
                {providers[p]}
              </option>
            ))}
          </select>
        </label>
        {local ? (
          <p>
            小型神经网络从当前画面估算曝光和白平衡。中文短指令由本地规则解析，适合调整全局光线和色彩。
          </p>
        ) : (
          <>
            {provider === 'compatible' && (
              <label>
                服务地址
                <input
                  type="url"
                  placeholder="https://example.com/v1"
                  value={endpoint}
                  onChange={(e) => set({ ...config, endpoint: e.target.value, apiKey: '' })}
                />
              </label>
            )}
            <label>
              视觉模型
              <input
                value={model}
                placeholder="输入模型名"
                spellCheck={false}
                maxLength={128}
                onChange={(e) => set({ ...config, model: e.target.value })}
              />
            </label>
            {provider === 'ollama' ? (
              <p>先在本机启动 Ollama，填入已安装且支持图片和结构化输出的模型名。请核实其运行位置。</p>
            ) : (
              <>
                <label>
                  API Key{provider === 'compatible' ? '（可选）' : ''}
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={apiKey}
                    placeholder="仅本次运行使用"
                    onChange={(e) => set({ ...config, apiKey: e.target.value })}
                  />
                </label>
                <p>
                  请使用支持图片和 JSON Schema 的 Chat Completions
                  模型。密钥只在本次运行中保留，切换服务或修改地址会清空密钥。
                </p>
                {provider === 'compatible' && !destination(config) && (
                  <p>填写 HTTPS 地址或本机 HTTP 地址，片语会追加 /chat/completions。</p>
                )}
              </>
            )}
          </>
        )}
        {!isTauri() && <p>HTML 版仅支持离线模型。请在桌面端配置视觉模型。</p>}
        <div className="privacy">
          <ShieldCheck />
          {local
            ? '无需密钥，照片始终留在本机。'
            : '每次发送前单独确认。仅发送缩小的预览、十项调色值和你的描述。'}
        </div>
        {current.provider !== 'local' && (
          <button className="soft" type="button" onClick={() => save(defaults('local'))}>
            清除设置并使用离线模型
          </button>
        )}
      </div>
      <div className="cue-actions">
        <button type="button" onClick={cancel}>
          取消
        </button>
        <button className="primary" disabled={!valid}>
          保存设置
        </button>
      </div>
    </form>
  )
}

export default function CueTray({
  photo,
  edit,
  preview,
  close,
  apply,
  match,
}: TrialProps & { match: () => void }) {
  const [config, setConfig] = useState(session.config)
  const local = config.provider === 'local'
  const stats = useMemo(() => meter(develop(photo.thumb, edit).data), [photo, edit])
  const [plans, setPlans] = useState<Plan[]>(() => (local ? localPlans('', edit.tone, stats) : []))
  const [index, choose] = useState(0),
    [amount, strength] = useState(100)
  const [skip, setSkip] = useState<Field[]>([])
  const [settings, configure] = useState(false),
    [confirming, confirm] = useState(false)
  const [prompt, setPrompt] = useState(''),
    [error, fail] = useState('')
  const [busy, wait] = useState(false),
    [peeking, peek] = useState(false),
    [dragging, drag] = useState(false)
  const request = useRef<AbortController | null>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const plan = plans[index]
  const tone = useMemo(
    () => (plan ? blend(edit.tone, plan.tone, amount / 100, skip) : edit.tone),
    [edit, plan, amount, skip],
  )
  const next = useMemo(() => ({ ...edit, tone }), [edit, tone])
  const changed = keys.some((k) => edit.tone[k] !== tone[k])
  const after = useMemo(
    () => (changed && !dragging && !peeking ? meter(develop(photo.thumb, next).data) : stats),
    [changed, dragging, peeking, photo, next, stats],
  )
  const warning =
    after.clip > stats.clip + 0.012
      ? '高光溢出增加，可降低强度。'
      : after.black > stats.black + 0.012
        ? '暗部细节减少，可降低强度。'
        : ''

  const showing = !!plan && !settings && !busy && !confirming && !peeking
  useLayoutEffect(() => {
    preview(showing ? { photo, base: edit, next, dragging } : null)
  }, [photo, edit, next, preview, showing, dragging])
  useLayoutEffect(
    () => () => {
      request.current?.abort()
      preview(null)
    },
    [preview],
  )
  useEffect(() => {
    const stop = () => {
      peek(false)
      drag(false)
    }
    window.addEventListener('blur', stop)
    return () => window.removeEventListener('blur', stop)
  }, [])
  function select(i: number) {
    choose(i)
    strength(100)
    setSkip([])
    fail('')
  }
  function accept(items: Plan[]) {
    setPlans(items)
    select(0)
    if (scroller.current) scroller.current.scrollTop = 0
  }
  function cancel() {
    request.current?.abort()
    request.current = null
    wait(false)
    confirm(false)
  }
  async function run() {
    fail('')
    if (local) {
      try {
        accept(localPlans(prompt, edit.tone, stats))
      } catch (e) {
        setPlans([])
        fail((e as Error).message)
      }
      return
    }
    if (!confirming) {
      if (scroller.current) scroller.current.scrollTop = 0
      confirm(true)
      return
    }
    const ctrl = new AbortController()
    request.current = ctrl
    confirm(false)
    wait(true)
    try {
      const items = await analyze(photo, edit, config, prompt.trim(), ctrl.signal)
      if (!ctrl.signal.aborted) accept(items)
    } catch (e) {
      if (!ctrl.signal.aborted) {
        setPlans([])
        fail(
          typeof e === 'string'
            ? e.slice(0, 160)
            : e instanceof Error
              ? e.message
              : '分析失败，请检查模型设置。',
        )
      }
    } finally {
      if (request.current === ctrl) {
        request.current = null
        wait(false)
      }
    }
  }
  if (settings)
    return (
      <Settings
        current={config}
        cancel={() => configure(false)}
        save={(value) => {
          session.config = value
          setConfig(value)
          configure(false)
          setPrompt('')
          accept(value.provider === 'local' ? localPlans('', edit.tone, stats) : [])
        }}
      />
    )
  const summary =
    stats.mid < 85
      ? '画面偏暗'
      : stats.mid > 172
        ? '画面明亮'
        : stats.bright - stats.dark > 198
          ? '明暗反差较大'
          : '中间调均衡'
  const openSettings = () => {
    cancel()
    configure(true)
  }
  return (
    <aside className="cue-panel" aria-label="片语助手">
      <div className="ai-heading">
        <Sparkles />
        <strong>片语助手</strong>
        <button className="provider" title="模型设置" onClick={openSettings}>
          {providers[config.provider]}
          <ChevronDown />
        </button>
        <button aria-label="模型设置" onClick={openSettings}>
          <Settings2 />
        </button>
        <button aria-label="退出助手" title="退出助手 (Esc)" onClick={close}>
          <X />
        </button>
      </div>
      <div className="cue-scroll" ref={scroller}>
        <button className="match-link" onClick={match}>
          <Images />
          参考图匹配 <kbd>M</kbd>
        </button>
        <div className="diagnosis">
          <b>{summary}</b>
          <span>高光溢出 {(stats.clip * 100).toFixed(1)}%</span>
        </div>
        {plan && !busy && !confirming && (
          <div className="cue-meter">
            <Levels before={stats.levels} after={after.levels} />
            <div>
              <span>当前调整</span>
              <span>方案预览</span>
            </div>
          </div>
        )}
        {busy ? (
          <div className="thinking" role="status">
            <LoaderCircle />
            正在分析画面
            <button className="soft" onClick={cancel}>
              <Square />
              停止
            </button>
          </div>
        ) : confirming ? (
          <div className="consent">
            <LockKeyhole />
            <strong>发送本次预览？</strong>
            <p>
              将向 <b dir="ltr">{destination(config)}</b> 发送当前画面最长边 768 像素的
              JPEG、十项调色值和输入的文字。预览仍包含可见的人物和场景。
            </p>
            <p>不附带原片、文件名、路径或拍摄信息。请确认模型服务可信，在线服务可能收费。</p>
            <div className="cue-actions">
              <button onClick={cancel}>取消</button>
              <button className="primary" onClick={run}>
                确认发送
              </button>
            </div>
          </div>
        ) : !plan && local ? (
          <div className="cue-empty">
            <Sparkles />
            <strong>换个调色指令</strong>
            <p>提亮暗部、降低对比度、暖一点，或试试「智能平衡」。</p>
          </div>
        ) : !plan ? (
          <div className="cue-empty">
            <Sparkles />
            <strong>{config.model}</strong>
            <p>描述想要的效果，或直接点下方箭头，让模型根据当前画面给出调色方案。</p>
            <button
              className="soft"
              onClick={() => {
                setPrompt('')
                confirm(true)
              }}
            >
              分析这张照片
            </button>
          </div>
        ) : (
          <>
            <div className="cue-looks" role="group" aria-label="调色方案">
              {plans.map((item, i) => (
                <Look
                  key={i}
                  photo={photo}
                  geo={edit.geo}
                  curves={edit.curves}
                  finish={edit.finish}
                  texture={edit.texture}
                  lut={edit.lut}
                  tone={item.tone}
                  selected={i === index}
                  label={item.name}
                  apply={() => select(i)}
                />
              ))}
            </div>
            <div className="cue-note" key={index}>
              <p>{plan.reason}</p>
            </div>
            <label className="strength" style={{ '--value': amount * 0.8 + '%' } as React.CSSProperties}>
              方案强度<output>{amount}%</output>
              <input
                type="range"
                aria-label="方案强度"
                value={amount}
                min={0}
                max={125}
                step={1}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId)
                  drag(true)
                }}
                onLostPointerCapture={() => drag(false)}
                onChange={(e) => strength(Number(e.target.value))}
                onDoubleClick={() => strength(100)}
              />
            </label>
            {warning && <div className="cue-warning">{warning}</div>}
            <div className="apply-label">
              应用参数<span>点按可单独开关</span>
            </div>
            <div className="changes" role="group" aria-label="选择要应用的参数">
              {keys
                .filter((k) => plan.tone[k] !== edit.tone[k])
                .map((k) => (
                  <button
                    key={k}
                    aria-pressed={!skip.includes(k)}
                    onClick={() =>
                      setSkip(skip.includes(k) ? skip.filter((v) => v !== k) : [...skip, k])
                    }
                  >
                    <i>{!skip.includes(k) && <Check />}</i>
                    {fields[k][0]}
                    <span>{describe(k, tone[k] - edit.tone[k])}</span>
                  </button>
                ))}
            </div>
          </>
        )}
      </div>
      {!busy && !confirming && (
        <div className="cue-bottom">
          {error && <p role="alert">{error}</p>}
          <div className="prompt-ideas">
            {(local
              ? ['智能平衡', '提亮暗部', '暖一点', '黑白']
              : ['自然通透', '保留氛围', '柔和胶片']
            ).map((t) => (
              <button
                key={t}
                onClick={() => {
                  setPrompt(t)
                  fail('')
                  if (local) accept(localPlans(t, edit.tone, stats))
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <form
            className="prompt"
            onSubmit={(e) => {
              e.preventDefault()
              void run()
            }}
          >
            <input
              autoComplete="off"
              value={prompt}
              maxLength={400}
              onChange={(e) => {
                setPrompt(e.target.value)
                fail('')
              }}
              spellCheck={false}
              aria-label="片语调色"
              placeholder={local ? '试试「暖一点，压低高光」' : '描述你想要的效果…'}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.stopPropagation()
                  e.currentTarget.blur()
                  setPrompt('')
                }
              }}
            />
            <button
              className="primary"
              title={local ? '生成本地方案' : '确认发送内容'}
              aria-label="生成方案"
            >
              <ArrowUp />
            </button>
          </form>
          {plan ? (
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
                disabled={!changed || peeking || !!error}
                onClick={() => apply(next)}
              >
                <Check />
                应用方案
              </button>
            </div>
          ) : (
            !local && (
              <small>
                <LockKeyhole />
                每次发送前都会请你确认
              </small>
            )
          )}
        </div>
      )}
    </aside>
  )
}
