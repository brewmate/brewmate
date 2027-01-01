import type { Summary } from '../../../../shared/types'
import { ago, folderName } from '../../lib/format'
import { Matrix } from '../ui/Matrix'
import { ProjectBadge } from '../ProjectBadge'
import { newest } from '../../state/queue'
import { rowState, useNow } from './Sidebar'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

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
          ? t('No open threads')
          : `${open.length} ${open.length === 1 ? t('open thread') : t('open threads')}`}
      </p>
      {open.length > 0 && (
        <ul aria-label={t('Open threads')}>
          {open.slice(0, MAX_THREADS).map((thread) => {
            const [state, label] = rowState(thread, unread.has(thread.id))
            return (
              <li key={thread.id}>
                <Button onClick={() => onOpen(thread.id)}>
                  <span className={`row-dot ${state}`}>{state === 'running' && <Matrix />}</span>
                  <span className="truncate">{thread.title}</span>
                  <small>{label ?? ago(thread.updatedAt, now)}</small>
                </Button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
