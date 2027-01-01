import { FileDiff } from 'lucide-react'
import { useContext } from 'react'
import { isMarkdown } from '../../../../shared/documents'
import { editedFiles } from '../../../../shared/edits'
import type { ChatItem } from '../../../../shared/types'
import { folderName } from '../../lib/format'
import { useDisplayPath, Workspace } from '../../state/workspace'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

const MAX_SHOWN = 5

/**
 * Arquivos que as ferramentas de edição do turno gravaram. Só a quantidade: a entrada delas
 * não diz quantas linhas de fato mudaram.
 */
export function ChangedFilesCard({ items }: { items: ChatItem[] }) {
  const { showChanges, showDocument } = useContext(Workspace)
  const display = useDisplayPath()
  const paths = editedFiles(items)
  if (paths.length === 0) return null
  const title = paths.length === 1 ? t('1 file changed') : t('{count} files changed', { count: paths.length })
  return (
    <section className="changed-card" aria-label={title}>
      <div>
        <strong>{title}</strong>
        <Button onClick={showChanges}>
          <FileDiff /> {t('View changes')}
        </Button>
      </div>
      <ul>
        {paths.slice(0, MAX_SHOWN).map((path) => {
          const shown = display(path)
          const name = folderName(shown)
          return (
            <li key={path} title={path}>
              {isMarkdown(shown) && !shown.startsWith('/') ? (
                <button className="document-link" onClick={() => showDocument(shown)}>
                  {name}
                </button>
              ) : (
                <span>{name}</span>
              )}
              <small>{shown.slice(0, -name.length - 1)}</small>
            </li>
          )
        })}
        {paths.length > MAX_SHOWN && <li className="muted">{t('and {count} more', { count: paths.length - MAX_SHOWN })}</li>}
      </ul>
    </section>
  )
}
