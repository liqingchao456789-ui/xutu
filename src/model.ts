import { isMemory, isRoot } from './utils/projectGraph'
import { plugin } from './host'
import { create } from 'zustand'
import { chat, flow, readBoard } from './project'
import { resolveContext } from './utils/inheritance'

export interface Config {
  provider: 'notes' | 'codex' | 'compatible'
  endpoint: string
  model: string
  apiKey: string
}
const defaults: Config = {
  provider: 'notes',
  endpoint: 'https://api.openai.com/v1',
  model: '',
  apiKey: '',
}
function readConfig(): Config {
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem('xutu.model') || '{}'), apiKey: '' }
  } catch {
    return defaults
  }
}
interface RequestState {
  config: Config
  busy: string
  controller?: AbortController
  codex: boolean
  ready: boolean
}
export const useModel = create<RequestState>(() => ({
  config: plugin ? defaults : readConfig(),
  busy: '',
  codex: false,
  ready: false,
}))
if (!plugin)
  fetch('/api/status')
    .then((r) => r.json())
    .then((s) => useModel.setState({ codex: !!s.codex, ready: true }))
    .catch(() => {})
export function setConfig(config: Config) {
  if (plugin) return
  useModel.setState({ config })
  try {
    localStorage.setItem('xutu.model', JSON.stringify({ ...config, apiKey: '' }))
  } catch {
    /* session only */
  }
}
export const label = (c: Config) =>
  c.provider === 'notes' ? '本地笔记' : c.provider === 'codex' ? 'Codex' : c.model
export async function submit(id: string, text: string) {
  const { config, busy } = useModel.getState()
  if (busy) throw Error('请等待当前回复完成，或先停止生成。')
  const node = flow().nodes.find((n) => n.id === id)
  if (!node || isRoot(node) || isMemory(node)) throw Error('会话不存在。')
  const original = chat().conversations[id]
  if (config.provider === 'notes') {
    chat().addMessage(id, 'user', text, undefined, '本地笔记')
  } else {
    const messages = [...resolveContext(readBoard(), id).messages, { role: 'user', content: text }]
    const controller = new AbortController()
    useModel.setState({ busy: id, controller })
    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Threadmap': '1' },
        body: JSON.stringify({ ...config, messages }),
        signal: controller.signal,
      })
      const result = await response.json()
      if (!response.ok || !result.content) throw Error(result.error || '没有收到模型回复。')
      if (controller.signal.aborted) return
      if (chat().conversations[id] !== original) throw Error('会话已切换，未写入结果。')
      chat().addMessage(id, 'user', text)
      chat().addMessage(id, 'assistant', result.content, undefined, label(config))
    } catch (error) {
      if (controller.signal.aborted) throw Error('已停止，问题保留在输入框中。')
      throw error
    } finally {
      useModel.setState({ busy: '', controller: undefined })
    }
  }
  if (flow().nodes.find((n) => n.id === id)?.data.topic === '新会话')
    flow().updateNodeData(id, { topic: text.split('\n')[0].slice(0, 26) })
}
