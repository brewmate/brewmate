import { Columns2, FileText, Folder, GitBranch, PanelLeft, PanelRight, Plus, SquarePen, SquareTerminal, TableOfContents, X } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react'
import { avatarOf } from '../../shared/avatar'
import { isBotFolder } from '../../shared/bot-files'
import { documentsOf, fileDocument, planOf, planPrompt } from '../../shared/documents'
import { READ_ONLY_TOOLS } from '../../shared/edits'
import { isGateway } from '../../shared/gateways'
import { fitMode, MODES, type ConnectedGateways, type Conversation, type Mode, type Provider, type Settings, type Summary } from '../../shared/types'
import { AgentPicker } from './components/chat/AgentPicker'
import { BotAvatar } from './components/bots/BotAvatar'
import { BranchPicker } from './components/chat/BranchPicker'
import { BotDialog } from './components/bots/BotDialog'
import { BotHeader } from './components/bots/BotHeader'
import { ProjectHeader } from './components/sidebar/ProjectHeader'
import { allTargets, calledBot } from './lib/targets'
import { CodeReview, RefreshPulls } from './components/pullRequest/CodeReview'
import { groupOf, usePulls } from './lib/pulls'
import { ChangesPanel } from './components/diffs/ChangesPanel'
import { DocumentsPanel } from './components/documents/DocumentsPanel'
import { formatComments, type LineComment } from './lib/comments'
import { Composer } from './components/chat/Composer'
import { errorMessage, IS_MAC, TERMINAL_KEY, folderName } from './lib/format'
import { warn } from './lib/questions'
import { Inbox } from './components/Inbox'
import { Board } from './components/board/Board'
import { boardProjects } from './lib/board'
import { Logo } from './components/Logo'
import { ModePicker } from './components/chat/ModePicker'
import { Palette, type Command } from './components/Palette'
import { ModelPicker } from './components/chat/ModelPicker'
import { ProjectBadge } from './components/ProjectBadge'
import { Questions } from './components/chat/Questions'
import { Select } from './components/ui/Select'
import { SettingsPage } from './components/settings/SettingsPage'
import { RoutineDialog } from './components/routines/RoutineDialog'
import { Scheduled } from './components/routines/Scheduled'
import { rowState, Sidebar } from './components/sidebar/Sidebar'
import { initialState, reduce, type Action } from './state/state'
import { useChanges } from './hooks/useChanges'
import { useHandlers } from './hooks/useHandlers'
import { needsYou, newest, nextInLine } from './state/queue'
import { ThreadPane } from './components/chat/ThreadPane'
import { ThreadDrop } from './components/chat/ThreadDrop'
import { toCreate, useIsolation } from './components/chat/Worktree'
import { relativeTo, Workspace } from './state/workspace'
import { locale, setLanguage, t } from '../../shared/i18n'
import { LanguageContext } from './i18n/useLanguage'
import { Button, IconButton } from './components/ui/Button'

/** Por quanto tempo dá para desfazer uma conclusão. */
const UNDO_MS = 8000
/** A opção que abre uma pasta, entre os projetos; um projeto é sempre um caminho completo. */
const ADD_PROJECT = '+'

/** Muda quando um turno ou uma ferramenta que pode ter mudado algo termina, para reler o Git. */
function changeSignal({ summary, open }: { summary?: Summary; open: Conversation | null }): string {
  const finished = open?.items.filter(
    (item) =>
      item.kind === 'worked' ||
      (item.kind === 'tool' && item.status !== 'running' && !READ_ONLY_TOOLS.includes(item.name))
  ).length
  return `${finished} ${summary?.status}`
}

export function App() {
  const [state, apply] = useReducer(reduce, initialState)
  const [ready, setReady] = useState(false)
  const [sidebar, setSidebar] = useState(true)
  const [draftProject, setDraftProject] = useState<string | null>(null)
  /** O painel à direita: um de cada vez. */
  const [panel, setPanel] = useState<'changes' | 'documents'>()
  /** Sem escolha nesta thread, aparece o documento mais novo. `asked` changes each time, to go back to the same line. */
  const [chosenDocument, setChosenDocument] = useState<{ thread: string; id: string; file?: boolean; line?: number; asked: number }>()
  /** The last file opened in each thread, which a plan that arrives may have covered. */
  const [lastFile, setLastFile] = useState<Record<string, string>>({})
  /** `auto`: aparece quando há espaço. */
  const [details, setDetails] = useState<'auto' | 'open' | 'closed'>('auto')
  const detailsArea = useRef<HTMLDivElement>(null)
  const [draftModel, setDraftModel] = useState<string>()
  const [draftProvider, setDraftProvider] = useState<Provider>('claude')
  const [draftMode, setDraftMode] = useState<Mode>('ask')
  const [palette, setPalette] = useState(false)
  /** Escolhendo a thread que vai abrir ao lado. */
  const [choosingSide, setChoosingSide] = useState(false)
  /** As configurações cobrem a tela atual, que continua montada por baixo. */
  const [configuring, setConfiguring] = useState(false)
  const dispatch = useCallback((action: Action) => {
    // Ir para outra tela fecha as configurações.
    if (action.type === 'draft' || action.type === 'inbox' || action.type === 'pulls' || action.type === 'boards' || action.type === 'scheduled' || action.type === 'open' || action.type === 'split') setConfiguring(false)
    apply(action)
  }, [])
  /** Threads com o terminal à mostra. */
  const [terminalOpen, setTerminalOpen] = useState<ReadonlySet<string>>(new Set())
  const [terminalHeight, setTerminalHeight] = useState(260)
  /** Bot com quem a próxima thread será. */
  const [draftBot, setDraftBot] = useState<string>()
  /** A próxima thread é com o projeto: o agente recebe o que está em aberto nele. */
  const [withProject, setWithProject] = useState(false)
  /** A tela de um projeto mostra o quadro dele em vez da conversa. */
  const [projectBoard, setProjectBoard] = useState(false)
  /** O único projeto à mostra no quadro geral; vazio, todos. */
  const [boardFilter, setBoardFilter] = useState('')
  /** Thread em cuja worktree a próxima vai trabalhar. */
  const [shareId, setShareId] = useState<string>()
  /** `'new'` cria um bot; um id edita. */
  const [editing, setEditing] = useState<string>()
  /** O mesmo, com uma tarefa agendada. */
  const [editingRoutine, setEditingRoutine] = useState<string>()
  /** A última concluída, enquanto dá para desfazer. */
  const [concluded, setConcluded] = useState<Summary>()
  const [comments, setComments] = useState<LineComment[]>([])
  const { projects, conversations, openId, inbox, pulls: reviewing, boards, scheduled, tasks, routines, columns, open, bots, settings, gateways, version, update } = state
  const bot = bots.find(({ id }) => id === draftBot)
  const share = conversations.find(({ id }) => id === shareId)
  const chooseProvider = (provider: Provider) => {
    // Os modelos de um agente não valem para o outro.
    setDraftModel(undefined)
    setDraftMode(fitMode(provider, draftMode))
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
  /** As threads à vista: o que as outras escrevem não muda nada na tela. */
  const shown = useRef(new Set<string | null>())
  shown.current = new Set([openId, state.sideId])
  const openConversation = useCallback(async (id: string, to: 'open' | 'split' | 'left' | 'right' = 'open') => {
    shown.current.add(id)
    dispatch(to === 'left' || to === 'right' ? { type: 'place', id, side: to } : { type: to, id })
    const conversation = await window.ade.load(id)
    if (conversation) dispatch({ type: 'loaded', conversation })
  }, [])

  useEffect(() => {
    const unsubscribe = window.ade.onEvent((event) => {
      if (event.type === 'conversation' && !shown.current.has(event.id)) return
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
  const currentProject = summary?.cwd

  const beside = summary && conversations.find(({ id }) => id === state.sideId)
  // Pela posição, e não pelo foco: clicar no outro lado não pode reler o Git dos dois.
  const active = { summary, open }
  const [left, right] = !beside ? [active] : state.sideFirst ? [{ summary: beside, open: state.side }, active] : [active, { summary: beside, open: state.side }]
  const leftGit = useChanges(left!.summary?.id, changeSignal(left!))
  const rightGit = useChanges(right?.summary?.id, right ? changeSignal(right) : '')
  const git = beside && state.sideFirst ? rightGit : leftGit
  const panes = [{ ...left!, changes: leftGit.changes }, ...(right ? [{ ...right, changes: rightGit.changes }] : [])].flatMap(
    ({ summary, ...rest }) => (summary ? [{ summary, ...rest }] : [])
  )
  const togglePanel = (name: 'changes' | 'documents') => setPanel((shown) => (shown === name ? undefined : name))
  const showChanges = useCallback(() => setPanel('changes'), [])
  const showDocument = useCallback((id: string, thread = openId) => {
    if (thread) setChosenDocument({ thread, id, asked: Date.now() })
    setPanel('documents')
  }, [openId])
  const showFile = useCallback((path: string, line?: number, thread = openId) => {
    if (thread) {
      setChosenDocument({ thread, id: path, file: true, line, asked: Date.now() })
      setLastFile((files) => ({ ...files, [thread]: path }))
    }
    setPanel('documents')
  }, [openId])
  const workdir = summary?.workdir
  const documents = useMemo(
    () => (open ? documentsOf(open.items, open.prompts, (path) => relativeTo(workdir, path)) : []),
    [open, workdir]
  )
  const waitingPlan = planPrompt(open?.prompts ?? [])
  const waitingText = waitingPlan?.kind === 'approval' ? planOf(waitingPlan.toolName, waitingPlan.input) : undefined
  const waitingDocument = waitingText && documents.find((document) => document.kind === 'plan' && document.text === waitingText)
  const chosen = chosenDocument?.thread === openId ? chosenDocument : undefined
  const shownDocument =
    // O pedido e a ferramenta que propuseram o mesmo plano têm ids diferentes.
    (chosen?.id === waitingPlan?.id && waitingDocument) ||
    documents.find(({ id }) => id === chosen?.id) ||
    // Citado na conversa, mas não escrito por ela.
    (chosen?.file ? fileDocument(chosen.id) : waitingDocument || documents.findLast(({ kind }) => kind !== 'code'))
  const opened = openId && lastFile[openId]
  const listed = [...(opened && !documents.some(({ id }) => id === opened) ? [fileDocument(opened)] : []), ...documents]
  useEffect(() => {
    // Um plano à espera abre sozinho; fechado, só volta com outro.
    if (!waitingPlan?.id) return
    setChosenDocument(undefined)
    setPanel('documents')
  }, [waitingPlan?.id])
  const workspace = useMemo(
    () => ({
      cwd: summary?.workdir,
      showChanges,
      showDocument,
      showFile,
      openThread: (id: string) => void openConversation(id),
      botWaiting: summary?.asking === 'waiting',
      bots,
      gateways,
      agents: settings.agents,
      configure: showProviders
    }),
    [bots, gateways, settings.agents, showProviders, summary?.workdir, summary?.asking, showChanges, showDocument, showFile, openConversation]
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
  const openProject = (cwd: string, board = projectBoard) => {
    setProjectBoard(board)
    resetDraft(settings)
    setDraftProject(cwd)
    setWithProject(true)
    dispatch({ type: 'draft' })
  }
  const toggleTerminal = useCallback((id = openId) => {
    if (!id) return
    setTerminalOpen((shown) => {
      const next = new Set(shown)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [openId])
  const runCode = async (id: string, code: string) => {
    setTerminalOpen((shown) => new Set([...shown, id]))
    try {
      await window.ade.runInTerminal(id, code)
    } catch (error) {
      warn(t('Could not run the code'), errorMessage(error))
    }
  }
  const startDraft = useCallback(() => {
    resetDraft(settings)
    if (currentProject && !isBotFolder(currentProject)) setDraftProject(currentProject)
    dispatch({ type: 'draft' })
  }, [currentProject, resetDraft, settings])

  const next = nextInLine(conversations.filter(({ id }) => id !== beside?.id), openId)
  const goNext = () => {
    if (next) void openConversation(next.id)
    // A do lado continua à vista.
    else if (!beside) dispatch({ type: 'inbox' })
  }
  const conclude = async (id: string) => {
    await window.ade.setArchived(id, true)
    setConcluded(conversations.find((conversation) => conversation.id === id))
    if (id === openId && (next || !beside)) goNext()
    else if (beside && (id === openId || id === beside.id)) dispatch({ type: 'closePane', id })
  }
  const reopen = (id: string) => window.ade.setArchived(id, false)
  const undo = async () => {
    if (!concluded) return
    setConcluded(undefined)
    await reopen(concluded.id)
    // Concluída numa lista ou num quadro, ela volta para lá.
    if (openId || !(inbox || boards || scheduled || (withProject && projectBoard))) await openConversation(concluded.id)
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
  /** Volta a uma thread só ou pergunta qual abrir ao lado. */
  const toggleSplit = () => {
    if (beside) dispatch({ type: 'closePane', id: beside.id })
    else if (summary) setChoosingSide(true)
  }
  const latest = useRef({ toggleSplit, goNext, undo, configuring, pin, concludeOpen, refreshDraft })
  latest.current = { toggleSplit, goNext, undo, configuring, pin, concludeOpen, refreshDraft }
  const canUndo = concluded !== undefined
  const sidebarHandlers = useHandlers({
    onOpenProject: (cwd: string) => openProject(cwd),
    onInbox: () => dispatch({ type: 'inbox' }),
    onPulls: () => dispatch({ type: 'pulls' }),
    onBoards: () => dispatch({ type: 'boards' }),
    onScheduled: () => dispatch({ type: 'scheduled' }),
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
    onBeside: (id: string) => void openConversation(id, 'split'),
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
      if (event.key === 'Escape') return latest.current.configuring ? setConfiguring(false) : setPanel(undefined)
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
      else if (event.key === '\\') latest.current.toggleSplit()
      else if (event.key === 'j') latest.current.goNext()
      // Com texto escrito, ⌘Z continua sendo o da caixa.
      else if (event.key === 'z' && canUndo && !(document.activeElement as HTMLInputElement | null)?.value) {
        void latest.current.undo()
      }
      else if (event.key === ',') setConfiguring((shown) => !shown)
      else if (event.key === 'b') setSidebar((shown) => !shown)
      // No macOS, Ctrl+K apaga até o fim da linha; lá o atalho é só ⌘K.
      // No macOS, Ctrl+E vai ao fim da linha; lá o atalho é só ⌘E.
      else if (event.key === 'e' && (event.metaKey || !IS_MAC)) dispatch({ type: 'boards' })
      else if (event.key === 'k' && (event.metaKey || !IS_MAC)) setPalette((shown) => !shown)
      // No macOS, Ctrl+D apaga texto; lá o atalho é só ⌘D.
      else if (event.key === 'd' && (event.metaKey || !IS_MAC)) togglePanel('changes')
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
  const targets = useMemo(
    // Na tela de um bot, quem responde já está escolhido.
    () => allTargets(draftBot ? [] : bots.filter((bot) => !bot.cwd || bot.cwd === cwd), conversations, projects),
    [bots, conversations, projects, cwd, draftBot]
  )
  const everyProject = useMemo(() => boardProjects(projects, conversations), [projects, conversations])
  /** O projeto do filtro pode ter saído da lista. */
  const filtered = everyProject.includes(boardFilter) ? boardFilter : ''
  const shownProjects = useMemo(
    () => (!boards ? (cwd ? [cwd] : []) : filtered ? [filtered] : everyProject),
    [boards, cwd, filtered, everyProject]
  )
  const language = settings.language === 'system' ? state.systemLanguage : settings.language
  // Antes de qualquer texto desta renderização; o contexto avisa os componentes com `memo`.
  setLanguage(language)
  useEffect(() => {
    document.documentElement.lang = locale()
  }, [language])
  useLayoutEffect(() => document.documentElement.style.setProperty('--zoom', String(settings.zoom)), [settings.zoom])
  if (!ready) return null
  /** A tela de um projeto está aberta, na conversa ou no quadro. */
  const onProject = !summary && !inbox && !reviewing && !boards && !scheduled && withProject && !bot && cwd !== undefined
  const showsProjectBoard = onProject && projectBoard
  const boardProps = {
    projects,
    tasks,
    columns,
    conversations,
    bots,
    onNewBot: sidebarHandlers.onNewBot,
    unread: state.unread,
    provider: settings.provider,
    onOpen: sidebarHandlers.onOpen,
    actions: threadActions
  }
  /** A tela aberta é a do bot que está sendo editado. */
  const onBotScreen = !openId && !inbox && !reviewing && !boards && !scheduled && draftBot === editing
  /** Com a barra lateral fechada, o botão dela diz quantas threads terminaram ou esperam a pessoa. */
  const calling = conversations.filter((thread) => !thread.archived && !thread.snoozedUntil && ['waiting', 'failed', 'done'].includes(rowState(thread, state.unread.has(thread.id))[0])).length

  const mod = IS_MAC ? '⌘' : 'Ctrl+'
  const commands: Command[] = [
    ...(summary && !summary.archived ? [{ label: 'Terminal', shortcut: TERMINAL_KEY, run: () => toggleTerminal() }] : []),
    ...(summary ? [{ label: beside ? t('Close the other side') : t('Open side by side'), shortcut: `${mod}\\`, run: toggleSplit }] : []),
    { label: t('New thread'), shortcut: `${mod}N`, run: startDraft },
    { label: t('Inbox'), shortcut: `${mod}I`, run: () => dispatch({ type: 'inbox' }) },
    { label: t('Board of all projects'), shortcut: `${mod}E`, run: () => dispatch({ type: 'boards' }) },
    { label: t('Scheduled tasks'), run: () => dispatch({ type: 'scheduled' }) },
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
          { label: t('Changes in the folder'), shortcut: `${mod}D`, run: () => togglePanel('changes') },
          { label: t('Files'), run: () => togglePanel('documents') },
          { label: 'Terminal', shortcut: `${mod}J`, run: () => toggleTerminal() }
        ]
      : [])
  ]

  return (
    <LanguageContext.Provider value={language}>
    <Workspace.Provider value={workspace}>
    <div className="app">
      <Questions />
      {editingRoutine && (
        <RoutineDialog
          key={editingRoutine}
          routine={routines.find(({ id }) => id === editingRoutine)}
          projects={projects}
          settings={settings}
          onClose={() => setEditingRoutine(undefined)}
        />
      )}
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
              run: () => openProject(path, false)
            })),
            ...projects.map((path) => ({
              label: t('Board of {folder}', { folder: folderName(path) }),
              shortcut: t('Project'),
              run: () => openProject(path, true)
            }))
          ]}
          conversations={conversations}
          onOpen={(id) => void openConversation(id)}
          onClose={() => setPalette(false)}
        />
      )}
      {choosingSide && summary && (
        <Palette
          commands={[]}
          targets={[]}
          placeholder={t('Choose a thread to open beside this one')}
          conversations={conversations.filter(({ id }) => id !== openId)}
          onOpen={(id) => void openConversation(id, 'split')}
          onClose={() => setChoosingSide(false)}
        />
      )}
      <Sidebar
        {...sidebarHandlers}
        hidden={!sidebar}
        conversations={conversations}
        bots={bots}
        botId={summary || inbox || reviewing || boards || scheduled ? undefined : draftBot}
        projects={projects}
        projectOpen={summary || inbox || reviewing || boards || scheduled || !withProject ? undefined : cwd}
        inbox={inbox && !summary}
        pulls={reviewing && !summary}
        pullsWaiting={pulls.pulls?.filter((pull) => ['act', 'asked'].includes(groupOf(pull))).length ?? 0}
        boards={boards && !summary}
        scheduled={scheduled && !summary}
        settings={configuring}
        update={update}
        openId={openId}
        sideId={beside?.id}
        unread={state.unread}
        actions={threadActions}
      />
      <main className={configuring ? 'configuring' : ''}>
        {!configuring && <ThreadDrop shown={panes.map(({ summary }) => summary.id)} onDrop={(id, side) => void openConversation(id, side)} />}
        <header className={`topbar ${sidebar ? '' : 'inset'}`}>
          {!sidebar && (
            <IconButton className="show-sidebar" label={t('Show sidebar (⌘B)')} onClick={() => setSidebar(true)}>
              <PanelLeft />
              {calling > 0 && <span>{calling}</span>}
            </IconButton>
          )}
          {configuring && (
            <>
              <h1>{t('Settings')}</h1>
              <IconButton className="push" label={t('Close (Esc)')} onClick={() => setConfiguring(false)}>
                <X />
              </IconButton>
            </>
          )}
          {!configuring && inbox && !summary && (
            <>
              <h1>{t('Inbox')}</h1>
              <Button className="push" onClick={startDraft}>
                <SquarePen /> {t('New thread')}
              </Button>
            </>
          )}
          {!configuring && reviewing && !summary && (
            <>
              <h1>Code review</h1>
              <RefreshPulls data={pulls} />
            </>
          )}
          {!configuring && scheduled && !summary && (
            <>
              <h1>{t('Scheduled tasks')}</h1>
              {projects.length > 0 && (
                <Button className="push" onClick={() => setEditingRoutine('new')}>
                  <Plus /> {t('New scheduled task')}
                </Button>
              )}
            </>
          )}
          {!configuring && boards && !summary && (
            <>
              <h1>{t('Board')}</h1>
              {everyProject.length > 1 && (
                <span className="board-filter">
                  <Select
                    aria-label={t('Project')}
                    align="right"
                    value={filtered}
                    options={[
                      { value: '', label: t('All projects') },
                      ...everyProject.map((path) => ({ value: path, label: folderName(path), icon: <ProjectBadge cwd={path} /> }))
                    ]}
                    onChange={setBoardFilter}
                  />
                </span>
              )}
            </>
          )}
          {!configuring && onProject && (
            <>
              {projectBoard && (
                <h1>
                  <ProjectBadge cwd={cwd} />
                  <span className="truncate">{folderName(cwd)}</span>
                </h1>
              )}
              <span className="choice board-tabs" role="group" aria-label={t('Project view')}>
                {([[false, t('Chat')], [true, t('Board')]] as const).map(([board, label]) => (
                  <Button key={label} aria-pressed={projectBoard === board} onClick={() => setProjectBoard(board)}>
                    {label}
                  </Button>
                ))}
              </span>
            </>
          )}
          {/* Dividida, cada lado tem o próprio título. */}
          {!configuring && summary && !beside && (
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
              {!beside && (
                <IconButton
                  label={t('Details')}
                  onClick={() => setDetails(detailsArea.current?.offsetParent ? 'closed' : 'open')}
                >
                  <TableOfContents />
                </IconButton>
              )}
              <IconButton
                className="split-toggle"
                title={`${beside ? t('Close the other side') : t('Open side by side')} (${mod}\\)`}
                label={t('Side by side')}
                aria-pressed={beside !== undefined}
                onClick={toggleSplit}
              >
                <Columns2 />
              </IconButton>
              <IconButton
                className="terminal-toggle"
                title={`Terminal (${TERMINAL_KEY})`}
                label="Terminal"
                aria-pressed={terminalOpen.has(summary.id)}
                onClick={() => toggleTerminal()}
              >
                <SquareTerminal />
              </IconButton>
              <IconButton className="panel-toggle" label={t('Files')} aria-pressed={panel === 'documents'} onClick={() => togglePanel('documents')}>
                <FileText />
              </IconButton>
              <IconButton
                className="panel-toggle"
                title={t('Changes in the folder (⌘D)')}
                label={t('Changes in the folder')}
                aria-pressed={panel === 'changes'}
                onClick={() => togglePanel('changes')}
              >
                <PanelRight />
              </IconButton>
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
          <div className="panes">
            {panes.map((pane) => (
              <ThreadPane
                key={pane.summary.id}
                {...pane}
                active={pane.summary.id === summary.id}
                split={panes.length > 1}
                details={panes.length > 1 ? 'closed' : details}
                detailsArea={detailsArea}
                conversations={conversations}
                projects={projects}
                hasNext={next !== undefined}
                terminal={
                  !configuring && !pane.summary.archived && terminalOpen.has(pane.summary.id)
                    ? { height: terminalHeight, onHeight: setTerminalHeight, onClose: () => toggleTerminal(pane.summary.id) }
                    : undefined
                }
                onRun={(code) => void runCode(pane.summary.id, code)}
                onFocus={() => dispatch({ type: 'focusSide' })}
                onClose={() => dispatch({ type: 'closePane', id: pane.summary.id })}
                onOpen={(id) => void openConversation(id)}
                onConclude={() => void conclude(pane.summary.id)}
                onReopen={() => void reopen(pane.summary.id)}
                onNext={goNext}
              />
            ))}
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
        ) : scheduled ? (
          <Scheduled
            routines={routines}
            bots={bots}
            conversations={conversations}
            canCreate={projects.length > 0}
            onNew={() => setEditingRoutine('new')}
            onEdit={setEditingRoutine}
            onEditBot={setEditing}
            onOpen={(id) => void openConversation(id)}
          />
        ) : boards && everyProject.length > 0 ? (
          <Board {...boardProps} grouped shown={shownProjects} />
        ) : showsProjectBoard ? (
          <Board key={cwd} {...boardProps} grouped={false} shown={shownProjects} />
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
                      { value: ADD_PROJECT, label: t('Add project'), icon: <Plus />, group: t('Projects') },
                      ...(bot ? [] : bots).map((other) => ({
                        value: other.id,
                        label: other.name,
                        icon: <BotAvatar avatar={avatarOf(other)} />,
                        group: 'Bots'
                      }))
                    ]}
                    onChange={(value) => {
                      if (value === ADD_PROJECT) void addProject()
                      else if (value === '' || projects.includes(value)) setDraftProject(value)
                      else openBot(value)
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
                <IconButton label={t('Choose another place')} onClick={() => setShareId(undefined)}>
                  <X />
                </IconButton>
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
                  !bot.model && <Button type="button" onClick={() => setEditing(bot.id)}>{t('Choose a model')}</Button>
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
                  <Button aria-pressed={draftMode === 'plan'} onClick={togglePlan}>
                    {t('Plan first')} <kbd>⇧Tab</kbd>
                  </Button>
                )}
                {bots.slice(0, 3).map((other) => (
                  <Button key={other.id} title={t('Talk to {name}', { name: other.name })} onClick={() => openBot(other.id)}>
                    <BotAvatar avatar={avatarOf(other)} /> <span className="truncate">{other.name}</span>
                  </Button>
                ))}
                {bots.length === 0 && <Button onClick={() => setEditing('new')}>{t('Create a bot')}</Button>}
              </div>
            )}
          </div>
        ) : (
          <div className="draft">
            <Logo size={96} />
            <h2>{t('Add a project to start')}</h2>
            <Button variant="primary" onClick={() => void addProject()}>
              {t('Choose folder')}
            </Button>
          </div>
        )}
        {concluded && (
          <div className="toast" role="status">
            <span className="truncate">{t('Finished: {title}', { title: concluded.title })}</span>
            <Button onClick={() => void undo()}>
              {t('Undo')} <kbd>{mod}Z</kbd>
            </Button>
          </div>
        )}
      </main>
      {panel === 'documents' && summary && !configuring && (
        <DocumentsPanel
          id={summary.id}
          documents={listed}
          shown={shownDocument}
          line={chosen?.line}
          asked={chosen?.asked}
          version={git.version}
          onChoose={(document) => (document.kind === 'plan' ? showDocument(document.id) : showFile(document.path))}
          onAnswer={
            waitingPlan && shownDocument === waitingDocument
              ? (answer) => void window.ade.answer(summary.id, waitingPlan.id, answer)
              : undefined
          }
          onClose={() => setPanel(undefined)}
        />
      )}
      {panel === 'changes' && summary && !configuring && (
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
          onClose={() => setPanel(undefined)}
        />
      )}
    </div>
    </Workspace.Provider>
    </LanguageContext.Provider>
  )
}
