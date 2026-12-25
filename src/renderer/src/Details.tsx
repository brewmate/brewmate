import { CalendarDays, Clock, Folder, FolderOpen, Gauge, GitBranch, SquarePlus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Changes } from '../../shared/changes'
import type { Limit, Summary, Usage } from '../../shared/types'
import { Totals } from './ChangesPanel'
import { errorMessage, folderName } from './format'

type Props = {
  summary: Summary
  changes?: Changes
  usage?: Usage
  onShowChanges: () => void
}

/** Onde a thread trabalha, o que mudou e quanto resta dos limites. */
export function Details({ summary, changes, usage, onShowChanges }: Props) {
  const [error, setError] = useState<string>()
  const { id, cwd, workdir, worktree, branch } = summary
  const open = () => {
    setError(undefined)
    window.ade.openFolder(id).catch((cause) => setError(errorMessage(cause)))
  }
  const { session, week, context } = usage ?? {}

  return (
    <aside className="details" aria-label="Detalhes da thread">
      <div className="details-row">
        <Folder />
        <strong className="truncate" title={cwd}>
          {folderName(cwd)}
        </strong>
        {!worktree?.removed && (
          <button className="icon" title={`Abrir a pasta: ${workdir}`} aria-label="Abrir a pasta" onClick={open}>
            <FolderOpen />
          </button>
        )}
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <hr />
      <Row
        icon={<Folder />}
        label={worktree ? 'Worktree própria' : workdir === cwd ? 'Pasta do projeto' : 'Worktree da thread de origem'}
      />
      {branch && <Row icon={<GitBranch />} label={branch} />}
      {changes?.state === 'ok' && (
        <button className="details-row" onClick={onShowChanges}>
          <SquarePlus />
          <span>Mudanças</span>
          <span className="details-value">
            <Totals additions={changes.additions} deletions={changes.deletions} />
          </span>
        </button>
      )}
      {(session || week || context !== undefined) && <hr />}
      {session && <LimitRow icon={<Clock />} label="Sessão" limit={session} />}
      {week && <LimitRow icon={<CalendarDays />} label="Semana" limit={week} />}
      {context !== undefined && (
        <div className="details-row">
          <Gauge />
          <span>Contexto</span>
          <span className="meter" aria-hidden>
            <span style={{ width: `${context}%` }} />
          </span>
          <span className="details-value">{Math.round(context)}%</span>
        </div>
      )}
    </aside>
  )
}

function Row({ icon, label }: { icon: ReactNode; label: string }) {
  return (
    <div className="details-row">
      {icon}
      <span className="truncate" title={label}>
        {label}
      </span>
    </div>
  )
}

function LimitRow({ icon, label, limit }: { icon: ReactNode; label: string; limit: Limit }) {
  const resets = limit.resetsAt && new Date(limit.resetsAt).toLocaleString('pt-BR')
  return (
    <div className="details-row" title={resets ? `Renova em ${resets}` : undefined}>
      {icon}
      <span>{label}</span>
      <span className="details-value">
        <strong>{Math.max(0, Math.round(100 - limit.used))}%</strong> livre
      </span>
    </div>
  )
}
