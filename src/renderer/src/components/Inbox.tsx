import { Check, RotateCcw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { avatarOf } from '../../../shared/avatar'
import type { Bot, Summary } from '../../../shared/types'
import { AgentLogo } from './AgentLogo'
import { AGENT } from '../lib/agents'
import { BotAvatar } from './bots/BotAvatar'
import { ago, folderName } from '../lib/format'
import { needsYou, newest } from '../state/queue'
import { Matrix } from './ui/Matrix'
import { ProjectBadge } from './ProjectBadge'
import { rowState, useNow } from './sidebar/Sidebar'
import { t, type Label } from '../../../shared/i18n'
import { Button, IconButton } from './ui/Button'

type Props = {
  conversations: Summary[]
  bots: Bot[]
  unread: ReadonlySet<string>
  onOpen: (id: string) => void
  onConclude: (id: string) => void
  onReopen: (id: string) => void
  onNew: () => void
}

type Tab = 'needsYou' | 'running' | 'done'

/** Uma linha por thread, para ver de uma vez o que falta fechar. */
export function Inbox({ conversations, bots, unread, onOpen, onConclude, onReopen, onNew }: Props) {
  const [tab, setTab] = useState<Tab>('needsYou')
  const now = useNow()
  const list = useRef<HTMLUListElement>(null)
  const lists: Record<Tab, Summary[]> = {
    needsYou: needsYou(conversations),
    running: newest(conversations.filter(({ archived, status }) => !archived && status === 'running')),
    done: newest(conversations.filter(({ archived }) => archived))
  }
  const tabs: [Tab, string][] = [
    ['needsYou', t('Needs you')],
    ['running', t('Working')],
    ['done', t('Finished')]
  ]
  const shown = lists[tab]

  // Já com a primeira linha em foco, Enter abre e as setas andam.
  useEffect(() => list.current?.querySelector<HTMLElement>('.inbox-open')?.focus(), [tab])

  return (
    <div className="inbox">
      <div className="inbox-tabs">
        {tabs.map(([key, label]) => (
          <Button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>
            {label}
            {key !== 'done' && lists[key].length > 0 && <span>{lists[key].length}</span>}
          </Button>
        ))}
      </div>
      {shown.length === 0 ? (
        <div className="inbox-empty">
          <h2>{t(EMPTY[tab])}</h2>
          {tab === 'needsYou' && (
            <Button variant="primary" onClick={onNew}>
              {t('New thread')}
            </Button>
          )}
        </div>
      ) : (
        <ul
          ref={list}
          onKeyDown={(event) => {
            const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
            if (!step) return
            event.preventDefault()
            const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('.inbox-open')]
            const current = rows.findIndex((row) => row.parentElement!.contains(document.activeElement))
            rows[Math.max(0, Math.min(rows.length - 1, current + step))]?.focus()
          }}
        >
          {shown.map((summary) => {
            const { id, cwd, provider, title, status, archived, waitingFor, preview, botId } = summary
            const bot = bots.find((other) => other.id === botId)
            const [state, label] = archived ? [''] : rowState(summary, unread.has(id))
            return (
              <li key={id} className={state && state !== 'running' ? 'fresh' : ''}>
                <button className="inbox-open" onClick={() => onOpen(id)}>
                  <span className={`row-dot ${state}`}>{state === 'running' && <Matrix />}</span>
                  {label && <span className="visually-hidden">{label}</span>}
                  <span className="inbox-who" title={folderName(cwd)}>
                    <ProjectBadge cwd={cwd} />
                    {bot && <BotAvatar avatar={avatarOf(bot)} />}
                    {!bot && <AgentLogo provider={provider} />}
                    <span className="truncate">{bot?.name ?? AGENT[provider].subject}</span>
                  </span>
                  <span className="inbox-text truncate">
                    <strong>{title}</strong>
                    {waitingFor ? <code>{waitingFor}</code> : preview}
                  </span>
                  <span className="inbox-time">{ago(summary.updatedAt, now)}</span>
                </button>
                {archived ? (
                  <IconButton label={t('Reopen')} onClick={() => onReopen(id)}>
                    <RotateCcw />
                  </IconButton>
                ) : (
                  status === 'idle' && (
                    <IconButton label={t('Finish')} onClick={() => onConclude(id)}>
                      <Check />
                    </IconButton>
                  )
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

const EMPTY: Record<Tab, Label> = {
  needsYou: 'Nothing needs you',
  running: 'Nobody is working right now',
  done: 'No finished threads'
}
