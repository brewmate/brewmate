import { Folder, GitBranch, Plus } from 'lucide-react'
import { useState } from 'react'
import { Option, Picker } from './Picker'
import type { useIsolation, Where } from './Worktree'

/** Com muitas branches, a busca é o caminho. */
const MAX_SHOWN = 50

/** Numa lista só: criar uma branch ou abrir uma que já existe, sempre numa worktree. */
export function BranchPicker({ info, where, choose, load }: ReturnType<typeof useIsolation>) {
  const [search, setSearch] = useState('')
  if (!info) return <div className="where" />
  if (!info.available) {
    return (
      <div className="where">
        <span className="where-fixed">
          <Folder /> Pasta do projeto
        </span>
        <span className="muted">{info.reason}</span>
      </div>
    )
  }

  const { branch: current, branches, changes } = info
  const value = ('name' in where && where.name) || 'Nova branch'
  const from = `A partir de ${current ?? 'onde a pasta está'}`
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
        title="Onde a thread trabalha"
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
                placeholder="Buscar ou criar branch"
                aria-label="Buscar ou criar branch"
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
                  title="Nova branch"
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
                  description={inUse ? 'Já está aberta em outra worktree' : undefined}
                  onPick={pick({ kind: 'branch', name: other })}
                />
              ))}
              {found.length > MAX_SHOWN && <p>Mais {found.length - MAX_SHOWN}. Busque pelo nome.</p>}
              {/* O Git não abre a mesma branch em duas pastas. */}
              {term && current?.toLowerCase().includes(term.toLowerCase()) && (
                <Option
                  checked={false}
                  disabled
                  icon={<GitBranch />}
                  title={current}
                  description="Aberta na pasta do projeto. Crie uma a partir dela."
                  onPick={close}
                />
              )}
              {term && !taken && (
                <Option
                  checked={where.kind === 'new' && where.name === name}
                  icon={<Plus />}
                  title={`Criar "${name}"`}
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
          {changes === 1 ? '1 arquivo sem commit fica de fora' : `${changes} arquivos sem commit ficam de fora`}
        </span>
      )}
    </div>
  )
}
