import { resolve } from 'node:path'
import type { ShownTool } from '../acp-session'
import type { ToolCall } from '../acp/protocol'
import { t } from '../../../shared/i18n'

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** A ferramenta com os nomes e campos que a tela já sabe mostrar, pelo tipo que o ACP define. */
export function describeTool(cwd: string, call: ToolCall): ShownTool {
  const raw = call.rawInput ?? {}
  const diff = call.content?.find(({ type }) => type === 'diff')
  const path = text(diff?.path) || text(raw.file_path) || text(raw.path) || text(call.locations?.[0]?.path)
  const file = path && { file_path: resolve(cwd, path) }
  switch (call.kind) {
    case 'execute':
      return { name: 'Bash', input: { ...raw, command: text(raw.command) || text(call.title) } }
    case 'edit':
      if (!file) break
      if (diff && diff.oldText == null) return { name: 'Write', input: { ...file, content: text(diff.newText) } }
      return { name: 'Edit', input: { ...raw, ...file, ...(diff && { old_string: text(diff.oldText), new_string: text(diff.newText) }) } }
    case 'read':
      if (file) return { name: 'Read', input: { ...raw, ...file } }
      break
    case 'search':
      return { name: 'Grep', input: { ...raw, pattern: text(raw.pattern) || text(raw.query) || text(call.title) } }
    case 'fetch':
      return { name: 'WebFetch', input: { ...raw, url: text(raw.url) || text(call.title) } }
  }
  return { name: call.title || t('Tool'), input: raw }
}
