import { CalendarDays, Clock, Folder, FolderOpen, Gauge, GitBranch, SquarePlus, TrendingUp } from 'lucide-react'
import { useState, type CSSProperties, type ReactNode } from 'react'
import type { Changes } from '../../../../shared/changes'
import { isBotFolder } from '../../../../shared/bot-files'
import type { Limit, Summary, Usage } from '../../../../shared/types'
import { Totals } from '../diffs/ChangesPanel'
import { errorMessage } from '../../lib/format'
import { useNow } from '../sidebar/Sidebar'
import { locale, t } from '../../../../shared/i18n'

type Props = {
  summary: Summary
  changes?: Changes
  usage?: Usage
  onShowChanges: () => void
}

const HOUR = 3_600_000
/** Quanto dura cada limite, para saber o ritmo que o faria chegar ao fim. */
const SESSION_MS = 5 * HOUR
const WEEK_MS = 7 * 24 * HOUR
/** Quanto dá para estar atrás do ritmo, em pontos, sem virar aviso. */
const SLACK = 5

/** Onde a thread trabalha, o que mudou e quanto resta dos limites. */
export function Details({ summary, changes, usage, onShowChanges }: Props) {
  const [error, setError] = useState<string>()
  const { id, cwd, workdir, worktree, branch } = summary
  const open = () => {
    setError(undefined)
    window.ade.openFolder(id).catch((cause) => setError(errorMessage(cause)))
  }
  const { session, week, context } = usage ?? {}
  // Na pasta do projeto, que é o comum, não há o que dizer.
  const place = worktree ? t('Own worktree') : isBotFolder(cwd) ? t('Folder of the bot') : workdir !== cwd ? t('Worktree of the original thread') : undefined

  return (
    <aside className="details" aria-label={t('Thread details')}>
      {!worktree?.removed && (
        <button className="details-row" title={t('Open the folder: {workdir}', { workdir })} onClick={open}>
          <FolderOpen />
          <span>{t('Open the folder')}</span>
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {!worktree?.removed && (place || branch || changes?.state === 'ok') && <hr />}
      {place && <Row icon={<Folder />} label={place} />}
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
      {session && <LimitRow icon={<Clock />} label={t('Session')} limit={session} lasts={SESSION_MS} />}
      {week && <LimitRow icon={<CalendarDays />} label={t('Week')} limit={week} lasts={WEEK_MS} />}
      {context !== undefined && (
        <div className="details-row">
          <Gauge />
          <span>{t('Context')}</span>
          <Meter value={context} />
          <span className="details-value">
            <strong>{Math.round(context)}%</strong>
          </span>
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

/** O que resta de um limite; o risco na barra é onde ele estaria num ritmo constante. */
function LimitRow({ icon, label, limit, lasts }: { icon: ReactNode; label: string; limit: Limit; lasts: number }) {
  const now = useNow()
  const left = Math.max(0, Math.min(100, 100 - limit.used))
  const remaining = limit.resetsAt === undefined ? undefined : limit.resetsAt - now
  const even = remaining !== undefined && remaining > 0 && remaining <= lasts ? (remaining / lasts) * 100 : undefined
  const fast = even !== undefined && left < even - SLACK
  const resets = limit.resetsAt && new Date(limit.resetsAt).toLocaleString(locale())
  return (
    <div className={`details-row ${fast ? 'fast' : ''}`} title={resets ? t('Resets on {date}', { date: resets }) : undefined}>
      {icon}
      <span>{label}</span>
      <Meter value={left} even={even} />
      <span className="details-value">
        {fast && <TrendingUp aria-label={t('Faster than an even pace')} />}
        <strong>{Math.round(left)}%</strong>
        <span className="visually-hidden"> {t('left')}</span>
      </span>
    </div>
  )
}

function Meter({ value, even }: { value: number; even?: number }) {
  return (
    <span className="meter" aria-hidden>
      <span style={{ width: `${value}%` }} />
      {even !== undefined && <i style={{ '--at': `${even}%` } as CSSProperties} />}
    </span>
  )
}
