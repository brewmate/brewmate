import { realpathSync } from 'node:fs'
import { basename, join } from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  nativeTheme,
  safeStorage,
  shell
} from 'electron'
import logo from '../../resources/logo.png?asset'
import {
  isProvider,
  MODES,
  type AppEvent,
  type Bot,
  type BotInput,
  type CreateOptions,
  type ImageAttachment,
  type Mention,
  type Mode,
  type Place,
  type PromptAnswer,
  type Provider,
  type Settings
} from '../shared/types'
import { ask, dropQuestions, settle } from './ask'
import { Conversations } from './agent/conversations'
import { listCommands, listGatewayModels, listModels } from './agent/models'
import { currentBranch, isolation } from './agent/worktrees'
import type { PullPrompt, PullRef } from '../shared/pulls'
import { isGateway } from '../shared/gateways'
import { Bots } from './bots'
import { Gateways } from './gateways'
import { fetchPullBranch, listPulls, projectOf, pullContext, readPull } from './pulls'
import { startScheduler } from './scheduler'
import { SettingsStore } from './settings'
import { Terminals } from './terminals'
import { getChanges, getFileDiff } from './changes'
import { listFiles } from './files'
import { forget, notify, setNotifyPreferences } from './notify'
import { Projects } from './projects'
import { commit, gitState, pullRequestUrl, push } from './publish'

app.setName('Brewmate')

let window: BrowserWindow | null = null
let projects: Projects
let conversations: Conversations
let bots: Bots
let settings: SettingsStore
let gateways: Gateways
let terminals: Terminals

async function addProject(): Promise<string | null> {
  if (!window) return null
  const picked = await dialog.showOpenDialog(window, {
    properties: ['openDirectory', 'createDirectory']
  })
  if (!picked.filePaths[0]) return null
  const folder = realpathSync(picked.filePaths[0])
  if (projects.has(folder)) return folder
  const trusted = await ask(window, {
    message: `Você confia em "${basename(folder)}"?`,
    detail:
      'O Claude Code, o Codex e o Grok carregam configurações desta pasta, que podem executar comandos (hooks) sem pedir aprovação.',
    confirm: 'Confiar e adicionar'
  })
  if (!trusted) return null
  projects.add(folder)
  return folder
}

const confirmRemoval = (detail: string): Promise<boolean> =>
  ask(window, {
    message: 'Remover a worktree desta thread?',
    detail,
    confirm: 'Remover worktree',
    danger: true
  })

const confirmDelete = (title: string, hasWorktree: boolean): Promise<boolean> =>
  ask(window, {
    message: `Apagar a thread "${title}"?`,
    detail: [
      'O histórico guardado no Brewmate é apagado e não dá para recuperar.',
      hasWorktree ? 'A worktree desta thread também é removida.' : '',
      'Os registros que o agente guarda por conta própria não são apagados.'
    ]
      .filter(Boolean)
      .join('\n'),
    confirm: 'Apagar',
    danger: true
  })

async function removeBot(id: string): Promise<boolean> {
  const bot = bots.get(id)
  if (!bot) return false
  const confirmed = await ask(window, {
    message: `Apagar o bot "${bot.name}"?`,
    detail:
      'A função, a memória e as tarefas agendadas dele são apagadas. As threads continuam, ' +
      'sem a função nem a memória.',
    confirm: 'Apagar',
    danger: true
  })
  if (!confirmed) return false
  bots.remove(id)
  return true
}

/** A execução agendada de uma tarefa, com as mesmas escolhas do bot. */
async function runSchedule(bot: Bot, { cwd, prompt }: Bot['schedules'][number]): Promise<string> {
  if (!projects.has(cwd)) throw new Error('O projeto desta tarefa não está mais no app.')
  const { provider, model, mode } = bot
  const isolate = (await isolation(cwd)).available
  return conversations.create({ cwd, provider, model, mode, isolate, text: prompt, botId: bot.id })
}

/** O que o processo principal precisa aplicar; o resto é da tela. */
function applySettings({ theme, zoom, notifications, badge }: Settings): void {
  nativeTheme.themeSource = theme
  window?.webContents.setZoomFactor(zoom)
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
    throw new Error('Modelo inválido')
  }
}

function checkProvider(provider: unknown): asserts provider is Provider {
  if (!isProvider(provider)) throw new Error('Agente desconhecido')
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
  if (!valid) throw new Error('Imagem inválida ou grande demais.')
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
  if (!valid) throw new Error('Não encontrei tudo o que foi citado com @.')
}

/** O renderer só indica a thread ou um projeto já confiado, nunca uma pasta qualquer. */
function folderOf(place: Place): string {
  if ('id' in place) return conversations.changesSource(place.id).cwd
  if (!projects.has(place.cwd)) throw new Error(`Projeto desconhecido: ${place.cwd}`)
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
  if (!projects.has(options.cwd)) throw new Error(`Projeto desconhecido: ${options.cwd}`)
  checkModel(options.model)
  checkProvider(options.provider)
  checkImages(options.images)
  checkMentions(options.mentions)
  if (!MODES[options.provider].includes(options.mode)) throw new Error('Modo desconhecido')
  if (options.branch !== undefined && typeof options.branch.name !== 'string') throw new Error('Branch inválida')
  if (options.botId !== undefined) {
    const bot = bots.get(options.botId)
    if (!bot || bot.provider !== options.provider || (bot.cwd && bot.cwd !== options.cwd)) {
      throw new Error('Este bot não existe mais ou é de outro projeto.')
    }
  }
}

/** Uma thread na branch do PR: na worktree que já a tem aberta, na pasta do projeto ou numa nova. */
async function promptPull({ repo, number, threads, text, ...choices }: PullPrompt): Promise<string> {
  const cwd = await projectOf(String(repo), projects.list())
  if (!cwd) throw new Error('Adicione a pasta deste repositório como projeto para trabalhar nele.')
  if (!Array.isArray(threads)) throw new Error('Pull request inválido.')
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
    bots: bots.list(),
    settings: settings.get(),
    gateways: gateways.list(),
    version: app.getVersion()
  }))
  // O renderer só indica a conversa; a pasta vem daqui.
  ipcMain.handle('openTerminal', (_event, id: string, cols: number, rows: number) =>
    terminals.open(id, folderOf({ id }), cols, rows)
  )
  ipcMain.on('writeTerminal', (_event, id: string, data: unknown) => terminals.write(id, String(data)))
  ipcMain.on('resizeTerminal', (_event, id: string, cols: number, rows: number) =>
    terminals.resize(id, cols, rows)
  )
  ipcMain.handle('closeTerminal', (_event, id: string) => terminals.close(id))
  ipcMain.handle('saveSettings', (_event, input: unknown) => {
    const saved = settings.save(input)
    applySettings(saved)
    sendEvent({ type: 'settings', settings: saved })
  })
  ipcMain.handle('connectGateway', async (_event, id: unknown, key: unknown, plan: unknown) => {
    if (!isGateway(id)) throw new Error('Provedor desconhecido')
    const before = gateways.get(id)?.plan
    await gateways.connect(id, key, plan)
    // Cada plano tem os próprios modelos.
    if (gateways.get(id)?.plan !== before) resetDefaults(id, {})
  })
  ipcMain.handle('disconnectGateway', (_event, id: unknown) => {
    if (!isGateway(id)) throw new Error('Provedor desconhecido')
    gateways.disconnect(id)
    resetDefaults(id, { provider: 'claude' })
  })
  ipcMain.handle('saveBot', (_event, input: BotInput) => {
    checkModel(input.model)
    return bots.save(input)
  })
  ipcMain.handle('removeBot', (_event, id: string) => removeBot(id))
  ipcMain.handle('openMemory', async (_event, id: string) => {
    const failed = await shell.openPath(bots.memoryFile(id))
    if (failed) throw new Error(failed)
  })
  ipcMain.handle('addProject', addProject)
  ipcMain.handle('create', (_event, options: CreateOptions) => {
    checkCreate(options)
    return conversations.create(options)
  })
  ipcMain.handle('listPulls', () => listPulls(projects.list()))
  ipcMain.handle('readPull', async (_event, ref: PullRef) => (await readPull(ref)).detail)
  ipcMain.handle('promptPull', (_event, prompt: PullPrompt) => promptPull(prompt))
  ipcMain.handle('openOnGitHub', async (_event, url: unknown) => {
    if (typeof url !== 'string' || !url.startsWith('https://github.com/')) throw new Error('Endereço desconhecido.')
    await shell.openExternal(url)
  })
  ipcMain.handle('listModels', (_event, provider: unknown) => {
    checkProvider(provider)
    if (!isGateway(provider)) return listModels(provider)
    const access = gateways.get(provider)
    if (!access) throw new Error('Este provedor não está conectado.')
    return listGatewayModels(access)
  })
  ipcMain.handle('setModel', (_event, id: string, model?: string) => {
    checkModel(model)
    conversations.setModel(id, model)
  })
  ipcMain.handle('setMode', (_event, id: string, mode: Mode) => conversations.setMode(id, mode))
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
    if (!url) throw new Error('Só sei abrir pull requests de repositórios no GitHub.')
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
    if (!projects.has(cwd)) throw new Error(`Projeto desconhecido: ${cwd}`)
    return isolation(cwd)
  })
  ipcMain.handle('removeWorktree', async (_event, id: string) => {
    const removed = await conversations.removeWorktree(id, confirmRemoval)
    if (removed) terminals.close(id)
    return removed
  })
}

function createWindow(): void {
  window = new BrowserWindow({
    width: 1180,
    height: 800,
    minWidth: 640,
    minHeight: 440,
    icon: logo,
    titleBarStyle: 'hiddenInset',
    trafficLightPosition: { x: 16, y: 19 },
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs'), sandbox: true }
  })
  // Links da thread abrem no navegador; a janela nunca sai do app.
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  dropQuestions(window)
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
    app.dock?.setIcon(logo)
    const data = app.getPath('userData')
    projects = new Projects(join(data, 'projects.json'))
    settings = new SettingsStore(join(data, 'settings.json'))
    applySettings(settings.get())
    bots = new Bots(
      join(data, 'bots'),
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
    terminals = new Terminals((event) => {
      if (window && !window.isDestroyed()) window.webContents.send('terminal', event)
    })
    app.on('will-quit', () => terminals.closeAll())
    registerIpc()
    createWindow()
    const stopScheduler = startScheduler({
      bots: () => bots.list(),
      busy: (id) => conversations.isBusy(id),
      start: runSchedule,
      update: (botId, scheduleId, change) => bots.updateSchedule(botId, scheduleId, change)
    })
    app.on('will-quit', stopScheduler)
    app.on('activate', () => {
      if (!window) createWindow()
    })
    app.on('will-quit', () => conversations.shutdown())
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
}
