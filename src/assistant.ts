import network from './tone-network.json' with { type: 'json' }
import { fields, keys, limit, type Field, type Tone } from './model.ts'
import { variants } from './variants.ts'

export type Plan = { name: string; reason: string; tone: Tone }
export type Meter = ReturnType<typeof meter>
export function meter(data: Uint8ClampedArray) {
  const bins = new Uint32Array(256)
  let redBlue = 0,
    magenta = 0,
    low = 0,
    high = 0,
    clip = 0,
    black = 0
  const n = Math.max(1, data.length / 4)
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i],
      g = data[i + 1],
      b = data[i + 2]
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b
    bins[Math.round(y)]++
    if (y < 10.2) low++
    if (y > 244.8) high++
    if (Math.max(r, g, b) >= 254) clip++
    if (Math.max(r, g, b) <= 3) black++
    redBlue += r - b
    magenta += (r + b) / 2 - g
  }
  const q = [0.05, 0.25, 0.5, 0.75, 0.95].map((p) => {
    let left = p * n
    for (let i = 0; i < 256; i++) if ((left -= bins[i]) <= 0) return i
    return 0
  })
  const input = [...q.map((v) => v / 255), low / n, high / n, redBlue / (n * 255), magenta / (n * 255)]
  const levels = Array.from({ length: 64 }, (_, j) => {
    const i = j * 4
    return Math.sqrt((bins[i] + bins[i + 1] + bins[i + 2] + bins[i + 3]) / n)
  })
  return { levels, input, dark: q[0], mid: q[2], bright: q[4], clip: clip / n, black: black / n }
}

// Same nine image features as scripts/train_tone.py. No generation, I/O or runtime ML dependency.
export function estimate({ input }: Meter) {
  const x = input.map((v, i) => limit((v - network.mean[i]) / network.std[i], -4, 4))
  const h = network.bias.map((b, j) => Math.tanh(x.reduce((a, v, i) => a + v * network.w[i][j], b)))
  return network.offset.map((b, j) => h.reduce((a, v, i) => a + v * network.v[i][j], b))
}

function adjust(k: Field, v: number) {
  const [, max, step] = fields[k]
  return Number(limit(Math.round(v / step) * step, -max, max).toFixed(2))
}

export function blend(base: Tone, target: Tone, amount: number, skip: Field[] = []): Tone {
  const tone = { ...base }
  for (const k of keys) {
    if (!skip.includes(k) && base[k] !== target[k])
      tone[k] = adjust(k, base[k] + amount * (target[k] - base[k]))
  }
  return tone
}

function plus(base: Tone, delta: Partial<Tone>) {
  const tone = { ...base }
  for (const k of keys) if (delta[k]) tone[k] = adjust(k, base[k] + delta[k])
  return tone
}

export function localPlans(input: string, base: Tone, stats: Meter): Plan[] {
  const prompt = input.trim()
  if (prompt && !['智能平衡', '自动', '智能优化'].includes(prompt)) {
    const unavailable = '离线指令支持全局调色。试试「暖一点，降低高光」或切换到视觉模型。'
    if (/只|局部|蒙版|天空|人脸|人物|皮肤|背景|去除|删除|替换|擦掉|不要|别把|不动/.test(prompt))
      throw Error(unavailable)
    const result = variants(prompt, base)
    if (!result) throw Error(unavailable)
    return result.map((p) => ({ ...p, reason: '本地指令 · 按描述调整全图，可取消不需要的参数。' }))
  }
  const [ev, temp, tint] = estimate(stats)
  // Avoid neutralizing intentional colour casts and turning night scenes into daylight.
  const strength = stats.mid < 35 || stats.mid > 212 ? 0.36 : 0.68
  const exposure = limit(
    ev * strength,
    -0.85,
    stats.clip > 0.01 || stats.bright > 240 ? 0 : stats.bright > 221 ? 0.2 : 0.85,
  )
  const shadows = limit((50 - stats.dark) * 0.48 - exposure * 6, 0, 26)
  const highlights = -limit((stats.bright - 208) * 0.6 + stats.clip * 160 + exposure * 12, 0, 46)
  const contrast = limit((195 - stats.bright + stats.dark) * 0.13, -7, 14)
  const correction = {
    exposure,
    shadows,
    highlights,
    contrast,
    warmth: limit(temp * 24, -18, 18),
    tint: limit(tint * 15, -12, 12),
  }
  const light = exposure > 0.12 ? '提亮中间调' : exposure < -0.12 ? '略微压低曝光' : '保留当前明暗关系'
  const detail = highlights < -10 ? '收住亮部' : shadows > 10 ? '提起暗部层次' : '微调反差'
  return [
    { name: '自然平衡', reason: light + '，' + detail + '，轻调白平衡。', tone: plus(base, correction) },
    {
      name: '暖调柔光',
      reason: '抬起黑场，降低反差，给亮部留一点暖意。',
      tone: plus(base, {
        exposure: exposure + (stats.clip > 0.01 ? -0.05 : 0.1),
        highlights: highlights - 10,
        shadows: shadows + 4,
        contrast: -10,
        blacks: 11,
        warmth: 22,
        tint: 5,
        saturation: -6,
      }),
    },
    {
      name: '冷调层次',
      reason: '让色温稍冷，增强明暗分离，保留暗部纹理。',
      tone: plus(base, {
        exposure: exposure - 0.08,
        highlights,
        shadows: shadows + 6,
        blacks: -7,
        warmth: -21,
        contrast: contrast + 16,
        vibrance: 10,
      }),
    },
  ]
}

const record = (o: unknown): o is Record<string, unknown> =>
  !!o && typeof o === 'object' && !Array.isArray(o)
export function parsePlans(reply: unknown, base: Tone): Plan[] {
  const invalid = () => Error('模型回复不符合调色格式，未更改照片。请重试或更换模型。')
  if (!record(reply) || !Array.isArray(reply.plans) || !reply.plans.length || reply.plans.length > 3)
    throw invalid()
  const plans: Plan[] = []
  for (const p of reply.plans) {
    if (
      !record(p) ||
      typeof p.name !== 'string' ||
      typeof p.reason !== 'string' ||
      !p.name.trim() ||
      !p.reason.trim() ||
      !record(p.delta) ||
      Object.keys(p.delta).some((k) => !Object.hasOwn(fields, k))
    )
      throw invalid()
    const delta: Partial<Tone> = {}
    for (const k of keys) {
      const v = p.delta[k]
      if (typeof v !== 'number' || !Number.isFinite(v)) throw invalid()
      const max = k === 'exposure' ? 1.5 : 60
      delta[k] = limit(v, k === 'saturation' ? -100 : -max, max)
    }
    const tone = plus(base, delta)
    if (!keys.some((k) => tone[k] !== base[k])) continue
    plans.push({ name: p.name.trim().slice(0, 16), reason: p.reason.trim().slice(0, 180), tone })
  }
  if (!plans.length) throw Error('模型建议保持当前参数，可换个方向再试。')
  return plans
}
