import { Folder, GitBranch, Plus } from 'lucide-react'
import { useState } from 'react'
import { Option, Picker } from '../ui/Picker'
import type { useIsolation, Where } from './Worktree'
import { t } from '../../../../shared/i18n'

/** Com muitas branches, a busca é o caminho. */
const MAX_SHOWN = 50

/** Numa lista só: criar uma branch ou abrir uma que já existe, sempre numa worktree. */
export function BranchPicker({ info, where, choose, load }: ReturnType<typeof useIsolation>) {
  const [search, setSearch] = useState('')
  // Sem Git, só existe a própria pasta: não há o que escolher.
  if (!info || (!info.available && info.noGit)) return <div className="where" />
  if (!info.available) {
    return (
      <div className="where">
        <span className="where-fixed">
          <Folder /> {t('Project folder')}
        </span>
        <span className="muted">{info.reason}</span>
      </div>
    )
  }

  const { branch: current, branches, changes } = info
  const value = ('name' in where && where.name) || t('New branch')
  const from = t('From {branch}', { branch: current ?? t('where the folder is') })
  const term = search.trim()
  // O Git não aceita espaços em nomes de branch.
  const name = term.replace(/\s+/g, '-')
  const found = branches.filter((branch) => branch.name.toLowerCase().includes(term.toLowerCase()))
  const taken = name === current || branches.some((branch) => branch.name === name)

  return (
    <div className="where">
      <Picker
        name="Branch"
        value={value}
        title={t('Where the thread works')}
        align="left"
        onOpen={() => {
          setSearch('')
          load()
        }}
        button={
          <>
            <GitBranch />
            <span className="truncate">{value}</span>
          </>
        }
      >
        {(close) => {
          const pick = (next: Where) => () => {
            choose(next)
            close()
          }
          return (
            <>
              <input
                data-autofocus
                value={search}
                placeholder={t('Search or create a branch')}
                aria-label={t('Search or create a branch')}
                spellCheck={false}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  event.currentTarget
                    .closest('[role="menu"]')
                    ?.querySelector<HTMLElement>('[role^="menuitem"]:not(:disabled)')
                    ?.click()
                }}
              />
              {!term && (
                <Option
                  checked={where.kind === 'new' && !where.name}
                  icon={<Plus />}
                  title={t('New branch')}
                  description={from}
                  onPick={pick({ kind: 'new' })}
                />
              )}
              {found.slice(0, MAX_SHOWN).map(({ name: other, inUse }) => (
                <Option
                  key={other}
                  checked={where.kind === 'branch' && where.name === other}
                  disabled={inUse}
                  icon={<GitBranch />}
                  title={other}
                  description={inUse ? t('Already open in another worktree') : undefined}
                  onPick={pick({ kind: 'branch', name: other })}
                />
              ))}
              {found.length > MAX_SHOWN && <p>{t('{count} more. Search by name.', { count: found.length - MAX_SHOWN })}</p>}
              {/* O Git não abre a mesma branch em duas pastas. */}
              {term && current?.toLowerCase().includes(term.toLowerCase()) && (
                <Option
                  checked={false}
                  disabled
                  icon={<GitBranch />}
                  title={current}
                  description={t('Open in the project folder. Create a new one from it.')}
                  onPick={close}
                />
              )}
              {term && !taken && (
                <Option
                  checked={where.kind === 'new' && where.name === name}
                  icon={<Plus />}
                  title={t('Create "{name}"', { name })}
                  description={from}
                  onPick={pick({ kind: 'new', name })}
                />
              )}
            </>
          )
        }}
      </Picker>
      {where.kind === 'new' && changes > 0 && (
        <span className="warning" role="status">
          {changes === 1 ? t('1 uncommitted file is left out') : t('{count} uncommitted files are left out', { count: changes })}
        </span>
      )}
    </div>
  )
}
