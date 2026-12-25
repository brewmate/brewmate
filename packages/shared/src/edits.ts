import type { ChatItem } from '@brewmate/contracts/types'

/** Só leem: terminar uma delas não muda nada na pasta. */
export const READ_ONLY_TOOLS = ['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch']

const EDIT_TOOLS = ['Edit', 'MultiEdit', 'Write', 'NotebookEdit', 'Patch']

/** Arquivos que as ferramentas de edição gravaram, sem repetir. */
export function editedFiles(items: ChatItem[]): string[] {
  return [
    ...new Set(
      items.flatMap((item) => {
        if (item.kind !== 'tool' || item.status !== 'done' || !EDIT_TOOLS.includes(item.name)) return []
        if (item.name === 'Patch') {
          const { changes } = item.input as { changes?: { path: string }[] }
          return (changes ?? []).map(({ path }) => path)
        }
        const path = item.input.file_path ?? item.input.notebook_path
        return typeof path === 'string' ? [path] : []
      })
    )
  ]
}
