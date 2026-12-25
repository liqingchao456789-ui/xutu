import { isMemory, isRoot } from './utils/projectGraph'
import { plugin, widget, extension } from './host'
import { assistantRequest, assistantLink } from './assistantLink'
import { create } from 'zustand'
import { chat, flow, readBoard } from './project'
import { resolveContext } from './utils/inheritance'
import { pendingSources } from './utils/catalogGraph'
import { nativeMode, sendNative } from './nativeThreads'

export interface Config {
  provider: 'notes' | 'codex' | 'compatible'
  endpoint: string
  model: string
  apiKey: string
}
const defaults: Config = {
  provider: extension ? 'codex' : 'notes',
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
  config: widget ? defaults : readConfig(),
  busy: '',
  codex: false,
  ready: false,
}))
if (extension)
  assistantLink.subscribe(({ online, codex }) => useModel.setState({ ready: online, codex }))
if (!plugin)
  fetch('/api/status')
    .then((r) => r.json())
    .then((s) => useModel.setState({ codex: !!s.codex, ready: true }))
    .catch(() => {})
export function setConfig(config: Config) {
  if (widget) return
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
  if (nativeMode(node) && (node.data.catalog?.pending || node.data.catalog?.missing))
    throw Error('请先刷新并核对 Codex 原会话。')
  if (
    (nativeMode(node) || config.provider !== 'notes') &&
    pendingSources(flow().nodes, resolveContext(readBoard(), id).sources).length
  )
    throw Error('上游会话尚未载入，请先核对来源。')
  if (nativeMode(node)) {
    const controller = new AbortController()
    useModel.setState({ busy: id, controller })
    try {
      await sendNative(id, text, controller.signal)
    } finally {
      useModel.setState({ busy: '', controller: undefined })
    }
  } else if (config.provider === 'notes') {
    chat().addMessage(id, 'user', text, undefined, '本地笔记')
  } else {
    const messages = [...resolveContext(readBoard(), id).messages, { role: 'user', content: text }]
    const controller = new AbortController()
    useModel.setState({ busy: id, controller })
    try {
      const result = await assistantRequest<{ content: string }>(
        '/api/chat',
        { ...config, messages },
        controller.signal,
      )
      if (!result.content) throw Error('没有收到模型回复。')
      if (controller.signal.aborted) throw Error('已停止。')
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
