import type { Summary } from '../../shared/types'
import { ago, folderName } from './format'
import { Matrix } from './Matrix'
import { ProjectBadge } from './ProjectBadge'
import { newest } from './queue'
import { rowState, useNow } from './Sidebar'

const MAX_THREADS = 5

type Props = { cwd: string; threads: Summary[]; unread: ReadonlySet<string>; onOpen: (id: string) => void }

/** O topo da tela de um projeto: o que está em aberto nele. */
export function ProjectHeader({ cwd, threads, unread, onOpen }: Props) {
  const now = useNow()
  const open = newest(threads.filter((thread) => !thread.archived && thread.cwd === cwd))
  return (
    <div className="bot-header project-header">
      <ProjectBadge cwd={cwd} />
      <h2>{folderName(cwd)}</h2>
      <p className="muted">
        {open.length === 0
          ? 'Nenhuma thread aberta'
          : `${open.length} ${open.length === 1 ? 'thread aberta' : 'threads abertas'}`}
      </p>
      {open.length > 0 && (
        <ul aria-label="Threads abertas">
          {open.slice(0, MAX_THREADS).map((thread) => {
            const [state, label] = rowState(thread, unread.has(thread.id))
            return (
              <li key={thread.id}>
                <button onClick={() => onOpen(thread.id)}>
                  <span className={`row-dot ${state}`}>{state === 'running' && <Matrix />}</span>
                  <span className="truncate">{thread.title}</span>
                  <small>{label ?? ago(thread.updatedAt, now)}</small>
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
