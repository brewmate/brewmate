import { CalendarDays, Clock, Folder, FolderOpen, Gauge, GitBranch, SquarePlus } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import type { Changes } from '../../../../shared/changes'
import { isBotFolder } from '../../../../shared/bot-files'
import type { Limit, Summary, Usage } from '../../../../shared/types'
import { Totals } from '../diffs/ChangesPanel'
import { errorMessage, folderName } from '../../lib/format'
import { locale, t } from '../../../../shared/i18n'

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
    <aside className="details" aria-label={t('Thread details')}>
      <div className="details-row">
        <Folder />
        <strong className="truncate" title={cwd}>
          {folderName(cwd)}
        </strong>
        {!worktree?.removed && (
          <button className="icon" title={t('Open the folder: {workdir}', { workdir })} aria-label={t('Open the folder')} onClick={open}>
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
        label={worktree ? t('Own worktree') : isBotFolder(cwd) ? t('Folder of the bot') : workdir === cwd ? t('Project folder') : t('Worktree of the original thread')}
      />
      {branch && <Row icon={<GitBranch />} label={branch} />}
      {changes?.state === 'ok' && (
        <button className="details-row" onClick={onShowChanges}>
          <SquarePlus />
          <span>{t('Changes')}</span>
          <span className="details-value">
            <Totals additions={changes.additions} deletions={changes.deletions} />
          </span>
        </button>
      )}
      {(session || week || context !== undefined) && <hr />}
      {session && <LimitRow icon={<Clock />} label={t('Session')} limit={session} />}
      {week && <LimitRow icon={<CalendarDays />} label={t('Week')} limit={week} />}
      {context !== undefined && (
        <div className="details-row">
          <Gauge />
          <span>{t('Context')}</span>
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
  const resets = limit.resetsAt && new Date(limit.resetsAt).toLocaleString(locale())
  return (
    <div className="details-row" title={resets ? t('Resets on {date}', { date: resets }) : undefined}>
      {icon}
      <span>{label}</span>
      <span className="details-value">
        <strong>{Math.max(0, Math.round(100 - limit.used))}%</strong> {t('left')}
      </span>
    </div>
  )
}
