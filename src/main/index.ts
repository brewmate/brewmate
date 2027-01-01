import { existsSync, realpathSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  Menu,
  nativeTheme,
  safeStorage,
  shell,
  systemPreferences
} from 'electron'
import logo from '../../resources/logo.png?asset'
import {
  fitMode,
  isProvider,
  MODES,
  type AppEvent,
  type Bot,
  type BotInput,
  type CreateOptions,
  type ImageAttachment,
  type Language,
  type Mention,
  type Mode,
  type Place,
  type PromptAnswer,
  type Provider,
  type Routine,
  type RoutineInput,
  type Schedule,
  type Settings,
  type Update
} from '../shared/types'
import { ask, dropQuestions, settle } from './ask'
import { unpacked } from './process/env'
import { BOT_FILES } from '../shared/bot-files'
import { Conversations } from './orchestration/conversations'
import { forgetModels, listCommands, listGatewayModels, listModels } from './provider/models'
import { configureAgents, detectAgents } from './provider/find-cli'
import { currentBranch, isolation } from './git/worktrees'
import type { PullPrompt, PullRef } from '../shared/pulls'
import { isGateway } from '../shared/gateways'
import { taskTitle, type Task, type TaskInput } from '../shared/tasks'
import { Bots } from './bots/bots'
import { Gateways } from './provider/gateways'
import { fetchPullBranch, listPulls, projectOf, pullContext, readPull } from './pullRequest/pulls'
import { Routines } from './scheduledTasks/routines'
import { runScheduled, startScheduler, type Scheduled } from './scheduledTasks/scheduler'
import { SettingsStore } from './settings'
import { watchUpdates } from './updates'
import { Terminals } from './terminal/terminals'
import { Voice } from './voice/voice'
import { getChanges, getFileDiff } from './git/changes'
import { readDocument } from './workspace/documents'
import { listFiles } from './workspace/files'
import { forget, notify, setNotifyPreferences } from './notify'
import { Columns } from './workspace/columns'
import type { ColumnInput } from '../shared/columns'
import { Projects } from './workspace/projects'
import { Tasks } from './workspace/tasks'
import { commit, gitState, pullRequestUrl, push } from './git/publish'
import { getLanguage, languageOf, setLanguage, t } from '../shared/i18n'

// O nome decide a pasta dos dados: rodando do código, as threads e chaves do app instalado ficam de fora.
app.setName(app.isPackaged ? 'Brewmate' : 'Brewmate Dev')

let window: BrowserWindow | null = null
let projects: Projects
let conversations: Conversations
let bots: Bots
let tasks: Tasks
let columns: Columns
let routines: Routines
let settings: SettingsStore
let gateways: Gateways
let terminals: Terminals
let voice: Voice
let update: Update | undefined

async function addProject(): Promise<string | null> {
  if (!window) return null
  const picked = await dialog.showOpenDialog(window, {
    properties: ['openDirectory', 'createDirectory']
  })
  if (!picked.filePaths[0]) return null
  const folder = realpathSync(picked.filePaths[0])
  if (projects.has(folder)) return folder
  const trusted = await ask(window, {
    message: t('Do you trust "{folder}"?', { folder: basename(folder) }),
    detail:
      t('Claude Code, Codex, Grok and Devin load settings from this folder, which can run commands (hooks) without asking for approval.'),
    confirm: t('Trust and add')
  })
  if (!trusted) return null
  projects.add(folder)
  return folder
}

const confirmRemoval = (detail: string): Promise<boolean> =>
  ask(window, {
    message: t('Remove the worktree of this thread?'),
    detail,
    confirm: t('Remove worktree'),
    danger: true
  })

const confirmDelete = (title: string, hasWorktree: boolean): Promise<boolean> =>
  ask(window, {
    message: t('Delete the thread "{title}"?', { title }),
    detail: [
      t('The history kept in Brewmate is deleted and cannot be recovered.'),
      hasWorktree ? t('The worktree of this thread is also removed.') : '',
      t('The records the agent keeps on its own are not deleted.')
    ]
      .filter(Boolean)
      .join('\n'),
    confirm: t('Delete'),
    danger: true
  })

async function removeBot(id: string): Promise<boolean> {
  const bot = bots.get(id)
  if (!bot) return false
  const confirmed = await ask(window, {
    message: t('Delete the bot "{name}"?', { name: bot.name }),
    detail:
      t('Its role, memory and scheduled tasks are deleted. The threads stay, without the role or the memory.'),
    confirm: t('Delete'),
    danger: true
  })
  if (!confirmed) return false
  bots.remove(id)
  return true
}

/** A execução agendada de uma tarefa, com as mesmas escolhas do bot. */
async function runSchedule(bot: Bot, { cwd, prompt }: Bot['schedules'][number]): Promise<string> {
  const { provider, model, mode } = bot
  if (cwd === '') {
    return conversations.create({ cwd: bots.home(bot.id), provider, model, mode, isolate: false, text: prompt, botId: bot.id })
  }
  if (!projects.has(cwd)) throw new Error(t('The project of this task is no longer in the app.'))
  const isolate = (await isolation(cwd)).available
  return conversations.create({ cwd, provider, model, mode, isolate, text: prompt, botId: bot.id })
}

async function removeColumn(id: string): Promise<boolean> {
  const confirmed = await ask(window, {
    message: t('Delete the column "{name}"?', { name: columns.get(id).name }),
    detail: t('The threads in it stay, in the column of what they are doing.'),
    confirm: t('Delete'),
    danger: true
  })
  if (confirmed) columns.remove(id)
  return confirmed
}

async function runRoutine({ cwd, prompt, provider, model, mode }: Routine): Promise<string> {
  // Sem a pasta, a thread nasceria com erro e a tarefa pareceria ter rodado.
  if (!projects.has(cwd) || !existsSync(cwd)) throw new Error(t('The project of this task is no longer in the app.'))
  const isolate = (await isolation(cwd)).available
  return conversations.create({ cwd, provider, model, mode, isolate, text: prompt })
}

const scheduledRoutine = (routine: Routine): Scheduled => ({
  schedule: routine,
  start: () => runRoutine(routine),
  update: (change) => routines.update(routine.id, change)
})

const scheduled = (): Scheduled[] => [
  ...bots.list().flatMap((bot) =>
    bot.schedules.map((schedule) => ({
      schedule,
      start: () => runSchedule(bot, schedule),
      update: (change: Partial<Schedule>) => bots.updateSchedule(bot.id, schedule.id, change)
    }))
  ),
  ...routines.list().map(scheduledRoutine)
]

async function removeRoutine(id: string): Promise<boolean> {
  const confirmed = await ask(window, {
    message: t('Delete the task "{title}"?', { title: taskTitle({ text: routines.get(id).prompt }) }),
    detail: t('It no longer runs. The threads it opened stay.'),
    confirm: t('Delete'),
    danger: true
  })
  if (confirmed) routines.remove(id)
  return confirmed
}

async function removeTask(id: string): Promise<boolean> {
  const confirmed = await ask(window, {
    message: t('Delete the task "{title}"?', { title: taskTitle(tasks.get(id)) }),
    detail: t('What you wrote in it is deleted and cannot be recovered.'),
    confirm: t('Delete'),
    danger: true
  })
  if (confirmed) tasks.remove(id)
  return confirmed
}

/** A thread de uma tarefa, com as escolhas do bot dela ou as das Configurações. */
/** Com `columnId`, quem faz a tarefa é o bot dessa coluna, e a missão dela vai junto. */
async function createFromTask(task: Task, columnId?: string): Promise<string> {
  const column = columnId === undefined ? undefined : columns.get(columnId)
  const { cwd } = task
  if (column && column.cwd !== cwd) throw new Error(t('This column belongs to another project.'))
  const botId = column?.botId ?? task.botId
  const text = column ? `${task.text}\n\n${column.mission}` : task.text
  const bot = botId ? bots.get(botId) : undefined
  if (botId && !bot) throw new Error(t('This bot no longer exists.'))
  const defaults = settings.get()
  const provider = bot?.provider ?? task.provider ?? defaults.provider
  const choices = bot ?? {
    // O modelo escolhido vale só para o agente dele.
    model: provider === defaults.provider ? defaults.model : undefined,
    mode: fitMode(provider, defaults.mode)
  }
  const options: CreateOptions = { cwd, provider, text, botId, model: choices.model, mode: choices.mode, isolate: false }
  checkCreate(options)
  // Sem a pasta, a thread já nasceria com erro e a tarefa sairia do quadro à toa.
  if (!existsSync(cwd)) throw new Error(t('The project folder was not found: {folder}', { folder: cwd }))
  const { available } = await isolation(cwd)
  return conversations.create({ ...options, isolate: available }, '', { ...task, columnId })
}

/** O que o processo principal precisa aplicar; o resto é da tela. */
const systemLanguage = (): Language => languageOf(app.getPreferredSystemLanguages()[0])

/** O meio da barra do topo, em pixels de CSS: metade da altura de `.sidebar-top`. */
const TOPBAR_MIDDLE = 27
/** Os botões de janela do macOS têm 14 px e não acompanham o zoom da tela. */
const windowButtons = (zoom: number): { x: number; y: number } => ({ x: 16, y: Math.round(TOPBAR_MIDDLE * zoom - 7) })

let appliedAgents = ''

function applySettings({ theme, language, zoom, notifications, badge, agents }: Settings): void {
  configureAgents(agents)
  // Outro programa ou outra conta pode ter outros modelos.
  if (JSON.stringify(agents) !== appliedAgents) forgetModels()
  appliedAgents = JSON.stringify(agents)
  const next = language === 'system' ? systemLanguage() : language
  // As descrições dos modelos guardadas estão no idioma anterior.
  if (next !== getLanguage()) forgetModels()
  setLanguage(next)
  nativeTheme.themeSource = theme
  window?.webContents.setZoomFactor(zoom)
  if (process.platform === 'darwin') window?.setWindowButtonPosition(windowButtons(zoom))
  setNotifyPreferences({ notifications, badge })
}

/** Threads novas não podem começar num provedor, ou num modelo dele, que deixou de valer. */
function resetDefaults(id: Provider, change: Partial<Settings>): void {
  const current = settings.get()
  if (current.provider !== id) return
  sendEvent({ type: 'settings', settings: settings.save({ ...current, model: undefined, ...change }) })
}

/** Só nomes de modelo; o valor vira argumento do CLI. */
function checkModel(model: unknown): void {
  if (model === undefined) return
  if (typeof model !== 'string' || !/^[~a-zA-Z0-9][\w.:/@[\]-]{0,199}$/.test(model)) {
    throw new Error(t('Invalid model'))
  }
}

function checkProvider(provider: unknown): asserts provider is Provider {
  if (!isProvider(provider)) throw new Error(t('Unknown agent'))
}

const MAX_IMAGES = 8
const MAX_IMAGE_CHARS = 7_000_000
const MAX_THUMB_CHARS = 200_000

function checkImages(images: unknown): asserts images is ImageAttachment[] | undefined {
  if (images === undefined) return
  const valid =
    Array.isArray(images) &&
    images.length <= MAX_IMAGES &&
    images.every(
      ({ type, data, thumb }: Partial<ImageAttachment>) =>
        (type === 'image/png' || type === 'image/jpeg') &&
        typeof data === 'string' &&
        data.length <= MAX_IMAGE_CHARS &&
        typeof thumb === 'string' &&
        thumb.startsWith('data:image/') &&
        thumb.length <= MAX_THUMB_CHARS
    )
  if (!valid) throw new Error(t('Image invalid or too large.'))
}

const MAX_MENTIONS = 10

function checkMentions(mentions: unknown): asserts mentions is Mention[] | undefined {
  if (mentions === undefined) return
  const valid =
    Array.isArray(mentions) &&
    mentions.length <= MAX_MENTIONS &&
    mentions.every((mention: Partial<{ kind: string; id: string; cwd: string }>) =>
      mention.kind === 'project'
        ? projects.has(String(mention.cwd))
        : (mention.kind === 'bot' || mention.kind === 'thread') && typeof mention.id === 'string'
    )
  if (!valid) throw new Error(t('Could not find everything mentioned with @.'))
}

/** O renderer só indica a thread, um bot ou um projeto já confiado, nunca uma pasta qualquer. */
function folderOf(place: Place): string {
  if ('id' in place) return conversations.changesSource(place.id).cwd
  if ('botId' in place) return bots.home(place.botId)
  if (!projects.has(place.cwd)) throw new Error(t('Unknown project: {cwd}', { cwd: place.cwd }))
  return place.cwd
}

function sendEvent(event: AppEvent): void {
  if (window && !window.isDestroyed()) window.webContents.send('event', event)
}

function showConversation(id: string): void {
  if (!window) return createWindow()
  if (window.isMinimized()) window.restore()
  window.show()
  window.focus()
  sendEvent({ type: 'focus', id })
}

function checkCreate(options: CreateOptions): void {
  const alone = options.cwd === '' && options.botId !== undefined
  if (!alone && !projects.has(options.cwd)) throw new Error(t('Unknown project: {cwd}', { cwd: options.cwd }))
  checkModel(options.model)
  checkProvider(options.provider)
  checkImages(options.images)
  checkMentions(options.mentions)
  if (!MODES[options.provider].includes(options.mode)) throw new Error(t('Unknown mode'))
  if (options.branch !== undefined && typeof options.branch.name !== 'string') throw new Error(t('Invalid branch'))
  if (options.botId !== undefined) {
    const bot = bots.get(options.botId)
    if (!bot || bot.provider !== options.provider || (bot.cwd && bot.cwd !== options.cwd)) {
      throw new Error(t('This bot no longer exists or belongs to another project.'))
    }
  }
}

/** Uma thread na branch do PR: na worktree que já a tem aberta, na pasta do projeto ou numa nova. */
async function promptPull({ repo, number, threads, text, ...choices }: PullPrompt): Promise<string> {
  const cwd = await projectOf(String(repo), projects.list())
  if (!cwd) throw new Error(t('Add the folder of this repository as a project to work on it.'))
  if (!Array.isArray(threads)) throw new Error(t('Invalid pull request.'))
  const options: CreateOptions = { ...choices, cwd, text: String(text), isolate: false }
  checkCreate(options)
  const source = await readPull({ repo, number })
  const branch = await fetchPullBranch(cwd, source)
  const worktreeOf = conversations.onBranch(cwd, branch)
  const here = worktreeOf !== undefined || currentBranch(cwd) === branch
  return conversations.create(
    { ...options, worktreeOf, ...(!here && { isolate: true, branch: { name: branch, create: false } }) },
    pullContext(source, threads)
  )
}

function registerIpc(): void {
  ipcMain.on('answerQuestion', (_event, id: string, yes: unknown) => settle(id, yes === true))
  ipcMain.handle('getState', () => ({
    projects: projects.list(),
    conversations: conversations.list(),
    tasks: tasks.list(),
    routines: routines.list(),
    columns: columns.list(),
    bots: bots.list(),
    settings: settings.get(),
    gateways: gateways.list(),
    systemLanguage: systemLanguage(),
    version: app.getVersion(),
    update
  }))
  // O renderer só indica a conversa; a pasta vem daqui.
  ipcMain.handle('openTerminal', (_event, id: string, cols: number, rows: number) =>
    terminals.open(id, folderOf({ id }), cols, rows)
  )
  ipcMain.on('writeTerminal', (_event, id: string, data: unknown) => terminals.write(id, String(data)))
  ipcMain.on('resizeTerminal', (_event, id: string, cols: number, rows: number) =>
    terminals.resize(id, cols, rows)
  )
  ipcMain.handle('runInTerminal', (_event, id: string, code: unknown) => terminals.run(id, folderOf({ id }), String(code)))
  ipcMain.handle('closeTerminal', (_event, id: string) => terminals.close(id))
  ipcMain.handle('saveSettings', (_event, input: unknown) => {
    const saved = settings.save(input)
    applySettings(saved)
    sendEvent({ type: 'settings', settings: saved })
  })
  ipcMain.handle('detectAgents', () => detectAgents())
  ipcMain.handle('connectGateway', async (_event, id: unknown, key: unknown, plan: unknown) => {
    if (!isGateway(id)) throw new Error(t('Unknown provider'))
    const before = gateways.get(id)?.plan
    await gateways.connect(id, key, plan)
    // Cada plano tem os próprios modelos.
    if (gateways.get(id)?.plan !== before) resetDefaults(id, {})
  })
  ipcMain.handle('disconnectGateway', (_event, id: unknown) => {
    if (!isGateway(id)) throw new Error(t('Unknown provider'))
    gateways.disconnect(id)
    resetDefaults(id, { provider: 'claude' })
  })
  ipcMain.handle('saveBot', (_event, input: BotInput) => {
    checkModel(input.model)
    return bots.save(input)
  })
  ipcMain.handle('removeBot', (_event, id: string) => removeBot(id))
  ipcMain.handle('reorderBots', (_event, ids: unknown) => {
    if (Array.isArray(ids)) bots.reorder(ids.map(String))
  })
  ipcMain.handle('saveTask', (_event, input: TaskInput) => tasks.save(input))
  ipcMain.handle('removeTask', (_event, id: string) => removeTask(id))
  ipcMain.handle('reorderTasks', (_event, ids: unknown) => {
    if (Array.isArray(ids)) tasks.reorder(ids.map(String))
  })
  ipcMain.handle('startTask', (_event, id: string, columnId?: string) => tasks.start(id, (task) => createFromTask(task, columnId)))
  ipcMain.handle('saveColumn', (_event, input: ColumnInput) => columns.save(input))
  ipcMain.handle('removeColumn', (_event, id: string) => removeColumn(id))
  ipcMain.handle('moveThread', (_event, id: string, columnId?: string) => conversations.move(id, columnId, columns.list()))
  ipcMain.handle('saveRoutine', (_event, input: RoutineInput) => {
    checkModel(input.model)
    return routines.save(input)
  })
  ipcMain.handle('removeRoutine', (_event, id: string) => removeRoutine(id))
  ipcMain.handle('runRoutine', (_event, id: string) => runScheduled(scheduledRoutine(routines.get(id))))
  ipcMain.handle('openMemory', async (_event, id: string) => {
    const failed = await shell.openPath(bots.memoryFile(id))
    if (failed) throw new Error(failed)
  })
  ipcMain.handle('voiceLocales', async () => {
    const locales = await voice.locales()
    const wanted = app.getPreferredSystemLanguages()
    // Um idioma exato vale mais que a ordem: "en-BR, pt-BR" é de quem fala português do Brasil.
    const preferred =
      wanted.find((tag) => locales.includes(tag)) ??
      locales.find((tag) => tag.split('-')[0] === wanted[0]?.split('-')[0]) ??
      'en-US'
    return { locales, preferred }
  })
  ipcMain.handle('startVoice', async (_event, locale: unknown) => {
    if (!(await voice.locales()).includes(String(locale))) throw new Error(t('macOS does not transcribe this language.'))
    if (!(await systemPreferences.askForMediaAccess('microphone'))) {
      throw new Error(t('Brewmate cannot use the microphone. Allow it in System Settings › Privacy & Security › Microphone.'))
    }
    voice.start(String(locale))
  })
  ipcMain.on('sendVoice', (_event, chunk: unknown) => {
    if (chunk instanceof ArrayBuffer) voice.write(new Uint8Array(chunk))
  })
  ipcMain.on('finishVoice', () => voice.finish())
  ipcMain.on('cancelVoice', () => voice.cancel())
  // O mesmo que Editar › Iniciar Ditado: o sistema ouve, transcreve e escreve no campo.
  ipcMain.on('dictate', () => {
    if (process.platform === 'darwin') Menu.sendActionToFirstResponder('startDictation:')
  })
  ipcMain.handle('addProject', addProject)
  ipcMain.handle('create', (_event, options: CreateOptions) => {
    checkCreate(options)
    if (options.cwd !== '') return conversations.create(options)
    // Sem projeto não há branch nem worktree: o bot trabalha na pasta dele.
    return conversations.create({ ...options, cwd: bots.home(options.botId!), isolate: false, branch: undefined, worktreeOf: undefined })
  })
  ipcMain.handle('listPulls', () => listPulls(projects.list()))
  ipcMain.handle('readPull', async (_event, ref: PullRef) => (await readPull(ref)).detail)
  ipcMain.handle('promptPull', (_event, prompt: PullPrompt) => promptPull(prompt))
  ipcMain.handle('openOnGitHub', async (_event, url: unknown) => {
    if (typeof url !== 'string' || !url.startsWith('https://github.com/')) throw new Error(t('Unknown address.'))
    await shell.openExternal(url)
  })
  ipcMain.handle('listModels', (_event, provider: unknown) => {
    checkProvider(provider)
    if (!isGateway(provider)) return listModels(provider)
    const access = gateways.get(provider)
    if (!access) throw new Error(t('This provider is not connected.'))
    return listGatewayModels(access)
  })
  ipcMain.handle('setModel', (_event, id: string, model?: string) => {
    checkModel(model)
    conversations.setModel(id, model)
  })
  ipcMain.handle('setMode', (_event, id: string, mode: Mode) => conversations.setMode(id, mode))
  ipcMain.handle('setProvider', (_event, id: string, provider: unknown) => {
    checkProvider(provider)
    conversations.setProvider(id, provider)
  })
  ipcMain.handle('listFiles', (_event, place: Place) => listFiles(folderOf(place)))
  ipcMain.handle('listCommands', (_event, place: Place, provider: unknown) => {
    checkProvider(provider)
    return listCommands(provider, folderOf(place))
  })
  ipcMain.handle('getGitState', (_event, id: string) => gitState(folderOf({ id })))
  ipcMain.handle('commit', (_event, id: string, message: string) =>
    commit(conversations.writableFolder(id), String(message))
  )
  ipcMain.handle('push', (_event, id: string) => push(conversations.writableFolder(id)))
  ipcMain.handle('openPullRequest', async (_event, id: string) => {
    const url = await pullRequestUrl(folderOf({ id }))
    if (!url) throw new Error(t('I can only open pull requests for repositories on GitHub.'))
    await shell.openExternal(url)
  })
  // O renderer só passa o id; a pasta vem da thread.
  ipcMain.handle('getChanges', (_event, id: string) => {
    const { cwd, base } = conversations.changesSource(id)
    return getChanges(cwd, base)
  })
  ipcMain.handle('getFileDiff', (_event, id: string, path: string) => {
    const { cwd, base } = conversations.changesSource(id)
    return getFileDiff(cwd, String(path), base)
  })
  ipcMain.handle('readDocument', (_event, id: string, path: string) => readDocument(folderOf({ id }), String(path)))
  ipcMain.handle('openFolder', async (_event, id: string) => {
    const error = await shell.openPath(conversations.changesSource(id).cwd)
    if (error) throw new Error(error)
  })
  ipcMain.handle('load', (_event, id: string) => conversations.load(id))
  ipcMain.handle('send', (_event, id: string, text: string, images?: unknown, mentions?: unknown) => {
    checkImages(images)
    checkMentions(mentions)
    conversations.send(id, text, images, mentions)
  })
  ipcMain.handle('interrupt', (_event, id: string) => conversations.interrupt(id))
  ipcMain.handle('answer', (_event, id: string, promptId: string, answer: PromptAnswer) =>
    conversations.answer(id, promptId, answer)
  )
  ipcMain.handle('setArchived', (_event, id: string, archived: boolean) =>
    conversations.setArchived(id, archived)
  )
  ipcMain.handle('rename', (_event, id: string, title: unknown) =>
    conversations.rename(id, String(title))
  )
  ipcMain.handle('setPinned', (_event, id: string, pinned: unknown) => conversations.setPinned(id, pinned === true))
  ipcMain.handle('snooze', (_event, id: string, until?: unknown) =>
    conversations.snooze(id, typeof until === 'number' && Number.isFinite(until) ? until : undefined)
  )
  ipcMain.handle('reviewer', (_event, id: string) => conversations.reviewer(id))
  ipcMain.handle('review', (_event, id: string) => conversations.review(id))
  ipcMain.handle('applyReview', (_event, id: string) => conversations.applyReview(id))
  ipcMain.handle('remove', (_event, id: string) =>
    conversations.remove(id, confirmDelete, confirmRemoval)
  )
  ipcMain.handle('isolation', (_event, cwd: string) => {
    if (!projects.has(cwd)) throw new Error(t('Unknown project: {cwd}', { cwd }))
    return isolation(cwd)
  })
  ipcMain.handle('removeWorktree', async (_event, id: string) => {
    const removed = await conversations.removeWorktree(id, confirmRemoval)
    if (removed) terminals.close(id)
    return removed
  })
}

// The tests drive the app through the DevTools protocol and do not need it on screen.
const hidden = app.commandLine.hasSwitch('hidden-window')
if (hidden) app.setActivationPolicy?.('accessory')

function createWindow(): void {
  window = new BrowserWindow({
    show: !hidden,
    width: 1180,
    height: 800,
    minWidth: 640,
    minHeight: 440,
    icon: logo,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: windowButtons(settings.get().zoom),
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      sandbox: true,
      // Chromium slows down the timers and frames of a window nobody sees.
      backgroundThrottling: !hidden
    }
  })
  // Links da thread abrem no navegador; a janela nunca sai do app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  dropQuestions(window)
  // Uma tela recarregada não está mais ouvindo.
  window.webContents.on('did-start-loading', () => voice.cancel())
  window.on('closed', () => (window = null))
  // O Chromium lembra o zoom por origem; o daqui é o que vale.
  window.webContents.on('did-finish-load', () => window?.webContents.setZoomFactor(settings.get().zoom))

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) void window.loadURL(devUrl)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
}

// Duas instâncias gravariam as mesmas threads por cima uma da outra.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!window) return createWindow()
    if (window.isMinimized()) window.restore()
    window.focus()
  })
  void app.whenReady().then(async () => {
    if (!hidden) app.dock?.setIcon(logo)
    const data = app.getPath('userData')
    projects = new Projects(join(data, 'projects.json'))
    settings = new SettingsStore(join(data, 'settings.json'))
    applySettings(settings.get())
    bots = new Bots(
      join(data, 'bots'),
      join(data, BOT_FILES),
      (cwd) => projects.has(cwd),
      (list) => sendEvent({ type: 'bots', bots: list })
    )
    gateways = new Gateways(
      join(data, 'gateways.json'),
      {
        available: () => safeStorage.isAsyncEncryptionAvailable(),
        encrypt: (text) => safeStorage.encryptStringAsync(text),
        decrypt: async (encrypted) => (await safeStorage.decryptStringAsync(encrypted)).result
      },
      (list) => sendEvent({ type: 'gateways', gateways: list })
    )
    // Uma tarefa agendada pode começar logo e precisar da chave.
    await gateways.load()
    conversations = new Conversations(
      join(data, 'conversations'),
      join(data, 'worktrees'),
      (event) => {
        sendEvent(event)
        if (event.type === 'removed') {
          forget(event.id)
          terminals.close(event.id)
        }
        // Concluir encerra o agente, e o terminal junto.
        if (event.type === 'summary' && event.summary.archived) terminals.close(event.summary.id)
        if (event.type !== 'summary') return
        const { summary } = event
        notify(summary, window?.isFocused() ?? false, () => showConversation(summary.id))
      },
      bots,
      (id) => gateways.get(id)
    )
    tasks = new Tasks(join(data, 'tasks.json'), new Set(conversations.list().flatMap(({ taskId }) => taskId ?? [])), {
      knowsProject: (cwd) => projects.has(cwd),
      bot: (id) => bots.get(id),
      onChange: (list) => sendEvent({ type: 'tasks', tasks: list })
    })
    columns = new Columns(join(data, 'columns.json'), {
      knowsProject: (cwd) => projects.has(cwd),
      bot: (id) => bots.get(id),
      onChange: (list) => sendEvent({ type: 'columns', columns: list })
    })
    routines = new Routines(join(data, 'routines.json'), {
      knowsProject: (cwd) => projects.has(cwd),
      onChange: (list) => sendEvent({ type: 'routines', routines: list })
    })
    terminals = new Terminals((event) => {
      if (window && !window.isDestroyed()) window.webContents.send('terminal', event)
    })
    app.on('will-quit', () => terminals.closeAll())
    voice = new Voice(unpacked(join(import.meta.dirname, '../native/speech')), (event) => {
      if (window && !window.isDestroyed()) window.webContents.send('voice', event)
    })
    app.on('will-quit', () => voice.cancel())
    registerIpc()
    createWindow()
    const stopScheduler = startScheduler(scheduled, (id) => conversations.isBusy(id))
    app.on('will-quit', stopScheduler)
    // Rodando do código, quem atualiza é o Git.
    if (app.isPackaged) {
      const stopUpdates = watchUpdates(app.getVersion(), (next) => {
        update = next
        sendEvent({ type: 'update', update: next })
      })
      app.on('will-quit', stopUpdates)
    }
    app.on('activate', () => {
      if (!window) createWindow()
    })
    app.on('will-quit', () => conversations.shutdown())
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
