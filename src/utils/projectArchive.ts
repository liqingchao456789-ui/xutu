import { parseChatExports, type External, type ImportedChat } from './importChats'
import { initialSelection, type Group } from './projectImport'

export type ArchiveMatch = {
  rows: ImportedChat[]
  group?: Group
  /** Indexes in rows, suitable for the existing import preview. */
  indexes: number[]
  kind: 'project' | 'conversation' | 'conflict' | 'none'
  matched: boolean
  reason: string
}

/** Match only the active ChatGPT page against a user-selected local archive. */
export function matchProjectArchive(inputs: unknown[], host?: External): ArchiveMatch {
  // Do not let the URL alone turn an unverified gizmo_id into a project.
  const rows = parseChatExports(inputs).map((row) =>
    row.membershipConflict ? { ...row, sourceConflict: true } : row,
  )
  return matchArchiveRows(rows, host)
}

export function matchArchiveRows(rows: ImportedChat[], host?: External): ArchiveMatch {
  const manual = (
    kind: Exclude<ArchiveMatch['kind'], 'project'>,
    reason: string,
    indexes: number[] = [],
  ): ArchiveMatch => ({ rows, indexes, kind, reason, matched: false })
  if (host?.provider !== 'chatgpt' || (!host.projectId && !host.conversationId))
    return manual('none', '当前页面没有项目或会话标识，请打开对应的 ChatGPT 项目或手动选择。')

  const current = host.conversationId
    ? rows.find((row) => row.external?.conversationId === host.conversationId)
    : undefined
  if (current?.sourceConflict)
    return manual('conflict', '导出文件中当前会话的版本或项目归属有冲突，请核对后重新选择文件。')
  const projectId = current?.external?.projectId
  if (host.projectId && projectId && projectId !== host.projectId)
    return manual('conflict', '当前会话在导出文件中属于另一项目，请确认当前页面和导出时间。')

  const { group, indexes } = initialSelection(rows, host)
  if (!group) {
    if (current)
      return manual(
        'conversation',
        '仅匹配到当前会话，未确认项目归属，请手动核对其他会话。',
        indexes,
      )
    if (host.projectId && rows.some((row) => row.candidateId === host.projectId))
      return manual('none', '只有 gizmo_id，可能是自定义 GPT。请补充项目目录或手动核对会话。')
    return manual('none', '导出文件中没有匹配当前页面的项目或会话，请更换文件或手动选择。')
  }
  if (!indexes.length)
    return manual('conflict', '该项目中的会话有版本或归属冲突，请核对后重新选择文件。')

  // Rows lacking stable IDs are available for manual selection but would be
  // duplicated every time a user refreshed the same project.
  const stable = indexes.filter((i) => rows[i].external?.conversationId)
  if (!stable.length)
    return manual('none', '项目已找到，但会话缺少有效标识，请手动选择以免重复导入。')
  const skipped = group.indexes.length - stable.length
  return {
    rows,
    group,
    indexes: stable,
    matched: true,
    kind: 'project',
    reason: skipped ? '已跳过 ' + skipped + ' 段有冲突或缺少会话标识的记录。' : '',
  }
}
