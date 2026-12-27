import { invoke } from '@tauri-apps/api/core'
import { develop, paint, resize, type Photo, type Frame } from './engine'
import { empty, type Edit } from './model'
import { parsePlans } from './assistant'

export const providers = {
  local: '离线模型',
  openai: 'OpenAI',
  ollama: 'Ollama',
  compatible: '兼容接口',
}
export type Provider = keyof typeof providers
export const defaults = (provider: Provider) => ({
  provider,
  model: provider === 'openai' ? 'gpt-5.4-mini' : provider === 'ollama' ? 'qwen2.5vl:3b' : '',
  apiKey: '',
  endpoint: '',
})
export type Config = ReturnType<typeof defaults>
// Session only. Never write settings, prompts, replies or credentials to recipes or storage.
export const session = { config: defaults('local') }
export function destination(config: Config) {
  if (config.provider === 'openai') return 'api.openai.com'
  if (config.provider === 'ollama') return '127.0.0.1:11434'
  if (config.provider === 'compatible') {
    try {
      const url = new URL(config.endpoint)
      if (
        url.username ||
        url.password ||
        url.hash ||
        url.search ||
        !(
          url.protocol === 'https:' ||
          (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
        )
      )
        return ''
      return url.host
    } catch {
      return ''
    }
  }
  return ''
}

async function encode(frame: Frame, edit: Edit) {
  const canvas = document.createElement('canvas')
  paint(canvas, develop(resize(frame, 768), edit))
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.83))
  canvas.width = 0
  if (!blob) throw Error('生成预览失败，请重试')
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(Error('预览读取失败'))
    reader.readAsDataURL(blob)
  })
}

let serial = 0
export async function analyze(
  photo: Photo,
  edit: Edit,
  config: Config,
  prompt: string,
  signal: AbortSignal,
  reference?: Frame,
) {
  const id = ++serial
  const jpeg = await encode(photo.preview, edit)
  const second = reference ? await encode(reference, empty) : undefined
  signal.throwIfAborted()
  const stop = () => void invoke('cancel_vision', { id }).catch(() => {})
  signal.addEventListener('abort', stop, { once: true })
  try {
    const reply = await invoke('analyze_preview', {
      request: {
        ...config,
        id,
        jpeg,
        reference: second,
        tone: edit.tone,
        prompt: prompt || '按画面特点给出三种自然、有区别的调色建议',
      },
    })
    signal.throwIfAborted()
    return parsePlans(reply, edit.tone)
  } finally {
    signal.removeEventListener('abort', stop)
  }
}
