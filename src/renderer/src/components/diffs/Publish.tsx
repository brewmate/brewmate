import { ArrowUpFromLine, GitCommitHorizontal, GitPullRequest } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { GitState } from '../../../../shared/changes'
import type { SessionStatus } from '../../../../shared/types'
import { errorMessage } from '../../lib/format'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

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
  const files = `${uncommitted} ${uncommitted === 1 ? t('file') : t('files')}`

  return (
    <div className="publish">
      {uncommitted > 0 && (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            void run(t('Committing…'), () => window.ade.commit(id, message))
          }}
        >
          <input
            value={message}
            aria-label={t('Commit message')}
            placeholder={t('Commit message')}
            onChange={(event) => setMessage(event.target.value)}
          />
          <Button
            variant="primary"
            disabled={waiting || busy !== undefined || !message.trim()}
            title={waiting ? t('Wait for the agent to finish') : t('Commit {files} on {branch}', { files, branch: branch ?? t('detached HEAD') })}
          >
            <GitCommitHorizontal /> {t('Commit {files}', { files })}
          </Button>
        </form>
      )}
      {canPush && (
        <Button
          disabled={waiting || busy !== undefined}
          onClick={() => void run(t('Pushing…'), () => window.ade.push(id))}
        >
          <ArrowUpFromLine />
          <span className="truncate">
            {ahead === 1
              ? t('Push 1 commit to {target}', { target: `${remote}/${branch}` })
              : t('Push {count} commits to {target}', { count: ahead, target: `${remote}/${branch}` })}
          </span>
        </Button>
      )}
      {canOpenPullRequest && !canPush && (
        <Button
          disabled={busy !== undefined}
          onClick={() => void run(t('Opening…'), () => window.ade.openPullRequest(id))}
        >
          <GitPullRequest /> {t('Create pull request on GitHub')}
        </Button>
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
