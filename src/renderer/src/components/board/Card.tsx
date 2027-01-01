import { Check, CircleAlert, Play, RotateCcw } from 'lucide-react'
import { useState, type DragEvent, type KeyboardEvent, type ReactNode } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import { taskTitle, type Task, type TaskLabel } from '../../../../shared/tasks'
import type { Bot, Provider, Summary } from '../../../../shared/types'
import type { Total } from '../../hooks/useTotals'
import { AGENT } from '../../lib/agents'
import { isStuck, LABEL_NAME } from '../../lib/board'
import { ago } from '../../lib/format'
import { AgentLogo } from '../AgentLogo'
import { BotAvatar } from '../bots/BotAvatar'
import { Totals } from '../diffs/ChangesPanel'
import { Rename, returnTime, rowState } from '../sidebar/Sidebar'
import { runThreadMenu, threadMenu, type ThreadActions } from '../sidebar/threadMenu'
import { Matrix } from '../ui/Matrix'
import { Menu, type MenuItem } from '../ui/Menu'
import { t } from '../../../../shared/i18n'
import { IconButton } from '../ui/Button'

export type DragProps = {
  dragging: boolean
  onDragStart?: (event: DragEvent) => void
  onDragEnd: () => void
}

type FrameProps = {
  /** A mesma na tarefa e na thread que ela virou. */
  id: string
  title: string
  label?: TaskLabel
  bot?: Bot
  provider?: Provider
  className?: string
  drag: DragProps
  menu: MenuItem[]
  shortcuts?: string
  onMenu: (chosen: string) => void
  onOpen: (event: { metaKey: boolean; ctrlKey: boolean }) => void
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
  /** O botão no canto. */
  action?: ReactNode
  children: ReactNode
}

function Frame({ id, title, label, bot, provider, className = '', drag, menu, shortcuts, onMenu, onOpen, onKeyDown, action, children }: FrameProps) {
  const [at, setAt] = useState<{ x: number; y: number }>()
  const who = bot?.name ?? (provider && AGENT[provider].subject)
  return (
    <li
      data-card={id}
      className={`card ${className} ${drag.dragging ? 'dragging' : ''}`}
      draggable={drag.onDragStart !== undefined}
      onDragStart={drag.onDragStart}
      onDragEnd={drag.onDragEnd}
      onContextMenu={(event) => {
        event.preventDefault()
        setAt({ x: event.clientX, y: event.clientY })
      }}
    >
      {at && <Menu label={t('Options for {title}', { title })} at={at} items={menu} onPick={onMenu} onClose={() => setAt(undefined)} />}
      <button
        className="card-main"
        aria-keyshortcuts={shortcuts}
        onClick={onOpen}
        onKeyDown={(event) => {
          // O macOS não tem tecla para o botão direito.
          if (event.key === 'F10' && event.shiftKey) {
            event.preventDefault()
            const { left, bottom } = event.currentTarget.getBoundingClientRect()
            return setAt({ x: left, y: bottom })
          }
          onKeyDown?.(event)
        }}
      >
        {label && (
          <span className="card-label">
            <span className={`label-dot ${label}`} /> {t(LABEL_NAME[label])}
          </span>
        )}
        <span className="card-title">{title}</span>
        <span className="card-detail">{children}</span>
      </button>
      <span className="card-corner">
        {who && (
          <span className="card-who" title={who}>
            <span className="visually-hidden">{who}</span>
            {bot ? <BotAvatar avatar={avatarOf(bot)} /> : <AgentLogo provider={provider!} />}
          </span>
        )}
        {action}
      </span>
    </li>
  )
}

type TaskCardProps = {
  task: Task
  bot?: Bot
  drag: DragProps
  first: boolean
  last: boolean
  onEdit: () => void
  onStart: () => void
  onRemove: () => void
  onMove: (step: 1 | -1) => void
}

export function TaskCard({ task, bot, drag, first, last, onEdit, onStart, onRemove, onMove }: TaskCardProps) {
  const { starting } = task
  const title = taskTitle(task)
  const details = task.text.trim().split('\n').slice(1).find((line) => line.trim())
  const run: Record<string, () => void> = { start: onStart, edit: onEdit, up: () => onMove(-1), down: () => onMove(1), delete: onRemove }
  return (
    <Frame
      id={task.id}
      title={title}
      label={task.label}
      bot={bot}
      provider={task.provider}
      drag={starting ? { ...drag, onDragStart: undefined } : drag}
      shortcuts="Alt+ArrowUp Alt+ArrowDown"
      menu={[
        { id: 'start', label: t('Start'), disabled: starting },
        { id: 'edit', label: t('Edit…'), disabled: starting },
        { separator: true },
        { id: 'up', label: t('Move up'), disabled: first },
        { id: 'down', label: t('Move down'), disabled: last },
        { separator: true },
        { id: 'delete', label: t('Delete…'), danger: true, disabled: starting }
      ]}
      onMenu={(chosen) => run[chosen]?.()}
      onOpen={() => !starting && onEdit()}
      onKeyDown={(event) => {
        const step = { ArrowUp: -1, ArrowDown: 1 }[event.key] as 1 | -1 | undefined
        if (!step || !event.altKey) return
        event.preventDefault()
        if (step === -1 ? !first : !last) onMove(step)
      }}
      action={
        !starting && (
          <IconButton title={t('Start')} label={t('Start: {title}', { title })} onClick={onStart}>
            <Play />
          </IconButton>
        )
      }
    >
      {starting ? (
        <>
          <Matrix /> {t('Starting…')}
        </>
      ) : (
        details && <span className="truncate">{details}</span>
      )}
    </Frame>
  )
}

type ThreadCardProps = {
  thread: Summary
  bot?: Bot
  now: number
  unread: boolean
  total?: Total
  drag: DragProps
  actions: ThreadActions
  onOpen: () => void
}

export function ThreadCard({ thread, bot, now, unread, total, drag, actions, onOpen }: ThreadCardProps) {
  const [renaming, setRenaming] = useState(false)
  const { id, title, archived, waitingFor, preview, snoozedUntil } = thread
  const [state, status] = archived ? [''] : rowState(thread, unread)
  const stuck = !archived && isStuck(thread)
  const idle = thread.status === 'idle' && !thread.asking
  if (renaming) {
    return (
      <li className="card" data-card={thread.taskId ?? id}>
        <Rename summary={thread} onDone={() => setRenaming(false)} />
      </li>
    )
  }
  return (
    <Frame
      id={thread.taskId ?? id}
      title={title}
      label={thread.label}
      bot={bot}
      provider={thread.provider}
      className={`${stuck ? `stuck ${state}` : ''} ${unread && !archived ? 'unread' : ''} ${snoozedUntil || archived ? 'quiet' : ''}`}
      drag={idle ? drag : { ...drag, onDragStart: undefined }}
      menu={threadMenu(thread)}
      onMenu={(chosen) => void runThreadMenu(chosen, thread, actions, () => setRenaming(true))}
      onOpen={(event) => (event.metaKey || event.ctrlKey ? actions.onBeside(id) : onOpen())}
      action={
        idle &&
        (archived ? (
          <IconButton title={t('Reopen')} label={t('Reopen: {title}', { title })} onClick={() => actions.onReopen(id)}>
            <RotateCcw />
          </IconButton>
        ) : (
          <IconButton title={t('Finish')} label={t('Finish: {title}', { title })} onClick={() => actions.onConclude(id)}>
            <Check />
          </IconButton>
        ))
      }
    >
      {stuck ? (
        <>
          <CircleAlert />
          <span className="truncate">{waitingFor ? t('Needs you: {reason}', { reason: waitingFor }) : status}</span>
        </>
      ) : state === 'running' ? (
        <>
          <Matrix /> {t('Working')}
        </>
      ) : snoozedUntil ? (
        t('back {time}', { time: returnTime(snoozedUntil) })
      ) : (
        <>
          {!archived && preview && <span className="truncate">{preview}</span>}
          {total ? <Totals {...total} /> : <span className="card-time">{ago(thread.updatedAt, now)}</span>}
        </>
      )}
    </Frame>
  )
}
