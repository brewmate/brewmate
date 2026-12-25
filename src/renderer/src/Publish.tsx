import { ArrowUpFromLine, GitCommitHorizontal, GitPullRequest } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { GitState } from '../../shared/changes'
import type { SessionStatus } from '../../shared/types'
import { errorMessage } from './format'

type Props = {
  id: string
  /** Sugestão de mensagem de commit. */
  title: string
  status: SessionStatus
  version: number
  onRefresh: () => Promise<void>
}

/** Commit, envio e pull request, sempre por clique da pessoa. */
export function Publish({ id, title, status, version, onRefresh }: Props) {
  const [git, setGit] = useState<GitState>()
  const [message, setMessage] = useState(title)
  const [busy, setBusy] = useState<string>()
  const [error, setError] = useState<string>()

  useEffect(() => {
    let stale = false
    window.ade.getGitState(id).then(
      (loaded) => !stale && setGit(loaded),
      () => !stale && setGit(undefined)
    )
    return () => {
      stale = true
    }
  }, [id, version])

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(label)
    setError(undefined)
    try {
      await action()
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      await onRefresh()
      setBusy(undefined)
    }
  }

  if (!git) return null
  const { uncommitted, ahead, branch, remote, canOpenPullRequest } = git
  const canPush = ahead > 0 && branch !== undefined && remote !== undefined
  if (uncommitted === 0 && !canPush && !canOpenPullRequest) return null
  const waiting = status !== 'idle'
  const files = `${uncommitted} ${uncommitted === 1 ? 'arquivo' : 'arquivos'}`

  return (
    <div className="publish">
      {uncommitted > 0 && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void run('Gravando…', () => window.ade.commit(id, message))
          }}
        >
          <input
            value={message}
            aria-label="Mensagem do commit"
            placeholder="Mensagem do commit"
            onChange={(event) => setMessage(event.target.value)}
          />
          <button
            className="primary"
            disabled={waiting || busy !== undefined || !message.trim()}
            title={waiting ? 'Espere o agente terminar' : `Commit de ${files} em ${branch ?? 'HEAD destacado'}`}
          >
            <GitCommitHorizontal /> Commit de {files}
          </button>
        </form>
      )}
      {canPush && (
        <button
          disabled={waiting || busy !== undefined}
          onClick={() => void run('Enviando…', () => window.ade.push(id))}
        >
          <ArrowUpFromLine />
          <span className="truncate">
            Enviar {ahead} {ahead === 1 ? 'commit' : 'commits'} para {remote}/{branch}
          </span>
        </button>
      )}
      {canOpenPullRequest && !canPush && (
        <button
          disabled={busy !== undefined}
          onClick={() => void run('Abrindo…', () => window.ade.openPullRequest(id))}
        >
          <GitPullRequest /> Criar pull request no GitHub
        </button>
      )}
      {busy && <p>{busy}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
