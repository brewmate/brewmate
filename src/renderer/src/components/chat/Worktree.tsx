import { GitBranch } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import type { CreateOptions, Isolation, Summary } from '../../../../shared/types'
import { errorMessage } from '../../lib/format'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

/** Onde a próxima thread trabalha: sempre numa worktree, quando o projeto usa Git. */
export type Where =
  /** Uma branch nova numa worktree; sem nome, ele é automático. */
  | { kind: 'new'; name?: string }
  /** A própria pasta do projeto, só quando não dá para criar worktree. */
  | { kind: 'folder' }
  /** Uma branch que já existe, aberta numa worktree. */
  | { kind: 'branch'; name: string }

/** As branches do projeto e a que a pessoa escolheu; o padrão é uma nova. */
export function useIsolation(cwd: string | undefined) {
  const [loaded, setLoaded] = useState<{ cwd: string; info: Isolation }>()
  const [choice, setChoice] = useState<{ cwd: string; where: Where }>()

  const load = useCallback(() => {
    if (!cwd) return () => {}
    let current = true
    void window.ade
      .isolation(cwd)
      .catch((error): Isolation => ({ available: false, reason: errorMessage(error) }))
      .then((info) => current && setLoaded({ cwd, info }))
    return () => {
      current = false
    }
  }, [cwd])
  useEffect(() => {
    let cancel = load()
    // A pessoa pode ter mexido no Git fora do app.
    const reload = () => {
      cancel()
      cancel = load()
    }
    window.addEventListener('focus', reload)
    return () => {
      cancel()
      window.removeEventListener('focus', reload)
    }
  }, [load])

  const info = loaded && loaded.cwd === cwd ? loaded.info : undefined
  const chosen = choice && choice.cwd === cwd ? choice.where : undefined
  const where: Where = info?.available ? (chosen && stillValid(chosen, info.branches) ? chosen : { kind: 'new' }) : { kind: 'folder' }
  return {
    info,
    where,
    load,
    choose: (next: Where) => cwd && setChoice({ cwd, where: next }),
    /** Depois do envio, a próxima thread volta ao padrão. */
    reset: () => setChoice(undefined)
  }
}

/** A branch pode ter sido apagada, aberta em outra worktree ou criada enquanto a tela esperava. */
function stillValid(where: Where, branches: { name: string; inUse: boolean }[]): boolean {
  const named = 'name' in where && branches.find(({ name }) => name === where.name)
  return where.kind === 'branch' ? Boolean(named && !named.inUse) : !named
}

/** Como a escolha vai no pedido de criação. */
export function toCreate(where: Where): Pick<CreateOptions, 'isolate' | 'branch'> {
  if (where.kind === 'folder') return { isolate: false }
  if (!where.name) return { isolate: true }
  return { isolate: true, branch: { name: where.name, create: where.kind === 'new' } }
}

/** Situação da worktree da thread aberta, com a remoção quando ela está concluída. */
export function WorktreeBar({ summary }: { summary: Summary }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const { id, worktree, archived, status, branch } = summary
  if (!worktree) return null
  const { removed, missing, path } = worktree
  // Em uso normal, a branch já está na caixa de texto e nos detalhes.
  if (!removed && !missing && !archived) return null

  const remove = async () => {
    setBusy(true)
    setError(undefined)
    try {
      await window.ade.removeWorktree(id)
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="worktree-bar">
      <GitBranch />
      {removed ? (
        <span>
          {t('Worktree removed.')}
          {removed.kept.length > 0 && t(' Branch kept: {branches}', { branches: removed.kept.join(', ') })}
        </span>
      ) : missing ? (
        <span className="error" title={path}>
          {t('The worktree folder was not found.')}
        </span>
      ) : (
        <span className="truncate" title={path}>
          {t('Own worktree · {branch}', { branch: branch ?? t('detached HEAD') })}
        </span>
      )}
      {!removed && archived && status === 'idle' && (
        <Button variant="danger" disabled={busy} onClick={() => void remove()}>
          {t('Remove worktree')}
        </Button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
