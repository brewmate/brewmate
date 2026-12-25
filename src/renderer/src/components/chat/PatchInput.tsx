import { useDisplayPath } from '../../state/workspace'
import { t } from '../../../../shared/i18n'

type Change = {
  path: string
  kind: { type: 'add' | 'delete' | 'update'; move_path?: string | null }
  diff: string
}

const LABEL = { add: 'Create', delete: 'Delete|file', update: 'Edit' } as const
const SIGN = { add: '+ ', delete: '- ', update: '' }

function lineClass(kind: Change['kind']['type'], line: string): string | undefined {
  if (kind === 'add' || (kind === 'update' && line.startsWith('+'))) return 'added'
  if (kind === 'delete' || (kind === 'update' && line.startsWith('-'))) return 'removed'
  if (line.startsWith('@@')) return 'hunk'
  return undefined
}

/** As alterações do Codex, por inteiro: é isto que a pessoa está aprovando. */
export function PatchInput({ changes }: { changes: Change[] }) {
  const display = useDisplayPath()
  return changes.map(({ path, kind, diff }) => (
    <div key={path}>
      <p className="path" title={path}>
        {t(LABEL[kind.type])} {display(path)}
        {kind.move_path && t(' → move to {path}', { path: display(kind.move_path) })}
      </p>
      <pre className="diff">
        {diff
          .replace(/\n$/, '')
          .split('\n')
          .map((line, index) => (
            <span key={index} className={lineClass(kind.type, line)}>
              {SIGN[kind.type]}
              {line}
              {'\n'}
            </span>
          ))}
      </pre>
    </div>
  ))
}
