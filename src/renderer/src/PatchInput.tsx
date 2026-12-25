import { useDisplayPath } from './workspace'

type Change = {
  path: string
  kind: { type: 'add' | 'delete' | 'update'; move_path?: string | null }
  diff: string
}

const LABEL = { add: 'Criar', delete: 'Excluir', update: 'Editar' }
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
        {LABEL[kind.type]} {display(path)}
        {kind.move_path && ` → mover para ${display(kind.move_path)}`}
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
