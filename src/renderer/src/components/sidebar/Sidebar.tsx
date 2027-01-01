import {
  CalendarClock,
  Check,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  FolderPlus,
  GitBranch,
  GitPullRequest,
  Inbox,
  Kanban,
  Plus,
  PanelLeft,
  Pencil,
  Pin,
  RotateCcw,
  Search,
  Settings,
  SquarePen,
  Trash2
} from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import { isBotFolder } from '../../../../shared/bot-files'
import type { Bot, Summary, Update } from '../../../../shared/types'
import { AgentLogo } from '../AgentLogo'
import { AGENT } from '../../lib/agents'
import { BotAvatar } from '../bots/BotAvatar'
import { BotTiles } from '../bots/BotTiles'
import { ago, errorMessage, folderName, IS_MAC } from '../../lib/format'
import { Matrix } from '../ui/Matrix'
import { Menu } from '../ui/Menu'
import { ProjectBadge } from '../ProjectBadge'
import { warn } from '../../lib/questions'
import { startThreadDrag } from '../../lib/threadDrag'
import { needsYou, newest, pinnedFirst } from '../../state/queue'
import { runThreadMenu, threadMenu, type ThreadActions } from './threadMenu'
import { locale, t } from '../../../../shared/i18n'
import { useLanguage } from '../../i18n/useLanguage'

type Props = {
  /** Escondida, ela continua montada: volta com a mesma busca e rolagem, sem refazer as entradas. */
  hidden: boolean
  conversations: Summary[]
  bots: Bot[]
  /** Bot cuja tela está aberta. */
  botId?: string
  onOpenBot: (id: string) => void
  onNewBot: () => void
  onEditBot: (id: string) => void
  projects: string[]
  /** Projeto cuja tela está aberta. */
  projectOpen?: string
  onOpenProject: (cwd: string) => void
  openId: string | null
  /** A thread ao lado da ativa, com a tela dividida. */
  sideId?: string
  /** A caixa de entrada está na tela. */
  inbox: boolean
  onInbox: () => void
  /** A tela de pull requests está aberta. */
  pulls: boolean
  pullsWaiting: number
  onPulls: () => void
  /** O quadro de todos os projetos está aberto. */
  boards: boolean
  onBoards: () => void
  /** A tela das tarefas agendadas está aberta. */
  scheduled: boolean
  onScheduled: () => void
  unread: ReadonlySet<string>
  onOpen: (id: string) => void
  actions: ThreadActions
  onNew: () => void
  onAddProject: () => void
  onCollapse: () => void
  /** As configurações estão abertas. */
  settings: boolean
  update?: Update
  onSettings: () => void
  onPalette: () => void
}

/** Com `memo`: enquanto um agente escreve, a tela renderiza várias vezes por segundo e nada muda aqui. */
export const Sidebar = memo(function Sidebar(props: Props) {
  useLanguage()
  const [search, setSearch] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [showSnoozed, setShowSnoozed] = useState(false)
  const now = useNow()

  const term = search.trim().toLowerCase()
  const visible = newest(
    props.conversations.filter(({ title, cwd }) => `${title} ${folderName(cwd)}`.toLowerCase().includes(term))
  )
  const active = visible.filter(({ archived, snoozedUntil }) => !archived && !snoozedUntil)
  const snoozed = visible.filter(({ snoozedUntil }) => snoozedUntil)
  const archived = visible.filter((conversation) => conversation.archived)
  const pending = needsYou(props.conversations).length
  const threads = pinnedFirst(active)
  const inState = (...states: string[]) => threads.filter((thread) => states.includes(rowState(thread, false)[0]))
  // What waits for the person comes first; what an agent is still working on needs nobody, so it goes last.
  const groups = [
    { name: t('Needs you'), threads: inState('waiting', 'failed') },
    { name: t('Idle'), threads: inState('') },
    { name: t('Working'), threads: inState('running') }
  ].filter(({ threads }) => threads.length > 0)
  // Todo projeto aparece, mesmo sem threads; numa busca, só os que têm o nome.
  const projects = [...new Set([...props.projects, ...props.conversations.filter(({ archived }) => !archived).map(({ cwd }) => cwd)])]
    .filter((cwd) => !isBotFolder(cwd) && folderName(cwd).toLowerCase().includes(term))

  const row = (summary: Summary) => (
    <Row
      key={summary.id}
      summary={summary}
      now={now}
      selected={summary.id === props.openId}
      beside={summary.id === props.sideId}
      unread={props.unread.has(summary.id)}
      bot={props.bots.find(({ id }) => id === summary.botId)}
      onOpen={() => props.onOpen(summary.id)}
      actions={props.actions}
    />
  )

  return (
    <aside className="sidebar" inert={props.hidden}>
      <div className="topbar sidebar-top">
        <button className="icon" title={t('Hide sidebar (⌘B)')} onClick={props.onCollapse}>
          <PanelLeft />
        </button>
        <button className="icon push" title={t('Add project')} onClick={props.onAddProject}>
          <FolderPlus />
        </button>
      </div>
      <button className="project-row sidebar-link" title={t('New thread (⌘N)')} onClick={props.onNew}>
        <SquarePen />
        <span className="truncate">{t('New thread')}</span>
      </button>
      <label className="search">
        <Search />
        <input
          value={search}
          placeholder={t('Search')}
          aria-label={t('Search threads')}
          onChange={(event) => setSearch(event.target.value)}
        />
        <button title={t('Search threads and commands')} onClick={props.onPalette}>
          {IS_MAC ? '⌘K' : 'Ctrl K'}
        </button>
      </label>
      <button className="project-row sidebar-link" aria-current={props.scheduled || undefined} onClick={props.onScheduled}>
        <CalendarClock />
        <span className="truncate">{t('Scheduled')}</span>
      </button>
      <div className="bots">
        <h2 className="group">
          Bots
          <button className="icon" title={t('New bot')} onClick={props.onNewBot}>
            <Plus />
          </button>
        </h2>
        <BotTiles bots={props.bots} conversations={props.conversations} selected={props.botId} onOpen={props.onOpenBot} onEdit={props.onEditBot} />
      </div>
      <nav aria-label="Threads">
        {groups.map(({ name, threads }) => (
          <section key={name} className="threads" aria-label={name}>
            <h2 className="group">
              {name}
              <span>{threads.length}</span>
            </h2>
            {threads.map(row)}
          </section>
        ))}
        {snoozed.length > 0 && (
          <>
            <button className="archived-toggle" aria-expanded={showSnoozed} onClick={() => setShowSnoozed(!showSnoozed)}>
              {t('Snoozed')}
              <span>{snoozed.length}</span>
              <ChevronRight />
            </button>
            {showSnoozed && snoozed.map(row)}
          </>
        )}
        {archived.length > 0 && (
          <>
            <button
              className="archived-toggle"
              aria-expanded={showArchived}
              onClick={() => setShowArchived(!showArchived)}
            >
              {t('Finished')}
              <span>{archived.length}</span>
              <ChevronRight />
            </button>
            {showArchived && archived.map(row)}
          </>
        )}
        {/* Sempre por último. Sem projetos o título fica, com o botão que adiciona o primeiro. */}
        {(projects.length > 0 || !term) && (
          <section className="projects" aria-label={t('Projects')}>
            <h2 className="group">
              {t('Projects')}
              {projects.length > 0 && <span>{projects.length}</span>}
              <button className="icon" title={t('Add project')} onClick={props.onAddProject}>
                <Plus />
              </button>
            </h2>
            {projects.map((cwd) => (
              <button
                key={cwd}
                className="project-row"
                title={t('Talk to the project {name}', { name: folderName(cwd) })}
                aria-current={props.projectOpen === cwd || undefined}
                onClick={() => props.onOpenProject(cwd)}
              >
                <ProjectBadge cwd={cwd} />
                <span className="truncate">{folderName(cwd)}</span>
              </button>
            ))}
          </section>
        )}
        {groups.length === 0 && projects.length === 0 && (
          <p className="sidebar-empty">{term ? t('Nothing found.') : t('Your projects appear here.')}</p>
        )}
      </nav>
      <footer className="sidebar-footer">
        <button className="icon" aria-current={props.settings || undefined} title={t('Settings ({keys})', { keys: IS_MAC ? '⌘,' : 'Ctrl+,' })} aria-label={t('Settings')} onClick={props.onSettings}>
          <Settings />
        </button>
        <button className="icon" aria-current={props.inbox || undefined} title={t('Inbox ({keys})', { keys: IS_MAC ? '⌘I' : 'Ctrl+I' })} aria-label={t('Inbox')} onClick={props.onInbox}>
          <Inbox />
          {pending > 0 && <span>{pending}</span>}
        </button>
        <button className="icon" aria-current={props.boards || undefined} title={t('Board of all projects ({keys})', { keys: IS_MAC ? '⌘E' : 'Ctrl+E' })} aria-label={t('Board')} onClick={props.onBoards}>
          <Kanban />
        </button>
        <button className="icon" aria-current={props.pulls || undefined} title={t('Your pull requests ({keys})', { keys: IS_MAC ? '⌘G' : 'Ctrl+G' })} aria-label="Code review" onClick={props.onPulls}>
          <GitPullRequest />
          {props.pullsWaiting > 0 && <span>{props.pullsWaiting}</span>}
        </button>
        {props.update && (
          <button className="update" title={t('Version {version} is available', { version: props.update.version })} onClick={() => void window.ade.openOnGitHub(props.update!.url)}>
            {t('Download update')}
          </button>
        )}
      </footer>
    </aside>
  )
})

type RowProps = {
  summary: Summary
  now: number
  selected: boolean
  beside: boolean
  unread: boolean
  bot?: Bot
  onOpen: () => void
  actions: ThreadActions
}

function Row({ summary, now, selected, beside, unread, bot, onOpen, actions }: RowProps) {
  const { id, cwd, title, status, archived, waitingFor, failed, branch, snoozedUntil } = summary
  const place = isBotFolder(cwd) ? (bot?.name ?? t('Deleted bot')) : folderName(cwd)
  const agent = bot?.name ?? AGENT[summary.provider].subject
  const [state, label] = rowState(summary, unread)
  const [renaming, setRenaming] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  if (renaming) return <Rename summary={summary} onDone={() => setRenaming(false)} />
  return (
    <div
      className={`row ${selected ? 'selected' : beside ? 'beside' : ''} ${unread ? 'unread' : ''} ${state === 'running' ? 'working' : ''}`}
      onContextMenu={(event) => {
        event.preventDefault()
        setMenu({ x: event.clientX, y: event.clientY })
      }}
    >
      {menu && (
        <Menu
          label={t('Options for {title}', { title })}
          at={menu}
          items={threadMenu(summary)}
          onPick={(chosen) => void runThreadMenu(chosen, summary, actions, () => setRenaming(true))}
          onClose={() => setMenu(null)}
        />
      )}
      <button
        className="row-main"
        aria-current={selected || undefined}
        draggable
        onDragStart={(event) => startThreadDrag(event, id)}
        onClick={(event) => (event.metaKey || event.ctrlKey ? actions.onBeside(id) : onOpen())}
        onDoubleClick={() => setRenaming(true)}
        onKeyDown={(event) => event.key === 'F2' && setRenaming(true)}
      >
        <span className="row-line">
          <span className="row-title truncate">{title}</span>
          {summary.pinned && <Pin className="row-pin" aria-label={t('Pinned')} />}
          <span className={`row-status ${state}`} title={label}>
            <span className="visually-hidden">{label}</span>
            {state === 'running' ? (
              <Matrix />
            ) : state === 'waiting' || state === 'failed' ? (
              <CircleAlert />
            ) : state === 'done' ? (
              <CircleCheck />
            ) : snoozedUntil ? (
              t('back {time}', { time: returnTime(snoozedUntil) })
            ) : (
              ago(summary.updatedAt, now)
            )}
          </span>
        </span>
        <span className="row-line row-detail">
          <ProjectBadge cwd={cwd} />
          <span className="row-place truncate">{place}</span>
          {waitingFor ? (
            <span className="row-waiting truncate">{waitingFor}</span>
          ) : (
            branch && (
              <>
                <GitBranch />
                <span className="truncate">{branch.replace(/^brewmate\//, '')}</span>
              </>
            )
          )}
          <span className="row-agent" title={agent}>
            <span className="visually-hidden">{agent}</span>
            {bot ? <BotAvatar avatar={avatarOf(bot)} /> : <AgentLogo provider={summary.provider} />}
          </span>
        </span>
      </button>
      <span className="row-actions">
        <button className="icon" title={t('Rename (F2)')} onClick={() => setRenaming(true)}>
          <Pencil />
        </button>
        {status === 'idle' && (
          <button
            className="icon"
            title={archived ? t('Reopen') : t('Finish')}
            onClick={() => void window.ade.setArchived(id, !archived)}
          >
            {archived ? <RotateCcw /> : <Check />}
          </button>
        )}
        {status === 'idle' && archived && (
          <button
            className="icon"
            title={t('Delete thread')}
            onClick={() => window.ade.remove(id).catch((error) => warn(t('Could not delete the thread'), errorMessage(error)))}
          >
            <Trash2 />
          </button>
        )}
      </span>
    </div>
  )
}

/** O nome vira uma caixa de texto: Enter ou clicar fora grava, Escape desiste. */
export function Rename({ summary, onDone }: { summary: Summary; onDone: () => void }) {
  const [title, setTitle] = useState(summary.title)
  const cancelled = useRef(false)
  return (
    <form
      className="row rename"
      onSubmit={(event) => {
        event.preventDefault()
        event.currentTarget.querySelector('input')!.blur()
      }}
    >
      <input
        autoFocus
        value={title}
        aria-label={t('Thread name')}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          cancelled.current = true
          onDone()
        }}
        onBlur={() => {
          const next = title.trim()
          if (!cancelled.current && next && next !== summary.title) {
            void window.ade.rename(summary.id, next)
          }
          onDone()
        }}
      />
    </form>
  )
}

/** A cor do ponto e o que ele quer dizer, para quem não vê a cor. */
export function rowState({ status, failed, asking }: Summary, unread: boolean): [string, string?] {
  if (status === 'waiting' || asking === 'waiting') return ['waiting', t('Needs you')]
  if (status === 'running' || asking) return ['running', t('Working')]
  if (failed) return ['failed', t('Failed')]
  return unread ? ['done', t('Finished|status')] : ['']
}

export const returnTime = (until: number): string =>
  new Date(until).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })

export function useNow(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
