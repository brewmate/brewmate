import {
  Check,
  ChevronRight,
  CircleCheck,
  Folder,
  FolderPlus,
  GitBranch,
  GitPullRequest,
  Inbox,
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
import { memo, useEffect, useRef, useState, type ReactNode } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import { isBotFolder } from '../../../../shared/bot-files'
import type { Bot, Summary } from '../../../../shared/types'
import { AgentLogo } from '../AgentLogo'
import { AGENT } from '../../lib/agents'
import { BotAvatar } from '../bots/BotAvatar'
import './agents.css'
import { ago, errorMessage, folderName, IS_MAC } from '../../lib/format'
import { Matrix } from '../ui/Matrix'
import { Menu } from '../ui/Menu'
import { ProjectBadge } from '../ProjectBadge'
import { warn } from '../../lib/questions'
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
  /** A caixa de entrada está na tela. */
  inbox: boolean
  onInbox: () => void
  /** A tela de pull requests está aberta. */
  pulls: boolean
  pullsWaiting: number
  onPulls: () => void
  unread: ReadonlySet<string>
  onOpen: (id: string) => void
  actions: ThreadActions
  onNew: () => void
  onAddProject: () => void
  onCollapse: () => void
  /** As configurações estão abertas. */
  settings: boolean
  onSettings: () => void
  onPalette: () => void
}

/** Os projetos recolhidos, lembrados entre uma abertura e outra. */
const COLLAPSED_KEY = 'projetos-recolhidos'

function readCollapsed(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]')
    return Array.isArray(saved) ? saved : []
  } catch {
    return []
  }
}

/** Com `memo`: enquanto um agente escreve, a tela renderiza várias vezes por segundo e nada muda aqui. */
export const Sidebar = memo(function Sidebar(props: Props) {
  useLanguage()
  const [search, setSearch] = useState('')
  const [showArchived, setShowArchived] = useState(false)
  const [showSnoozed, setShowSnoozed] = useState(false)
  const [collapsed, setCollapsed] = useState(readCollapsed)
  const now = useNow()

  const term = search.trim().toLowerCase()
  const visible = newest(
    props.conversations.filter(({ title, cwd }) => `${title} ${folderName(cwd)}`.toLowerCase().includes(term))
  )
  const active = visible.filter(({ archived, snoozedUntil }) => !archived && !snoozedUntil)
  const snoozed = visible.filter(({ snoozedUntil }) => snoozedUntil)
  const archived = visible.filter((conversation) => conversation.archived)
  const pending = needsYou(props.conversations).length
  // Todo projeto aparece, mesmo sem threads; numa busca, só os que têm algo.
  const groups = [...new Set([...props.projects, ...active.map(({ cwd }) => cwd)])]
    .map((cwd) => ({ cwd, threads: pinnedFirst(active.filter((thread) => thread.cwd === cwd)) }))
    .filter(({ cwd, threads }) => threads.length > 0 || folderName(cwd).toLowerCase().includes(term))
  const projects = groups.filter(({ cwd }) => !isBotFolder(cwd))
  const chats = groups.filter(({ cwd }) => isBotFolder(cwd))
  const toggle = (cwd: string) => {
    const next = collapsed.includes(cwd) ? collapsed.filter((other) => other !== cwd) : [...collapsed, cwd]
    setCollapsed(next)
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next))
  }

  const row = (summary: Summary) => (
    <Row
      key={summary.id}
      summary={summary}
      now={now}
      selected={summary.id === props.openId}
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
        <button className="icon" title={t('New thread (⌘N)')} onClick={props.onNew}>
          <SquarePen />
        </button>
      </div>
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
      <button
        className="inbox-button"
        aria-current={props.inbox || undefined}
        title={t('Inbox ({keys})', { keys: IS_MAC ? '⌘I' : 'Ctrl+I' })}
        onClick={props.onInbox}
      >
        <Inbox />
        {t('Inbox')}
        {pending > 0 && <span>{pending}</span>}
      </button>
      <button
        className="inbox-button"
        aria-current={props.pulls || undefined}
        title={t('Your pull requests ({keys})', { keys: IS_MAC ? '⌘G' : 'Ctrl+G' })}
        onClick={props.onPulls}
      >
        <GitPullRequest />
        Code review
        {props.pullsWaiting > 0 && <span>{props.pullsWaiting}</span>}
      </button>
      <div className="bots">
        <h2 className="group">
          Bots
          <button className="icon" title={t('New bot')} onClick={props.onNewBot}>
            <Plus />
          </button>
        </h2>
        <div className="bot-tiles">
          {props.bots.map((bot) => {
            const own = props.conversations.filter(({ botId, archived }) => botId === bot.id && !archived)
            const waiting = own.some(({ status }) => status === 'waiting')
            const working = own.some(({ status }) => status === 'running')
            return (
              <button
                key={bot.id}
                className={`bot-row ${props.botId === bot.id ? 'selected' : ''}`}
                title={t('Talk to {name} ({place})', { name: bot.name, place: bot.cwd ? folderName(bot.cwd) : t('all projects') })}
                aria-current={props.botId === bot.id || undefined}
                onClick={() => props.onOpenBot(bot.id)}
              >
                <BotAvatar avatar={avatarOf(bot)} />
                <span className="truncate">{bot.name}</span>
                {waiting ? (
                  <span className="bot-state row-dot waiting">
                    <span className="visually-hidden">{t('Needs you')}</span>
                  </span>
                ) : (
                  working && (
                    <span className="bot-state">
                      <Matrix />
                      <span className="visually-hidden">{t('Working')}</span>
                    </span>
                  )
                )}
              </button>
            )
          })}
        </div>
      </div>
      <nav aria-label="Threads">
        {chats.length > 0 && <h2 className="group">{t('Bot chats')}</h2>}
        {chats.map(({ cwd, threads }) => {
          const bot = props.bots.find(({ id }) => id === threads[0]!.botId)
          return (
            <ProjectTree
              key={cwd}
              name={bot?.name ?? t('Deleted bot')}
              title={bot && t('Talk to {name}', { name: bot.name })}
              threads={threads}
              selected={false}
              open={term !== '' || !collapsed.includes(cwd)}
              onToggle={() => toggle(cwd)}
              onOpen={() => (bot ? props.onOpenBot(bot.id) : toggle(cwd))}
            >
              {threads.map(row)}
            </ProjectTree>
          )
        })}
        <h2 className="group">{t('Projects')}</h2>
        {projects.map(({ cwd, threads }) => (
          <ProjectTree
            key={cwd}
            name={folderName(cwd)}
            title={t('Talk to the project {name}', { name: folderName(cwd) })}
            threads={threads}
            selected={props.projectOpen === cwd}
            // A busca mostra o que achou mesmo num projeto recolhido.
            open={term !== '' || !collapsed.includes(cwd)}
            onToggle={() => toggle(cwd)}
            onOpen={() => props.onOpenProject(cwd)}
          >
            {threads.map(row)}
          </ProjectTree>
        ))}
        {projects.length === 0 && (
          <p className="sidebar-empty">{term ? t('Nothing found.') : t('Your projects appear here.')}</p>
        )}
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
      </nav>
      <button className="settings-button" aria-current={props.settings || undefined} title={t('Settings ({keys})', { keys: IS_MAC ? '⌘,' : 'Ctrl+,' })} onClick={props.onSettings}>
        <Settings />
        {t('Settings')}
      </button>
    </aside>
  )
})

type TreeProps = {
  name: string
  title?: string
  threads: Summary[]
  selected: boolean
  open: boolean
  onToggle: () => void
  onOpen: () => void
  children: ReactNode
}

/** Um projeto, ou um bot que trabalha sem um, e as threads abertas dele. */
function ProjectTree({ name, title, threads, selected, open, onToggle, onOpen, children }: TreeProps) {
  // Recolhido, o projeto responde pelas threads que esconde.
  const states = open ? [] : threads.map((thread) => rowState(thread, false)[0])
  const state = ['waiting', 'running'].find((state) => states.includes(state))
  return (
    <section className="project" aria-label={name}>
      <div className="project-head">
        <button
          className="icon"
          aria-expanded={open}
          aria-label={t('Threads of {name}', { name })}
          title={open ? t('Collapse') : t('Expand')}
          disabled={threads.length === 0}
          onClick={onToggle}
        >
          <ChevronRight />
        </button>
        <button
          className="project-row"
          title={title}
          aria-current={selected || undefined}
          onClick={onOpen}
        >
          <span className="truncate">{name}</span>
          {state && <span className={`row-dot ${state}`}>{state === 'running' && <Matrix />}</span>}
          {threads.length > 0 && <small>{threads.length}</small>}
        </button>
      </div>
      {open && threads.length > 0 && <div className="tree">{children}</div>}
    </section>
  )
}

type RowProps = {
  summary: Summary
  now: number
  selected: boolean
  unread: boolean
  bot?: Bot
  onOpen: () => void
  actions: ThreadActions
}

function Row({ summary, now, selected, unread, bot, onOpen, actions }: RowProps) {
  const { id, cwd, title, status, archived, waitingFor, failed, branch, snoozedUntil } = summary
  // As concluídas ficam fora da árvore: ali, o que situa é o projeto.
  const place = archived || snoozedUntil ? folderName(cwd) : (branch?.replace(/^brewmate\//, '') ?? folderName(cwd))
  const time = ago(summary.updatedAt, now)
  const [state, label] = rowState(summary, unread)
  const [renaming, setRenaming] = useState(false)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  if (renaming) return <Rename summary={summary} onDone={() => setRenaming(false)} />
  return (
    <div
      className={`row ${selected ? 'selected' : ''} ${unread ? 'unread' : ''}`}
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
        onClick={onOpen}
        onDoubleClick={() => setRenaming(true)}
        onKeyDown={(event) => event.key === 'F2' && setRenaming(true)}
      >
        <span className="row-line">
          <ProjectBadge cwd={cwd} />
          <span className="row-title truncate">{title}</span>
          {summary.pinned && <Pin className="row-pin" aria-label={t('Pinned')} />}
          <span className="row-status">
            <span className="visually-hidden">{label ?? time}</span>
            {status === 'idle' && !summary.asking && !failed ? (
              <CircleCheck className={unread ? 'fresh' : ''} />
            ) : (
              <span className={`row-dot ${state}`}>{state === 'running' && <Matrix />}</span>
            )}
          </span>
        </span>
        <span className="row-line row-detail">
          {summary.workdir !== cwd ? <GitBranch /> : <Folder />}
          <span className={`truncate ${waitingFor ? 'row-waiting' : ''}`}>{waitingFor ?? place}</span>
          <span className="row-time">{snoozedUntil ? `volta ${returnTime(snoozedUntil)}` : time}</span>
          <span className="row-agent">
            {bot ? <BotAvatar avatar={avatarOf(bot)} /> : <AgentLogo provider={summary.provider} />}
            {bot?.name ?? AGENT[summary.provider].subject}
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
function Rename({ summary, onDone }: { summary: Summary; onDone: () => void }) {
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

const returnTime = (until: number): string =>
  new Date(until).toLocaleString(locale(), { weekday: 'short', hour: '2-digit', minute: '2-digit' })

export function useNow(): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])
  return now
}
