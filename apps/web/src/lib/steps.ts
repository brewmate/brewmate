import type { ChatItem } from '@brewmate/contracts/types'
import { t } from '@brewmate/shared/i18n'

type Tool = Extract<ChatItem, { kind: 'tool' }>

const EDITS = ['Edit', 'Write', 'Patch', 'NotebookEdit']
const READS = ['Read', 'Grep', 'Glob']

const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

function editedPaths({ input }: Tool): string[] {
  if (Array.isArray(input.changes)) {
    return input.changes.map((change: { path?: unknown }) => String(change?.path))
  }
  return [String(input.file_path ?? input.notebook_path)]
}

/** "Rodou 2 comandos, mudou 1 arquivo". O que falhou não conta como feito. */
export function describeSteps(tools: Tool[]): string {
  const done = tools.filter(({ status }) => status !== 'error')
  const failed = tools.length - done.length
  const commands = done.filter(({ name }) => name === 'Bash').length
  const files = new Set(done.filter(({ name }) => EDITS.includes(name)).flatMap(editedPaths)).size
  const reads = done.filter(({ name }) => READS.includes(name)).length
  const others = done.filter(({ name }) => ![...EDITS, ...READS, 'Bash'].includes(name)).length
  const text = [
    commands && t('ran {what}', { what: count(commands, t('command'), t('commands')) }),
    files && t('changed {what}', { what: count(files, t('file'), t('files')) }),
    reads && t('made {what}', { what: count(reads, t('lookup'), t('lookups')) }),
    others && t('used {what}', { what: count(others, t('other tool'), t('other tools')) }),
    failed && count(failed, t('step not completed'), t('steps not completed'))
  ]
    .filter(Boolean)
    .join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}
