import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import type { ToolCall } from '../acp/protocol'
import { t } from '../../../shared/i18n'

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

/** O caminho que o Grok vai usar: ele expande `~`, e o resto parte da pasta da thread. */
export function toolPath(cwd: string, path: string): string {
  return path === '~' || path.startsWith('~/') ? join(homedir(), path.slice(1)) : resolve(cwd, path)
}

/** A ferramenta com os nomes e campos que a tela já sabe mostrar; o resto vai como veio. */
export function describeTool(cwd: string, call: ToolCall): { name: string; input: Record<string, unknown> } {
  const { variant, ...raw } = call.rawInput ?? {}
  const at = (path: unknown): string => toolPath(cwd, text(path))
  switch (variant) {
    case 'Bash':
      return { name: 'Bash', input: raw }
    case 'SearchReplace':
      return { name: 'Edit', input: { ...raw, file_path: at(raw.file_path) } }
    case 'Write':
      return { name: 'Write', input: { ...raw, file_path: at(raw.file_path) } }
    case 'ReadFile': {
      const path = text(raw.path) || text(raw.target_file) || text(raw.file_path)
      return { name: 'Read', input: path ? { ...raw, file_path: at(path) } : raw }
    }
    case 'Grep':
    case 'WebSearch':
    case 'WebFetch':
      return { name: variant, input: raw }
    case 'ListDir':
      return { name: 'Glob', input: { ...raw, path: at(raw.target_directory) } }
    case 'MCPTool':
      return { name: text(raw.tool_name) || 'MCP', input: raw }
    default:
      return { name: text(variant) || call.title || t('Tool'), input: raw }
  }
}

/** O texto que a ferramenta devolveu. */
export function toolResult({ content }: ToolCall): string {
  return (content ?? []).flatMap((part) => (part.content?.text ? [part.content.text] : [])).join('\n')
}

/** Um comando que rodou e saiu com erro chega como concluído. */
export function toolFailed({ status, rawOutput }: ToolCall): boolean {
  return status === 'failed' || (typeof rawOutput?.exit_code === 'number' && rawOutput.exit_code !== 0)
}
