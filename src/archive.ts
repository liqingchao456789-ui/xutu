import { create } from 'zustand'
import type { ImportedChat } from './utils/importChats'
import { matchArchiveRows, type ArchiveMatch } from './utils/projectArchive'
import { currentProject } from './host'

// Explicit opt-in. Keep only the parsed text archive, never the original
// files, attachments, credentials or live file-system handles.
type Archive = { rows: ImportedChat[]; updated: number }
type ArchiveState = {
  saved?: Archive
  match?: ArchiveMatch
  busy: boolean
  error: string
}
export const archive = create<ArchiveState>(() => ({ busy: false, error: '' }))
let ready = false
function access(change?: Archive | null) {
  return new Promise<Archive | undefined>((resolve, reject) => {
    const open = indexedDB.open('xutu-chatgpt-archive', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('archive')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('archive', change === undefined ? 'readonly' : 'readwrite')
      const store = tx.objectStore('archive')
      if (change === null) store.delete('last')
      else if (change) store.put(change, 'last')
      const request = change === undefined ? store.get('last') : undefined
      tx.oncomplete = () => {
        db.close()
        resolve(request?.result ?? change ?? undefined)
      }
      tx.onabort = () => {
        db.close()
        reject(tx.error)
      }
    }
  })
}
export async function refreshArchive(rows?: ImportedChat[] | null) {
  const state = archive.getState()
  if (state.busy) return
  archive.setState({ busy: true, error: '' })
  try {
    const saved =
      rows === undefined && ready
        ? state.saved
        : await access(
            rows === undefined ? undefined : rows === null ? null : { rows, updated: Date.now() },
          )
    ready = true
    const host = currentProject()
    const match = saved && host ? matchArchiveRows(saved.rows, host) : undefined
    archive.setState({ saved, match })
  } catch {
    archive.setState({ error: '无法访问本地会话副本，请检查扩展的存储空间。仍可手动导入文件。' })
  } finally {
    archive.setState({ busy: false })
  }
}
