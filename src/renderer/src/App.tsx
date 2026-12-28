import { Folder, GitBranch, MessageSquare, PanelLeft, PanelRight, SquarePen, SquareTerminal, TableOfContents, X } from 'lucide-react'
import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { avatarOf } from '../../shared/avatar'
import { isBotFolder } from '../../shared/bot-files'
import { editedFiles, READ_ONLY_TOOLS } from '../../shared/edits'
import { isGateway } from '../../shared/gateways'
import { MODES, type ConnectedGateways, type Mode, type Provider, type Settings, type Summary } from '../../shared/types'
import { AgentPicker } from './components/chat/AgentPicker'
import { BotAvatar } from './components/bots/BotAvatar'
import { BranchPicker } from './components/chat/BranchPicker'
import { BotDialog } from './components/bots/BotDialog'
import { BotHeader } from './components/bots/BotHeader'
import { ProjectHeader } from './components/sidebar/ProjectHeader'
import { allTargets, calledBot } from './lib/targets'
import { CodeReview, RefreshPulls } from './components/pullRequest/CodeReview'
import { groupOf, usePulls } from './lib/pulls'
import { ProviderContext } from './lib/agents'
import { ChangesPanel } from './components/diffs/ChangesPanel'
import { formatComments, type LineComment } from './lib/comments'
import { Composer } from './components/chat/Composer'
import { Details } from './components/chat/Details'
import { errorMessage, IS_MAC, TERMINAL_KEY, folderName } from './lib/format'
import { warn } from './lib/questions'
import { Inbox } from './components/Inbox'
import { Logo } from './components/Logo'
import { ModePicker } from './components/chat/ModePicker'
import { Palette, type Command } from './components/Palette'
import { ModelPicker } from './components/chat/ModelPicker'
import { Landscape } from './components/Landscape'
import { ProjectBadge } from './components/ProjectBadge'
import { PromptCard } from './components/chat/PromptCard'
import { Questions } from './components/chat/Questions'
import { Select } from './components/ui/Select'
import { SettingsPage } from './components/settings/SettingsPage'
import { rowState, Sidebar } from './components/sidebar/Sidebar'
import { initialState, reduce, type Action } from './state/state'
import { Timeline } from './components/chat/Timeline'
import { useChanges } from './hooks/useChanges'
import { useHandlers } from './hooks/useHandlers'
import { needsYou, newest, nextInLine } from './state/queue'
import { ThreadBar } from './components/chat/ThreadBar'
import { toCreate, useIsolation, WorktreeBar } from './components/chat/Worktree'
import { Workspace } from './state/workspace'
import { locale, setLanguage, t } from '../../shared/i18n'
import { LanguageContext } from './i18n/useLanguage'

// O xterm é um quarto do código da tela; só é lido quando alguém abre o terminal.
const TerminalPanel = lazy(() => import('./components/terminal/TerminalPanel').then((module) => ({ default: module.TerminalPanel })))

/** Por quanto tempo dá para desfazer uma conclusão. */
const UNDO_MS = 8000

export function App() {
  const [state, apply] = useReducer(reduce, initialState)
  const [ready, setReady] = useState(false)
  const [sidebar, setSidebar] = useState(true)
  const [draftProject, setDraftProject] = useState<string | null>(null)
  const [panel, setPanel] = useState(false)
  /** `auto`: aparece quando há espaço. */
  const [details, setDetails] = useState<'auto' | 'open' | 'closed'>('auto')
  const detailsArea = useRef<HTMLDivElement>(null)
  const [draftModel, setDraftModel] = useState<string>()
  const [draftProvider, setDraftProvider] = useState<Provider>('claude')
  const [draftMode, setDraftMode] = useState<Mode>('ask')
  const [palette, setPalette] = useState(false)
  /** As configurações cobrem a tela atual, que continua montada por baixo. */
  const [configuring, setConfiguring] = useState(false)
  const dispatch = useCallback((action: Action) => {
    // Ir para outra tela fecha as configurações.
    if (action.type === 'draft' || action.type === 'inbox' || action.type === 'pulls' || action.type === 'open') setConfiguring(false)
    apply(action)
  }, [])
  /** Threads com o terminal à mostra. */
  const [terminalOpen, setTerminalOpen] = useState<ReadonlySet<string>>(new Set())
  const [terminalHeight, setTerminalHeight] = useState(260)
  /** Bot com quem a próxima thread será. */
  const [draftBot, setDraftBot] = useState<string>()
  /** A próxima thread é com o projeto: o agente recebe o que está em aberto nele. */
  const [withProject, setWithProject] = useState(false)
  /** Thread em cuja worktree a próxima vai trabalhar. */
  const [shareId, setShareId] = useState<string>()
  /** `'new'` cria um bot; um id edita. */
  const [editing, setEditing] = useState<string>()
  /** A última concluída, enquanto dá para desfazer. */
  const [concluded, setConcluded] = useState<Summary>()
  const [comments, setComments] = useState<LineComment[]>([])
  const { projects, conversations, openId, inbox, pulls: reviewing, open, bots, settings, gateways, version, update } = state
  const bot = bots.find(({ id }) => id === draftBot)
  const share = conversations.find(({ id }) => id === shareId)
  const chooseProvider = (provider: Provider) => {
    // Os modelos de um agente não valem para o outro.
    setDraftModel(undefined)
    if (!MODES[provider].includes(draftMode)) setDraftMode('ask')
    setDraftProvider(provider)
  }

  /** O provedor da próxima thread foi desconectado ou mudou de plano, que tem outros modelos. */
  const refreshDraft = (next: ConnectedGateways) => {
    if (bot || !isGateway(draftProvider)) return
    const info = next[draftProvider]
    if (!info) chooseProvider('claude')
    else if (info.plan !== gateways[draftProvider]?.plan) setDraftModel(undefined)
  }
  const showProviders = useCallback(() => {
    setConfiguring(true)
    requestAnimationFrame(() => document.getElementById('provedores')?.scrollIntoView({ block: 'start' }))
  }, [])

  const pulls = usePulls(reviewing && !openId, projects)
  /** O PR escolhido, lembrado ao voltar de uma thread. */
  const [pullChosen, setPullChosen] = useState<string>()

  const togglePlan = () => setDraftMode(draftMode === 'plan' ? (settings.mode === 'plan' ? 'ask' : settings.mode) : 'plan')

  /** Volta a tela de nova thread aos padrões das Configurações. */
  const resetDraft = useCallback((defaults: Settings) => {
    setDraftBot(undefined)
    setWithProject(false)
    setShareId(undefined)
    setDraftModel(defaults.model)
    setDraftMode(defaults.mode)
    setDraftProvider(defaults.provider)
  }, [])
  /** A última thread pedida: o que as outras escrevem não muda nada na tela. */
  const wanted = useRef<string>(undefined)
  const openConversation = useCallback(async (id: string) => {
    wanted.current = id
    dispatch({ type: 'open', id })
    const conversation = await window.ade.load(id)
    if (conversation) dispatch({ type: 'loaded', conversation })
  }, [])

  useEffect(() => {
    const unsubscribe = window.ade.onEvent((event) => {
      if (event.type === 'conversation' && event.id !== wanted.current) return
      if (event.type === 'focus') void openConversation(event.id)
      else {
        if (event.type === 'gateways') latest.current.refreshDraft(event.gateways)
        dispatch({ type: 'event', event })
      }
    })
    void window.ade.getState().then((loaded) => {
      dispatch({ type: 'init', state: loaded })
      resetDraft(loaded.settings)
      setReady(true)
    })
    return unsubscribe
  }, [openConversation, resetDraft])

  /** `start` leva à tela de nova thread do projeto. */
  const addProject = async (start = true) => {
    let cwd: string | null
    try {
      cwd = await window.ade.addProject()
    } catch (error) {
      return warn(t('Could not add the project'), errorMessage(error))
    }
    if (!cwd) return
    dispatch({ type: 'project', cwd })
    if (!start) return
    setDraftProject(cwd)
    dispatch({ type: 'draft' })
  }

  const summary = conversations.find(({ id }) => id === openId)
  // Uma revisão e a thread de um bot chamado dependem do agente com que começaram.
  const canSwitch = summary !== undefined && !summary.reviewOf && !summary.askedBy && !summary.worktree?.removed
  const currentProject = summary?.cwd

  // Muda quando um turno ou uma ferramenta que pode ter mudado algo termina, para reler o Git.
  const finished = open?.items.filter(
    (item) =>
      item.kind === 'worked' ||
      (item.kind === 'tool' && item.status !== 'running' && !READ_ONLY_TOOLS.includes(item.name))
  ).length
  const git = useChanges(summary?.id, `${finished} ${summary?.status}`)
  const showChanges = useCallback(() => setPanel(true), [])
  const workspace = useMemo(
    () => ({
      cwd: summary?.workdir,
      showChanges,
      openThread: (id: string) => void openConversation(id),
      botWaiting: summary?.asking === 'waiting',
      bots,
      gateways,
      configure: showProviders
    }),
    [bots, gateways, showProviders, summary?.workdir, summary?.asking, showChanges, openConversation]
  )
  const { refresh } = git
  useEffect(() => {
    if (panel) refresh()
  }, [panel, refresh])
  /** Abre a tela do bot já com as escolhas dele. */
  const openBot = (id: string, chosen = state.bots.find((other) => other.id === id)) => {
    setDraftBot(id)
    setWithProject(false)
    setShareId(undefined)
    if (chosen) {
      setDraftProvider(chosen.provider)
      setDraftModel(chosen.model)
      setDraftMode(chosen.mode)
    }
    dispatch({ type: 'draft' })
  }
  /** Nova thread onde outra trabalha: na worktree dela ou na pasta do projeto. */
  const newHere = ({ id, cwd, botId }: Summary) => {
    if (isBotFolder(cwd)) {
      if (bots.some((other) => other.id === botId)) {
        openBot(botId!)
        setDraftProject('')
      } else startDraft()
      return
    }
    resetDraft(settings)
    setDraftProject(cwd)
    setShareId(id)
    dispatch({ type: 'draft' })
  }
  /** Abre a tela do projeto, para falar com ele. */
  const openProject = (cwd: string) => {
    resetDraft(settings)
    setDraftProject(cwd)
    setWithProject(true)
    dispatch({ type: 'draft' })
  }
  const toggleTerminal = useCallback(() => {
    if (!openId) return
    setTerminalOpen((shown) => {
      const next = new Set(shown)
      if (!next.delete(openId)) next.add(openId)
      return next
    })
  }, [openId])
  const startDraft = useCallback(() => {
    resetDraft(settings)
    if (currentProject && !isBotFolder(currentProject)) setDraftProject(currentProject)
    dispatch({ type: 'draft' })
  }, [currentProject, resetDraft, settings])

  const next = nextInLine(conversations, openId)
  const goNext = () => (next ? void openConversation(next.id) : dispatch({ type: 'inbox' }))
  const conclude = async (id: string) => {
    await window.ade.setArchived(id, true)
    setConcluded(conversations.find((conversation) => conversation.id === id))
    if (id === openId) goNext()
  }
  const reopen = (id: string) => window.ade.setArchived(id, false)
  const undo = async () => {
    if (!concluded) return
    setConcluded(undefined)
    await reopen(concluded.id)
    if (!inbox || openId) await openConversation(concluded.id)
  }
  useEffect(() => {
    if (!concluded) return
    const timer = setTimeout(() => setConcluded(undefined), UNDO_MS)
    return () => clearTimeout(timer)
  }, [concluded])
  /** O que os atalhos chamam, sempre com o estado da última renderização. */
  const pin = () => summary && !summary.archived && void window.ade.setPinned(summary.id, !summary.pinned)
  const concludeOpen = () => {
    if (summary && !summary.archived && summary.status === 'idle' && !summary.asking) void conclude(summary.id)
  }
  const latest = useRef({ goNext, undo, configuring, pin, concludeOpen, refreshDraft })
  latest.current = { goNext, undo, configuring, pin, concludeOpen, refreshDraft }
  const canUndo = concluded !== undefined
  const sidebarHandlers = useHandlers({
    onOpenProject: openProject,
    onInbox: () => dispatch({ type: 'inbox' }),
    onPulls: () => dispatch({ type: 'pulls' }),
    onOpenBot: (id: string) => openBot(id),
    onNewBot: () => setEditing('new'),
    onEditBot: (id: string) => setEditing(id),
    onSettings: () => setConfiguring(!configuring),
    onPalette: () => setPalette(true),
    onOpen: (id: string) => void openConversation(id),
    onNew: () => startDraft(),
    onAddProject: () => void addProject(),
    onCollapse: () => setSidebar(false)
  })
  const threadActions = useHandlers({
    onNewHere: newHere,
    onConclude: (id: string) => void conclude(id),
    onReopen: (id: string) => void reopen(id),
    onUnread: (id: string) => dispatch({ type: 'unread', id })
  })

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Pela posição da tecla: em teclados com acento, a crase não chega como caractere.
      if (event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey && (event.code === 'Backquote' || event.key === '`')) {
        event.preventDefault()
        return toggleTerminal()
      }
      // No terminal, Escape e Ctrl são do shell.
      if (!event.metaKey && event.target instanceof Element && event.target.closest('.terminal-host')) return
      // O menu de modelos consome o próprio Escape antes de chegar aqui.
      if (event.key === 'Escape') return latest.current.configuring ? setConfiguring(false) : setPanel(false)
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return
      if (event.shiftKey) {
        const key = event.key.toLowerCase()
        if (key === 'p') latest.current.pin()
        else if (key === 's' && !event.repeat) latest.current.concludeOpen()
        else return
        return event.preventDefault()
      }
      if (event.key === 'n') startDraft()
      else if (event.key === 'i') dispatch({ type: 'inbox' })
      else if (event.key === 'g') dispatch({ type: 'pulls' })
      else if (event.key === 'j') latest.current.goNext()
      // Com texto escrito, ⌘Z continua sendo o da caixa.
      else if (event.key === 'z' && canUndo && !(document.activeElement as HTMLInputElement | null)?.value) {
        void latest.current.undo()
      }
      else if (event.key === ',') setConfiguring((shown) => !shown)
      else if (event.key === 'b') setSidebar((shown) => !shown)
      // No macOS, Ctrl+K apaga até o fim da linha; lá o atalho é só ⌘K.
      else if (event.key === 'k' && (event.metaKey || !IS_MAC)) setPalette((shown) => !shown)
      // No macOS, Ctrl+D apaga texto; lá o atalho é só ⌘D.
      else if (event.key === 'd' && (event.metaKey || !IS_MAC)) setPanel((shown) => !shown)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [startDraft, toggleTerminal, canUndo])

  // Vazio, o bot trabalha na pasta dele; sem bot, uma thread precisa de um projeto.
  const cwd = summary?.cwd ?? share?.cwd ?? bot?.cwd ?? (bot ? (draftProject ?? projects[0] ?? '') : draftProject || projects[0])
  const alone = cwd === ''
  const isolation = useIsolation(ready && !summary && !alone ? cwd : undefined)
  const guest = summary?.askedBy !== undefined || summary?.reviewOf !== undefined
  const targets = useMemo(
    () =>
      allTargets(
        // Na tela de um bot e nas threads auxiliares, quem responde já está escolhido.
        guest || (!openId && draftBot) ? [] : bots.filter((bot) => !bot.cwd || bot.cwd === cwd),
        conversations.filter(({ id }) => id !== openId),
        projects
      ),
    [bots, conversations, projects, cwd, guest, openId, draftBot]
  )
  const language = settings.language === 'system' ? state.systemLanguage : settings.language
  // Antes de qualquer texto desta renderização; o contexto avisa os componentes com `memo`.
  setLanguage(language)
  useEffect(() => {
    document.documentElement.lang = locale()
  }, [language])
  useLayoutEffect(() => document.documentElement.style.setProperty('--zoom', String(settings.zoom)), [settings.zoom])
  if (!ready) return null
  /** A tela aberta é a do bot que está sendo editado. */
  const onBotScreen = !openId && !inbox && !reviewing && draftBot === editing
  /** Com a barra lateral fechada, o botão dela diz quantas threads terminaram ou esperam a pessoa. */
  const calling = conversations.filter((thread) => !thread.archived && !thread.snoozedUntil && ['waiting', 'failed', 'done'].includes(rowState(thread, state.unread.has(thread.id))[0])).length
  const recent = newest(conversations.filter(({ archived }) => !archived)).slice(0, 8)

  const mod = IS_MAC ? '⌘' : 'Ctrl+'
  const commands: Command[] = [
    ...(summary && !summary.archived ? [{ label: 'Terminal', shortcut: TERMINAL_KEY, run: toggleTerminal }] : []),
    { label: t('New thread'), shortcut: `${mod}N`, run: startDraft },
    { label: t('Inbox'), shortcut: `${mod}I`, run: () => dispatch({ type: 'inbox' }) },
    { label: 'Code review', shortcut: `${mod}G`, run: () => dispatch({ type: 'pulls' }) },
    ...(next ? [{ label: t('Next thread'), shortcut: `${mod}J`, run: goNext }] : []),
    { label: t('Add project'), run: () => void addProject() },
    { label: t('Settings'), shortcut: `${mod},`, run: () => setConfiguring(true) },
    {
      label: sidebar ? t('Hide sidebar') : t('Show sidebar'),
      shortcut: `${mod}B`,
      run: () => setSidebar(!sidebar)
    },
    ...(summary
      ? [
          { label: t('Changes in the folder'), shortcut: `${mod}D`, run: () => setPanel(!panel) },
          { label: 'Terminal', shortcut: `${mod}J`, run: toggleTerminal }
        ]
      : [])
  ]

  return (
    <LanguageContext.Provider value={language}>
    <Workspace.Provider value={workspace}>
    <div className="app">
      <Questions />
      {editing && (
        <BotDialog
          key={editing}
          bot={bots.find(({ id }) => id === editing)}
          projects={projects}
          onClose={() => setEditing(undefined)}
          onRemoved={() => {
            setEditing(undefined)
            if (onBotScreen) startDraft()
          }}
          onSaved={(id) => {
            setEditing(undefined)
            // Editado pela barra lateral, o que está aberto continua aberto.
            if (editing !== 'new' && !onBotScreen) return
            // A lista nova chega por evento; as escolhas valem a partir do que foi salvo.
            void window.ade.getState().then((loaded) =>
              openBot(id, loaded.bots.find((other) => other.id === id))
            )
          }}
        />
      )}
      {palette && (
        <Palette
          commands={commands}
          targets={[
            ...bots.map(({ id, name }) => ({ label: t('Talk to {name}', { name }), shortcut: 'Bot', run: () => openBot(id) })),
            ...projects.map((path) => ({
              label: t('Talk to {folder}', { folder: folderName(path) }),
              shortcut: t('Project'),
              run: () => openProject(path)
            }))
          ]}
          conversations={conversations}
          onOpen={(id) => void openConversation(id)}
          onClose={() => setPalette(false)}
        />
      )}
      <Sidebar
        {...sidebarHandlers}
        hidden={!sidebar}
        conversations={conversations}
        bots={bots}
        botId={summary || inbox || reviewing ? undefined : draftBot}
        projects={projects}
        projectOpen={summary || inbox || reviewing || !withProject ? undefined : cwd}
        inbox={inbox && !summary}
        pulls={reviewing && !summary}
        pullsWaiting={pulls.pulls?.filter((pull) => ['act', 'asked'].includes(groupOf(pull))).length ?? 0}
        settings={configuring}
        update={update}
        openId={openId}
        unread={state.unread}
        actions={threadActions}
      />
      <main className={`${configuring ? 'configuring' : ''} ${summary && details !== 'closed' ? 'with-details' : ''}`}>
        {settings.background && (!reviewing || summary || configuring) && <Landscape place={summary || configuring ? 'quiet' : inbox && needsYou(conversations).length > 0 ? 'low' : undefined} />}
        <header className={`topbar ${sidebar ? '' : 'inset'}`}>
          {!sidebar && (
            <button className="icon show-sidebar" title={t('Show sidebar (⌘B)')} onClick={() => setSidebar(true)}>
              <PanelLeft />
              {calling > 0 && <span>{calling}</span>}
            </button>
          )}
          {configuring && (
            <>
              <h1>{t('Settings')}</h1>
              <button className="icon push" title={t('Close (Esc)')} onClick={() => setConfiguring(false)}>
                <X />
              </button>
            </>
          )}
          {!configuring && inbox && !summary && (
            <>
              <h1>{t('Inbox')}</h1>
              <button className="push" onClick={startDraft}>
                <SquarePen /> {t('New thread')}
              </button>
            </>
          )}
          {!configuring && reviewing && !summary && (
            <>
              <h1>Code review</h1>
              <RefreshPulls data={pulls} />
            </>
          )}
          {!configuring && summary && (
            <h1>
              {!isBotFolder(summary.cwd) && (
                <>
                  <button className="crumb" title={t('Talk to the project {name}', { name: folderName(summary.cwd) })} onClick={() => openProject(summary.cwd)}>
                    <ProjectBadge cwd={summary.cwd} />
                    <span className="truncate">{folderName(summary.cwd)}</span>
                  </button>
                  <span className="crumb-slash" aria-hidden>/</span>
                </>
              )}
              <span className="truncate">{summary.title}</span>
            </h1>
          )}
          {!configuring && summary && (
            <div className="topbar-actions">
              <button
                className="icon"
                title={t('Details')}
                aria-label={t('Details')}
                onClick={() => setDetails(detailsArea.current?.offsetParent ? 'closed' : 'open')}
              >
                <TableOfContents />
              </button>
              <button
                className="icon terminal-toggle"
                title={`Terminal (${TERMINAL_KEY})`}
                aria-label="Terminal"
                aria-pressed={terminalOpen.has(summary.id)}
                onClick={toggleTerminal}
              >
                <SquareTerminal />
              </button>
              <button
                className="icon panel-toggle"
                title={t('Changes in the folder (⌘D)')}
                aria-label={t('Changes in the folder')}
                aria-pressed={panel}
                onClick={() => setPanel(!panel)}
              >
                <PanelRight />
              </button>
            </div>
          )}
        </header>
        {configuring && (
          <SettingsPage
            settings={settings}
            version={version}
            update={update}
            onChange={(next) => dispatch({ type: 'event', event: { type: 'settings', settings: next } })}
          />
        )}
        {summary ? (
          <div className={`thread details-${details}`}>
            {open ? (
                <Timeline
                  key={`timeline-${open.id}`}
                  conversation={open}
                  dock={`${summary.status} ${open.prompts[0]?.id}`}
                />
            ) : (
              <div className="timeline" />
            )}
            {details !== 'closed' && (
              <div ref={detailsArea} className="details-area">
                <Details
                  key={summary.id}
                  summary={summary}
                  changes={git.changes}
                  usage={open?.usage}
                  onShowChanges={showChanges}
                />
              </div>
            )}
            {open?.prompts[0] && (
              <ProviderContext value={summary.provider}>
                <PromptCard
                  key={open.prompts[0].id}
                  conversationId={summary.id}
                  prompt={open.prompts[0]}
                  total={open.prompts.length}
                />
              </ProviderContext>
            )}
            <ThreadBar
              key={`bar-${summary.id}`}
              summary={summary}
              reviewable={
                (git.changes?.state === 'ok' && git.changes.files.length > 0) ||
                editedFiles(open?.items ?? []).length > 0
              }
              review={conversations.find(({ reviewOf, archived }) => reviewOf === summary.id && !archived)}
              reviewed={conversations.find(({ id }) => id === summary.reviewOf)}
              onOpen={(id) => void openConversation(id)}
              hasNext={next !== undefined}
              tool={open?.items.flatMap((item) => (item.kind === 'tool' && item.status === 'running' && !item.parentId ? [item.name] : [])).at(-1)}
              onConclude={() => void conclude(summary.id)}
              onReopen={() => void reopen(summary.id)}
              onNext={goNext}
            />
            {summary.worktree && <WorktreeBar key={`worktree-${summary.id}`} summary={summary} />}
            <Composer
              key={`composer-${summary.id}`}
              draftKey={summary.id}
              disabledReason={
                summary.worktree?.removed ? t('Worktree removed: this thread is only history') : undefined
              }
              status={summary.status}
              provider={summary.provider}
              place={{ id: summary.id }}
              targets={targets}
              footer={
                <>
                  {summary.branch && (
                    <>
                      <GitBranch /> <span className="truncate">{summary.branch}</span>
                    </>
                  )}
                  {open && !summary.reviewOf && (
                    <ModePicker
                      provider={summary.provider}
                      mode={open.mode}
                      onChange={(mode) => void window.ade.setMode(summary.id, mode)}
                    />
                  )}
                </>
              }
              picker={
                // O modelo de um bot é parte de quem ele é.
                !bots.some(({ id }) => id === summary.botId) && (
                  <span className="composer-pickers">
                    {canSwitch && (
                      <AgentPicker
                        value={summary.provider}
                        locked={
                          summary.status !== 'idle' || summary.asking
                            ? t('Wait for the agent to finish before changing it.')
                            : undefined
                        }
                        onChange={(provider) => void window.ade.setProvider(summary.id, provider)}
                      />
                    )}
                    <ModelPicker
                      key={summary.provider}
                      provider={summary.provider}
                      chosen={open?.chosenModel}
                      reported={open?.model}
                      bare={canSwitch}
                      onChange={(model) => void window.ade.setModel(summary.id, model)}
                    />
                  </span>
                )
              }
              prompt={open?.prompts[0]}
              onStop={() => void window.ade.interrupt(summary.id)}
              onEmptyEnter={
                open && summary.status === 'idle' && !summary.archived && !summary.asking
                  ? () => void conclude(summary.id)
                  : undefined
              }
              onSend={(text, images, mentions) => {
                const prompt = open?.prompts[0]
                return prompt
                  ? window.ade.answer(summary.id, prompt.id, { type: 'deny', feedback: text })
                  : window.ade.send(summary.id, text, images, mentions)
              }}
            />
          </div>
        ) : inbox ? (
          <Inbox
            conversations={conversations}
            bots={bots}
            unread={state.unread}
            onOpen={(id) => void openConversation(id)}
            onConclude={(id) => void conclude(id)}
            onReopen={(id) => void reopen(id)}
            onNew={startDraft}
          />
        ) : reviewing ? (
          <CodeReview
            data={pulls}
            chosen={pullChosen}
            onChoose={setPullChosen}
            threads={conversations}
            bots={bots}
            projects={projects}
            settings={settings}
            onOpen={(id) => void openConversation(id)}
            onAddProject={() => void addProject(false)}
          />
        ) : cwd !== undefined ? (
          <div
            className="draft"
            onKeyDown={(event) => {
              // Só na caixa de mensagem; no resto da tela, ⇧Tab volta o foco como sempre.
              if (event.key !== 'Tab' || !event.shiftKey || bot || !(event.target instanceof HTMLTextAreaElement)) return
              if (event.defaultPrevented || !MODES[draftProvider].includes('plan')) return
              event.preventDefault()
              togglePlan()
            }}
          >
            {!bot && !withProject && <Logo size={72} />}
            {bot ? (
              <BotHeader bot={bot} onEdit={setEditing} />
            ) : null}
            {withProject ? (
              <>
                <ProjectHeader
                  cwd={cwd}
                  threads={conversations}
                  unread={state.unread}
                  onOpen={(id) => void openConversation(id)}
                />
                <h2 className="bot-question">{t('Ask about the threads and the code, or ask for something new')}</h2>
              </>
            ) : (
              <h2 className={bot ? 'bot-question' : ''}>
                {alone ? t('What should we do') : t('What should we do in')}
                {(!alone || projects.length > 0) && ' '}
                {(!alone || projects.length > 0) && (
                  <Select
                    aria-label={bot ? t('Project') : t('Who to talk to')}
                    value={cwd}
                    disabled={bot?.cwd !== undefined}
                    options={[
                      ...(bot && !bot.cwd ? [{ value: '', label: t('without a project') }] : []),
                      ...projects.map((path) => ({
                        value: path,
                        label: folderName(path),
                        icon: <ProjectBadge cwd={path} />,
                        group: t('Projects')
                      })),
                      ...(bot ? [] : bots).map((other) => ({
                        value: other.id,
                        label: other.name,
                        icon: <BotAvatar avatar={avatarOf(other)} />,
                        group: 'Bots'
                      })),
                      ...(bot ? [] : recent).map(({ id, title }) => ({
                        value: id,
                        label: title,
                        icon: <MessageSquare />,
                        group: 'Threads'
                      }))
                    ]}
                    onChange={(value) => {
                      if (value === '' || projects.includes(value)) setDraftProject(value)
                      else if (bots.some(({ id }) => id === value)) openBot(value)
                      else void openConversation(value)
                    }}
                  />
                )}
                ?
              </h2>
            )}
            {share ? (
              <div className="where share">
                <span className="share-branch truncate">
                  {share.workdir === share.cwd ? <Folder /> : <GitBranch />} {share.branch ?? folderName(share.cwd)}
                </span>
                <span className="truncate">
                  {share.workdir === share.cwd ? t('Directly in the project folder') : t('In the worktree of "{title}"', { title: share.title })}
                </span>
                <button className="icon" title={t('Choose another place')} onClick={() => setShareId(undefined)}>
                  <X />
                </button>
              </div>
            ) : (
              !alone && <BranchPicker {...isolation} />
            )}
            <Composer
              key={`${draftBot}-${withProject}-${shareId}-${cwd}`}
              draftKey={shareId ? `nova-${shareId}` : draftBot ? `${draftBot}-${cwd}` : withProject ? `projeto-${cwd}` : cwd}
              targets={targets}
              status="idle"
              provider={draftProvider}
              place={share ? { id: share.id } : alone ? { botId: bot!.id } : { cwd }}
              footer={<ModePicker provider={draftProvider} mode={draftMode} onChange={setDraftMode} />}
              disabledReason={
                bot && !bot.model
                  ? t('Choose the model of {name} first', { name: bot.name })
                  : isolation.info || share || alone
                    ? undefined
                    : t('Checking the project…')
              }
              sendingLabel={!share && !alone && isolation.where.kind !== 'folder' ? t('Creating the worktree…') : undefined}
              picker={
                bot ? (
                  // Só os bots de antes de o modelo ser obrigatório.
                  !bot.model && <button type="button" onClick={() => setEditing(bot.id)}>{t('Choose a model')}</button>
                ) : (
                  <span className="composer-pickers">
                    <AgentPicker value={draftProvider} onChange={chooseProvider} />
                    <ModelPicker key={draftProvider} provider={draftProvider} chosen={draftModel} bare onChange={setDraftModel} />
                  </span>
                )
              }
              onSend={async (text, images, mentions) => {
                const { bot: called, cited } = calledBot(mentions, bots)
                const id = await window.ade.create({
                  cwd,
                  provider: called?.provider ?? draftProvider,
                  text,
                  ...(share ? { isolate: false, worktreeOf: share.id } : alone ? { isolate: false } : toCreate(isolation.where)),
                  mode: called?.mode ?? draftMode,
                  model: called ? called.model : draftModel,
                  images,
                  botId: bot?.id ?? called?.id,
                  mentions: withProject ? [{ kind: 'project', cwd }, ...cited] : cited
                })
                resetDraft(settings)
                isolation.reset()
                await openConversation(id)
              }}
            />
            {!bot && !withProject && (
              <div className="starters">
                {MODES[draftProvider].includes('plan') && (
                  <button aria-pressed={draftMode === 'plan'} onClick={togglePlan}>
                    {t('Plan first')} <kbd>⇧Tab</kbd>
                  </button>
                )}
                {bots.slice(0, 3).map((other) => (
                  <button key={other.id} title={t('Talk to {name}', { name: other.name })} onClick={() => openBot(other.id)}>
                    <BotAvatar avatar={avatarOf(other)} /> <span className="truncate">{other.name}</span>
                  </button>
                ))}
                {bots.length === 0 && <button onClick={() => setEditing('new')}>{t('Create a bot')}</button>}
              </div>
            )}
          </div>
        ) : (
          <div className="draft">
            <Logo size={96} />
            <h2>{t('Add a project to start')}</h2>
            <button className="primary" onClick={() => void addProject()}>
              {t('Choose folder')}
            </button>
          </div>
        )}
        {!configuring && summary && !summary.archived && terminalOpen.has(summary.id) && (
          <Suspense>
            <TerminalPanel
              key={summary.id}
              id={summary.id}
              cwd={summary.workdir}
              branch={summary.branch}
              height={terminalHeight}
              onHeight={setTerminalHeight}
              onClose={toggleTerminal}
            />
          </Suspense>
        )}
        {concluded && (
          <div className="toast" role="status">
            <span className="truncate">{t('Finished: {title}', { title: concluded.title })}</span>
            <button onClick={() => void undo()}>
              {t('Undo')} <kbd>{mod}Z</kbd>
            </button>
          </div>
        )}
      </main>
      {panel && summary && !configuring && (
        <ChangesPanel
          id={summary.id}
          changes={git.changes}
          version={git.version}
          status={summary.status}
          title={summary.title}
          onRefresh={git.refresh}
          comments={comments.filter(({ conversation }) => conversation === summary.id)}
          onComments={(own) =>
            setComments([...comments.filter(({ conversation }) => conversation !== summary.id), ...own])
          }
          onSendComments={async (own) => {
            await window.ade.send(summary.id, formatComments(own))
            setComments((all) => all.filter((comment) => !own.includes(comment)))
          }}
          onClose={() => setPanel(false)}
        />
      )}
    </div>
    </Workspace.Provider>
    </LanguageContext.Provider>
  )
}
