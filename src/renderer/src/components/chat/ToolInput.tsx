import { useContext } from 'react'
import { PatchInput } from './PatchInput'
import { Prose } from './Prose'
import { useDisplayPath, Workspace } from '../../state/workspace'
import { t, type Label } from '../../../../shared/i18n'

type Input = Record<string, unknown>

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

const SUMMARY_KEYS = [
  'command', 'file_path', 'notebook_path', 'pattern', 'url', 'query', 'description', 'path'
]
const PATH_KEYS = ['file_path', 'notebook_path', 'path', 'cwd']

export function ToolSummary({ input }: { input: Input }) {
  const display = useDisplayPath()
  const key = SUMMARY_KEYS.find((name) => text(input[name]))
  const patched = Array.isArray(input.changes)
    ? input.changes.map((change: { path?: unknown }) => display(text(change?.path))).join(', ')
    : ''
  const value = key ? text(input[key]) : patched
  const isPath = key !== undefined && PATH_KEYS.includes(key)
  return (
    <span className="tool-summary" title={isPath ? value : undefined}>
      {isPath ? display(value) : value}
    </span>
  )
}

function Path({ value, suffix }: { value: string; suffix?: string }) {
  const display = useDisplayPath()
  return (
    <p className="path" title={value}>
      {display(value)}
      {suffix}
    </p>
  )
}

const SIGN = { added: '+', removed: '-', context: ' ' }

function Lines({ lines, kind }: { lines: string[]; kind: keyof typeof SIGN }) {
  return lines.map((line, index) => (
    <span key={index} className={kind}>
      {SIGN[kind]} {line}
      {'\n'}
    </span>
  ))
}

/** O trecho trocado. As linhas iguais no começo e no fim aparecem uma vez só, sem sinal. */
function Replacement({ before, after }: { before: string; after: string }) {
  const old = before ? before.split('\n') : []
  const next = after ? after.split('\n') : []
  const shortest = Math.min(old.length, next.length)
  let start = 0
  while (start < shortest && old[start] === next[start]) start++
  let end = 0
  while (end < shortest - start && old.at(-1 - end) === next.at(-1 - end)) end++
  return (
    <pre className="diff">
      <Lines lines={old.slice(0, start)} kind="context" />
      <Lines lines={old.slice(start, old.length - end)} kind="removed" />
      <Lines lines={next.slice(start, next.length - end)} kind="added" />
      <Lines lines={old.slice(old.length - end)} kind="context" />
    </pre>
  )
}

const FIELD: Record<string, Label> = {
  file_path: 'File',
  notebook_path: 'File',
  path: 'Path',
  cwd: 'Folder',
  pattern: 'Pattern',
  glob: 'Files',
  query: 'Query',
  url: 'Address',
  prompt: 'Prompt',
  description: 'Description',
  action: 'Action',
  extraPermissions: 'Extra permissions',
  request: 'Request',
  details: 'Details|request'
}

/** Todos os campos da entrada; os que não têm nome no app ficam com o original. */
function Fields({ entries }: { entries: [string, unknown][] }) {
  const display = useDisplayPath()
  if (entries.length === 0) return <p className="path">{t('No parameters')}</p>
  return (
    <dl className="fields">
      {entries.map(([key, value], index) => {
        const isPath = PATH_KEYS.includes(key) && typeof value === 'string'
        return (
          <div key={index}>
            <dt>{FIELD[key] ? t(FIELD[key]) : key}</dt>
            <dd title={isPath ? value : undefined}>
              {isPath ? display(value) : typeof value === 'string' ? value : JSON.stringify(value, null, 2)}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/** Mostra por inteiro o que a ferramenta vai fazer: é isto que a pessoa está aprovando. */
export function ToolInput({ name, input }: { name: string; input: Input }) {
  const { cwd: workdir } = useContext(Workspace)
  if (name === 'Bash') {
    const { command, description, ...rest } = input
    // A pasta só interessa quando não é a da thread.
    if (rest.cwd === workdir) delete rest.cwd
    const others = Object.entries(rest)
    return (
      <>
        <pre className="command">{text(command)}</pre>
        {others.length > 0 && <Fields entries={others} />}
      </>
    )
  }
  if (name === 'Patch' && Array.isArray(input.changes)) return <PatchInput changes={input.changes} />
  if (name === 'Edit') {
    return (
      <>
        <Path
          value={text(input.file_path)}
          suffix={input.replace_all === true ? t(' (all occurrences)') : ''}
        />
        <Replacement before={text(input.old_string)} after={text(input.new_string)} />
      </>
    )
  }
  if (name === 'Write') {
    return (
      <>
        <Path value={text(input.file_path)} />
        <pre className="diff">
          <Lines lines={text(input.content).split('\n')} kind="added" />
        </pre>
      </>
    )
  }
  if (name === 'ExitPlanMode' && text(input.plan)) return <Prose text={text(input.plan)} />
  if (name === 'AskUserQuestion' && Array.isArray(input.questions)) {
    return (
      <Fields
        entries={input.questions.map((asked: { header?: unknown; question?: unknown }) => [
          text(asked?.header) || t('Question'),
          asked?.question
        ])}
      />
    )
  }
  return <Fields entries={Object.entries(input)} />
}
