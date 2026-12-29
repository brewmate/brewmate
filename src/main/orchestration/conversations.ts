import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { basename, join } from 'node:path'
import type { Bots } from '../bots/bots'
import { handoffContext, projectContext, threadContext } from './context'
import type {
  AppEvent,
  Conversation,
  ConversationEvent,
  ImageAttachment,
  Mention,
  Mode,
  CreateOptions,
  Prompt,
  PromptAnswer,
  Provider,
  Summary,
  Worktree
} from '../../shared/types'
import { isGateway } from '../../shared/gateways'
import { engineOf, fitMode, MODES, PROVIDER_NAME, type Bot, type Gateway } from '../../shared/types'
import type { AgentSession, SavedSession } from '../provider/agent-session'
import { getChanges, getPatch } from '../git/changes'
import { ClaudeSession } from '../provider/claude-session'
import { CodexSession } from '../provider/codex-session'
import { DevinSession } from '../provider/devin-session'
import { GrokSession } from '../provider/grok-session'
import type { GatewayAccess } from '../provider/gateway'
import { reviewerFor, reviewFeedback, reviewRequest } from '../review/review'
import {
  createWorktree,
  currentBranch,
  describeReport,
  discardWorktree,
  inspectWorktree,
  removeWorktree
} from '../git/worktrees'
import { callsBot, type BoardColumn } from '../../shared/columns'
import type { Task } from '../../shared/tasks'
import { t } from '../../shared/i18n'

const SAVE_DELAY_MS = 500
const MAX_SAVE_DELAY_MS = 5000
/** De quanto em quanto tempo o texto que o agente está escrevendo segue para a tela. */
const DELTA_MS = 40
const WAKE_MS = 15_000
const MAX_TITLE_CHARS = 80

type Meta = {
  id: string
  cwd: string
  provider: Provider
  title: string
  updatedAt: number
  archived: boolean
  worktree?: Worktree
  botId?: string
  /** A tarefa do quadro que virou esta thread. */
  taskId?: string
  label?: Task['label']
  /** A coluna criada pela pessoa em que ela está. */
  columnId?: string
  /**
   * Preenchido numa revisão: a thread revisada, a pasta dela e o commit de partida. A worktree
   * continua sendo só da thread revisada, que é quem pode removê-la.
   */
  review?: { of: string; dir: string; base?: string }
  /** Preenchido na thread de um bot chamado com `@`: quem chamou e a pasta dela. */
  asked?: { of: string; dir: string; base?: string }
  /** Preenchido numa thread aberta na worktree de outra, que continua sendo a dona dela. */
  shared?: { of: string; dir: string; base?: string }
  pinned?: boolean
  snoozedUntil?: number
  /** Subpasta do projeto dentro do repositório, repetida dentro da worktree. */
  subdir?: string
  /** Os agentes que já trabalharam aqui e saíram, para retomarem de onde pararam. */
  former?: Partial<Record<Provider, Former>>
  /** O agente atual ainda não sabe o que aconteceu a partir do item `from`. */
  handoff?: { from: number; announced?: true }
}
/** `seen` é quantos itens da thread o agente já conhecia ao sair. */
type Former = { sessionId?: string; chosenModel?: string; seen: number }
type SavedFile = Meta & SavedSession
type Entry = {
  meta: Meta
  session: AgentSession
  saveTimer?: NodeJS.Timeout
  /** Cresce com o arquivo: gravar uma thread enorme a cada meio segundo travaria o app. */
  saveDelay?: number
  /** Texto recebido que ainda não seguiu para a tela. */
  delta?: { id: string; text: string; timer: NodeJS.Timeout }
  /** Quantos itens havia quando o histórico seguiu para o agente que assumiu; falta ele responder. */
  handingAt?: number
}

/** Um bot não usa o padrão do agente: sem um modelo dele, não começa. */
function assertModel({ name, model }: Bot): void {
  if (!model) throw new Error(t('Choose the model of {name} first: right-click it, then Edit.', { name }))
}

/** Todas as threads, cada uma com seu agente e seu arquivo em disco. */
export class Conversations {
  private readonly entries = new Map<string, Entry>()
  private readonly waker = setInterval(() => this.wake(), WAKE_MS)
  /** Threads com a worktree sendo removida agora. */
  private readonly removing = new Set<string>()

  constructor(
    private readonly dir: string,
    private readonly worktreesDir: string,
    private readonly emit: (event: AppEvent) => void,
    private readonly bots: Pick<Bots, 'get' | 'instructions'> = { get: () => undefined, instructions: () => undefined },
    private readonly access: (id: Gateway) => GatewayAccess | undefined = () => undefined
  ) {
    mkdirSync(dir, { recursive: true })
    this.waker.unref()
    for (const file of readdirSync(dir).filter((name) => name.endsWith('.json'))) {
      try {
        const { items, sessionId, model, chosenModel, mode, ...meta } = JSON.parse(
          readFileSync(join(dir, file), 'utf8')
        ) as SavedFile
        if (`${meta.id}.json` !== file || !meta.cwd || !Array.isArray(items)) throw new Error('format')
        this.add({ ...meta, provider: meta.provider ?? 'claude' }, { items, sessionId, model, chosenModel, mode })
      } catch (error) {
        // Um arquivo ilegível fica no disco e não impede as outras threads de abrir.
        console.error(`Skipped thread: ${file}`, error)
      }
    }
  }

  list(): Summary[] {
    return [...this.entries.values()].map((entry) => this.summary(entry))
  }

  /** `extra` vai junto da primeira mensagem, sem aparecer nela; `task` é a tarefa que ela faz, e a coluna criada em que ela começa. */
  async create(
    { cwd, provider, text, isolate, branch, model, mode, images, botId, mentions, worktreeOf }: CreateOptions,
    extra = '',
    task?: Task & { columnId?: string }
  ): Promise<string> {
    // Uma thread aberta com "@Zeca, …" já mostra o Zeca: o título fica com o pedido.
    const bot = botId ? this.bots.get(botId) : undefined
    if (bot) assertModel(bot)
    const name = bot?.name
    const called = [`@${name} `, `@"${name}" `].find((start) => name && text.startsWith(start))
    const title = toTitle(called ? text.slice(called.length) : text) || t('Image')
    const meta: Meta = {
      id: randomUUID(),
      cwd,
      provider,
      title,
      updatedAt: Date.now(),
      archived: false,
      ...(botId && { botId }),
      ...(task && { taskId: task.id, label: task.label, columnId: task.columnId })
    }
    if (worktreeOf) meta.shared = this.share(worktreeOf, cwd)
    const created = isolate && !worktreeOf ? await createWorktree(cwd, this.worktreesDir, title, branch) : undefined
    if (created) {
      const { subdir, ...worktree } = created
      Object.assign(meta, { worktree, subdir })
    }
    let entry: Entry
    try {
      entry = this.add(meta, { items: [], chosenModel: bot ? bot.model : model, mode })
      entry.session.send(text, images, extra + this.context(mentions))
    } catch (error) {
      clearTimeout(this.entries.get(meta.id)?.saveTimer)
      this.entries.delete(meta.id)
      // A tela pode já ter recebido a thread.
      this.emit({ type: 'removed', id: meta.id })
      if (created) await discardWorktree(cwd, created)
      throw error
    }
    // Grava já: uma queda não pode deixar a worktree sem thread.
    this.save(entry)
    return meta.id
  }

  /** A thread aberta que trabalha nesta branch do projeto, se houver. */
  onBranch(cwd: string, branch: string): string | undefined {
    return this.list().find((thread) => !thread.archived && thread.cwd === cwd && thread.branch === branch)?.id
  }

  /** A pasta de outra thread, para uma nova trabalhar nela. */
  private share(id: string, cwd: string): Meta['shared'] {
    const entry = this.get(id)
    this.assertRunnable(entry)
    if (entry.meta.cwd !== cwd) throw new Error(t('This worktree belongs to another project.'))
    const { cwd: dir, base } = this.changesSource(id)
    return dir === cwd ? undefined : { of: this.ownerOf(entry.meta), dir, base }
  }

  /** De quem é a worktree em que esta thread trabalha: ela mesma ou quem emprestou, até o começo. */
  private ownerOf(meta: Meta): string {
    const host = hostOf(meta)
    const next = host && this.entries.get(host.of)
    return next ? this.ownerOf(next.meta) : (host?.of ?? meta.id)
  }

  /** Quem revisaria esta thread. */
  reviewer(id: string): Provider {
    return reviewerFor(this.get(id).meta.provider)
  }

  /** Abre uma thread em que outro agente revisa o trabalho desta, na mesma pasta. */
  async review(id: string): Promise<string> {
    const source = this.get(id)
    const { meta, session } = source
    if (meta.review) throw new Error(t('This thread is already a review.'))
    if (meta.asked) throw new Error(t('Ask for the review in the thread that called the bot.'))
    this.assertRunnable(source)
    const { cwd: dir, base } = this.changesSource(id)
    const changes = await getChanges(dir, base)
    const patch = changes.state === 'ok' && changes.files.length > 0 ? await getPatch(dir, changes.files, base) : ''
    // Tudo daqui em diante é de uma vez só: dois cliques não abrem duas revisões.
    this.assertRunnable(source)
    if (session.status !== 'idle') throw new Error(t('Wait for the agent to finish.'))
    this.assertNoBot(id)
    const open = this.reviewsOf(id).find((entry) => !entry.meta.archived)
    if (open) return open.meta.id
    const text = reviewRequest({ dir, isolated: base !== undefined, changes, items: session.snapshot().items })
    if (!text) throw new Error(t('There are no changes to review in this folder.'))
    const reviewer = reviewerFor(meta.provider)
    const entry = this.add(
      {
        id: randomUUID(),
        cwd: meta.cwd,
        provider: reviewer,
        title: toTitle(t('Review: {title}', { title: meta.title })),
        updatedAt: Date.now(),
        archived: false,
        review: { of: id, dir, base }
      },
      // Pede aprovação para tudo que não for leitura.
      { items: [], mode: fitMode(reviewer, 'ask'), chosenModel: isGateway(reviewer) ? session.chosenModel : undefined }
    )
    entry.session.send(text, [], patch && `\n\n<mudancas>\n${patch}\n</mudancas>`)
    this.save(entry)
    return entry.meta.id
  }

  /** Manda a revisão a quem fez o trabalho e a conclui. Devolve o id da thread revisada. */
  applyReview(id: string): string {
    const { meta, session } = this.get(id)
    const source = meta.review && this.entries.get(meta.review.of)
    if (!source) throw new Error(t('The reviewed thread no longer exists.'))
    const reply = session.lastReply()
    if (session.status !== 'idle' || session.failed || !reply) throw new Error(t('The review is not finished yet.'))
    if (source.session.status !== 'idle') throw new Error(t('Wait for the agent to finish in the reviewed thread.'))
    this.send(source.meta.id, reviewFeedback(meta.provider, reply))
    this.setArchived(id, true)
    return source.meta.id
  }

  private reviewsOf(id: string): Entry[] {
    return this.guestsOf(id).filter(({ meta }) => meta.review)
  }

  /** As threads que trabalham na pasta desta: revisões e bots chamados. */
  private guestsOf(id: string): Entry[] {
    return [...this.entries.values()].filter(({ meta }) => hostOf(meta)?.of === id)
  }

  isBusy(id: string): boolean {
    const entry = this.entries.get(id)
    return entry !== undefined && entry.session.status !== 'idle'
  }

  load(id: string): Conversation | null {
    const entry = this.entries.get(id)
    if (!entry) return null
    // A cópia já traz o texto pendente; enviado depois, ele apareceria duas vezes.
    this.flushDelta(entry)
    return { id, ...entry.session.snapshot() }
  }

  send(id: string, text: string, images?: ImageAttachment[], mentions: Mention[] = []): void {
    const entry = this.get(id)
    this.assertRunnable(entry)
    this.assertNoBot(id)
    const host = entry.meta.asked && this.entries.get(entry.meta.asked.of)
    if (host && host.session.status !== 'idle') throw new Error(t('Wait for the agent to finish in the original thread.'))
    const [bot, ...others] = mentions.filter(({ kind }) => kind === 'bot')
    if (others.length > 0) throw new Error(t('Call one bot at a time.'))
    const attached = this.context(mentions, id)
    if (bot?.kind === 'bot') return this.callBot(entry, bot.id, text, images, attached)
    entry.meta.archived = false
    entry.meta.updatedAt = Date.now()
    const handoff = this.takeHandoff(entry)
    entry.session.send(text, images, attached + handoff + entry.session.takeBotNotes())
    this.changed(entry)
  }

  /** Troca o agente da thread. O novo recebe o que não viu junto da próxima mensagem. */
  setProvider(id: string, provider: Provider): void {
    const entry = this.get(id)
    const { meta, session } = entry
    if (meta.provider === provider) return
    if (meta.review || meta.asked) throw new Error(t('The agent of this thread cannot be changed.'))
    if (meta.botId && this.bots.get(meta.botId)) throw new Error(t('A bot always uses the agent it was created with.'))
    if (isGateway(provider) && !this.access(provider)) throw new Error(t('This provider is not connected.'))
    this.assertRunnable(entry)
    if (session.status !== 'idle') throw new Error(t('Wait for the agent to finish.'))
    this.assertNoBot(id)

    this.flushDelta(entry)
    const { items } = session.snapshot()
    const back = meta.former?.[provider]
    meta.former = {
      ...meta.former,
      [meta.provider]: {
        sessionId: session.sessionId,
        chosenModel: session.chosenModel,
        // Se ele nem chegou a receber o histórico, continua sem conhecê-lo.
        seen: meta.handoff?.from ?? items.length
      }
    }
    delete meta.former[provider]
    // Sem sessão para retomar, ele não lembra de nada.
    const from = back?.sessionId ? back.seen : 0
    meta.handoff = from < items.length ? { from } : undefined
    entry.handingAt = undefined
    session.stop()
    meta.provider = provider
    const mode = fitMode(provider, session.mode)
    entry.session = this.open(entry, { items, sessionId: back?.sessionId, chosenModel: back?.chosenModel, mode })
    for (const event of [
      { type: 'chosenModel', model: back?.chosenModel },
      { type: 'mode', mode },
      { type: 'usage', usage: {} }
    ] satisfies ConversationEvent[]) {
      this.emit({ type: 'conversation', id, event })
    }
    this.changed(entry)
    this.save(entry)
  }

  /** O histórico para o agente que assumiu a thread; vazio se ele já o tem. */
  private takeHandoff(entry: Entry): string {
    const { meta, session } = entry
    if (!meta.handoff || entry.handingAt !== undefined) return ''
    const { from, announced } = meta.handoff
    const text = handoffContext(session.snapshot().items.slice(from), from > 0)
    if (!announced) {
      session.announce(PROVIDER_NAME[meta.provider])
      meta.handoff = { from, announced: true }
    }
    entry.handingAt = session.snapshot().items.length
    return `\n\n${text}`
  }

  /** Fim do turno: sem resposta, como num login vencido, o histórico vai de novo na próxima mensagem. */
  private settleHandoff(entry: Entry): void {
    const { meta, session, handingAt } = entry
    if (handingAt === undefined) return
    entry.handingAt = undefined
    const answered = session.snapshot().items.slice(handingAt).some(({ kind }) => kind === 'assistant' || kind === 'tool')
    if (answered && !session.failed) meta.handoff = undefined
  }

  /** O bot trabalha na mesma pasta, numa thread dele, e a resposta volta para cá. */
  private callBot(host: Entry, botId: string, text: string, images: ImageAttachment[] = [], attached = ''): void {
    const { meta, session } = host
    const bot = this.bots.get(botId)
    if (!bot) throw new Error(t('This bot no longer exists.'))
    assertModel(bot)
    if (meta.review || meta.asked) throw new Error(t('Call the bot in the original thread.'))
    if (bot.cwd && bot.cwd !== meta.cwd) throw new Error(t('{name} only works in {folder}.', { name: bot.name, folder: basename(bot.cwd) }))
    if (session.status !== 'idle') throw new Error(t('Wait for the agent to finish before calling a bot.'))
    const { cwd: dir, base } = this.changesSource(meta.id)
    const history = threadContext(meta.title, dir, session.snapshot().items)
    // Chamado de novo, ele continua de onde parou.
    const known = this.guestsOf(meta.id).find(
      (entry) => entry.meta.asked && entry.meta.botId === botId && entry.meta.provider === bot.provider
    )
    const guest =
      known ??
      this.add(
        {
          id: randomUUID(),
          cwd: meta.cwd,
          provider: bot.provider,
          title: toTitle(`${bot.name}: ${meta.title}`),
          updatedAt: Date.now(),
          archived: false,
          botId,
          asked: { of: meta.id, dir, base }
        },
        { items: [], chosenModel: bot.model, mode: bot.mode }
      )
    session.callBot(text, images, { threadId: guest.meta.id, botId, name: bot.name })
    guest.meta.archived = false
    guest.meta.updatedAt = meta.updatedAt = Date.now()
    meta.archived = false
    guest.session.send(
      text,
      images,
      t('\n\nThe person called you in an ongoing thread. Your final answer appears there.\n\n{history}{attached}', { history, attached })
    )
    this.save(guest)
    this.changed(host)
  }

  /** Põe a thread numa coluna criada e, se for para a frente, chama o bot dela. Se ele não puder começar, nada muda. */
  move(id: string, columnId: string | undefined, columns: BoardColumn[]): void {
    const entry = this.get(id)
    const { meta } = entry
    if (meta.review || meta.asked) throw new Error(t('This thread is not on the board.'))
    const column = columns.find((other) => other.id === columnId)
    if (columnId !== undefined && !column) throw new Error(t('This column no longer exists.'))
    if (column && column.cwd !== meta.cwd) throw new Error(t('This column belongs to another project.'))
    if (column && callsBot(columns, meta.columnId, column.id, meta.archived)) {
      this.send(id, column.mission, [], [{ kind: 'bot', id: column.botId }])
    }
    meta.columnId = columnId
    meta.archived = false
    this.changed(entry)
  }

  /** O bot parou: a resposta vai para quem chamou e a thread dele sai da frente. */
  private deliver(guest: Entry): void {
    const { meta, session } = guest
    const host = this.entries.get(meta.asked!.of)
    if (!host?.session.settleBot(meta.id, session.failed ? undefined : session.replyToLast())) return
    host.meta.updatedAt = Date.now()
    this.changed(host)
    // Depois que o agente acabar de avisar que terminou: concluir encerra o processo dele.
    setImmediate(() => {
      if (this.entries.get(meta.id) === guest && session.status === 'idle') this.setArchived(meta.id, true)
    })
  }

  private botAtWork(id: string): Entry | undefined {
    return this.guestsOf(id).find(({ meta, session }) => meta.asked && session.status !== 'idle')
  }

  /** Dois agentes na mesma pasta gravariam um por cima do outro. */
  private assertNoBot(id: string): void {
    const bot = this.botAtWork(id)
    if (bot) throw new Error(t('Wait for {name} to finish.', { name: this.botName(bot.meta) }))
  }

  private botName({ botId }: Meta): string {
    return (botId && this.bots.get(botId)?.name) || t('the bot')
  }

  /** O que os citados com `@` acrescentam à mensagem. */
  private context(mentions: Mention[] = [], self?: string): string {
    return mentions
      .flatMap((mention) => {
        if (mention.kind === 'project') {
          const threads = this.list().filter(
            ({ id, cwd, reviewOf, askedBy }) => cwd === mention.cwd && id !== self && !reviewOf && !askedBy
          )
          return [projectContext(mention.cwd, threads, (id) => this.bots.get(id)?.name)]
        }
        if (mention.kind === 'bot' || mention.id === self) return []
        const { meta, session } = this.get(mention.id)
        return [threadContext(meta.title, runDir(meta), session.snapshot().items)]
      })
      .map((text) => `\n\n${text}`)
      .join('')
  }

  setModel(id: string, model: string | undefined): void {
    const { meta, session } = this.get(id)
    if (meta.botId && this.bots.get(meta.botId)) throw new Error(t('A bot always uses the model it was created with.'))
    session.setModel(model)
  }

  setMode(id: string, mode: Mode): void {
    const { meta, session } = this.get(id)
    if (meta.review) throw new Error(t('A review only reads.'))
    if (!MODES[meta.provider].includes(mode)) throw new Error(t('This agent does not have that mode.'))
    session.setMode(mode)
  }

  /** A pasta para gravar no Git; com o agente mexendo nela, o commit pegaria algo pela metade. */
  writableFolder(id: string): string {
    const { meta, session } = this.get(id)
    const host = hostOf(meta)
    const author = host && this.entries.get(host.of)
    this.assertNoBot(id)
    if (session.status !== 'idle' || (author && author.session.status !== 'idle')) {
      throw new Error(t('Wait for the agent to finish.'))
    }
    return this.changesSource(id).cwd
  }

  /** Onde ler as mudanças da thread e, numa worktree, o commit em que ela começou. */
  changesSource(id: string): { cwd: string; base?: string } {
    const { meta } = this.get(id)
    if (meta.worktree?.removed) throw new Error(t('The worktree of this thread was removed.'))
    return { cwd: runDir(meta), base: hostOf(meta) ? hostOf(meta)!.base : meta.worktree?.base }
  }

  interrupt(id: string): Promise<void> {
    return this.get(id).session.interrupt()
  }

  answer(id: string, promptId: string, answer: PromptAnswer): void {
    this.get(id).session.answer(promptId, answer)
  }

  setArchived(id: string, archived: boolean): void {
    const entry = this.get(id)
    entry.meta.archived = archived
    entry.meta.snoozedUntil = undefined
    if (archived) entry.session.stop()
    this.changed(entry)
  }

  setPinned(id: string, pinned: boolean): void {
    const entry = this.get(id)
    entry.meta.pinned = pinned || undefined
    this.changed(entry)
  }

  snooze(id: string, until?: number): void {
    const entry = this.get(id)
    if (until !== undefined && entry.session.status !== 'idle') throw new Error(t('Wait for the agent to finish.'))
    entry.meta.snoozedUntil = until
    this.changed(entry)
  }

  /** Traz de volta as adiadas cujo horário chegou, inclusive com o app fechado. */
  private wake(): void {
    for (const entry of this.entries.values()) {
      if (!entry.meta.snoozedUntil || entry.meta.snoozedUntil > Date.now()) continue
      entry.meta.snoozedUntil = undefined
      this.changed(entry)
    }
  }

  rename(id: string, title: string): void {
    const entry = this.get(id)
    const next = toTitle(title)
    if (!next) throw new Error(t('Write a name for the thread.'))
    entry.meta.title = next
    this.changed(entry)
  }

  /**
   * Apaga o histórico guardado pelo app. Numa thread com worktree, ela é removida antes,
   * com a própria confirmação se houver algo a perder.
   */
  async remove(
    id: string,
    confirm: (title: string, hasWorktree: boolean) => Promise<boolean>,
    confirmWorktree: (detail: string) => Promise<boolean>
  ): Promise<boolean> {
    const entry = this.get(id)
    if (!entry.meta.archived || entry.session.status !== 'idle') {
      throw new Error(t('Finish the thread before deleting it.'))
    }
    const hasWorktree = () => entry.meta.worktree && !entry.meta.worktree.removed
    if (!(await confirm(entry.meta.title, Boolean(hasWorktree())))) return false
    if (hasWorktree() && !(await this.removeWorktree(id, confirmWorktree))) return false
    // Uma mensagem pode ter reaberto a thread enquanto a pergunta estava na tela.
    if (!entry.meta.archived || entry.session.status !== 'idle') return false
    entry.session.stop()
    this.entries.delete(id)
    clearTimeout(entry.saveTimer)
    rmSync(join(this.dir, `${basename(id)}.json`), { force: true })
    this.emit({ type: 'removed', id })
    return true
  }

  /** Só para threads arquivadas; nada é perdido sem `confirm` devolver `true`. */
  async removeWorktree(id: string, confirm: (detail: string) => Promise<boolean>): Promise<boolean> {
    const entry = this.get(id)
    const { cwd, worktree, archived } = entry.meta
    if (!worktree || worktree.removed) throw new Error(t('This thread has no worktree.'))
    if (!archived || entry.session.status !== 'idle') {
      throw new Error(t('Finish the thread before removing the worktree.'))
    }
    const guests = [...this.entries.values()].filter(({ meta }) => meta.id !== id && this.ownerOf(meta) === id)
    const sharing = guests.find(({ meta }) => meta.shared && !meta.archived)
    if (sharing) throw new Error(t('"{title}" still uses this worktree. Finish that thread first.', { title: sharing.meta.title }))
    if (guests.some(({ session }) => session.status !== 'idle')) {
      throw new Error(t('Wait for the review or the bot of this thread to finish before removing the worktree.'))
    }
    if (this.removing.has(id)) return false
    this.removing.add(id)
    try {
      for (const { session } of [entry, ...guests]) session.stop()
      const report = await inspectWorktree(cwd, worktree)
      const detail = describeReport(report, worktree.branch)
      if (detail) {
        if (!(await confirm(detail))) return false
        const now = await inspectWorktree(cwd, worktree)
        if (JSON.stringify(now) !== JSON.stringify(report)) {
          throw new Error(t('The worktree changed while you were confirming. Nothing was removed.'))
        }
      }
      const kept = await removeWorktree(cwd, worktree, report)
      entry.meta.worktree = { ...worktree, removed: { kept } }
      this.changed(entry)
      this.save(entry)
      return true
    } finally {
      this.removing.delete(id)
    }
  }

  private assertRunnable(entry: Entry): void {
    const { worktree } = entry.meta
    const host = hostOf(entry.meta)
    if (this.removing.has(this.ownerOf(entry.meta))) throw new Error(t('The worktree of this thread is being removed.'))
    if (host && !existsSync(host.dir)) {
      throw new Error(t('The folder where this thread worked no longer exists. The history is still here.'))
    }
    if (!worktree) return
    if (worktree.removed) {
      throw new Error(
        t('The worktree of this thread was removed. The history is still here; to continue, start a new thread.')
      )
    }
    if (isMissing(entry.meta)) {
      entry.session.stop()
      this.changed(entry)
      throw new Error(t('The worktree folder no longer exists: {folder}', { folder: runDir(entry.meta) }))
    }
  }

  /** Encerra os agentes e grava o que faltar. */
  shutdown(): void {
    clearInterval(this.waker)
    for (const entry of this.entries.values()) {
      entry.session.stop()
      if (entry.saveTimer) this.save(entry)
    }
  }

  private add(meta: Meta, saved: SavedSession): Entry {
    const entry = { meta } as Entry
    entry.session = this.open(entry, saved)
    this.entries.set(meta.id, entry)
    return entry
  }

  /** A sessão do agente atual da thread. */
  private open(entry: Entry, saved: SavedSession): AgentSession {
    const { meta } = entry
    // Um agente trocado por outro ainda pode avisar algo enquanto encerra.
    const current = (): boolean => this.entries.get(meta.id) === entry && entry.session === session
    const session = createSession(
      meta.provider,
      runDir(meta),
      saved,
      (event) => {
        if (!current()) return
        if (event.type === 'textDelta') this.addDelta(entry, event.id, event.delta)
        else {
          this.flushDelta(entry)
          this.emit({ type: 'conversation', id: meta.id, event })
        }
        if (event.type === 'usage') return
        this.scheduleSave(entry)
      },
      () => {
        if (!current()) return
        const idle = session.status === 'idle'
        // Se há algo acontecendo, a thread não está mais adiada.
        meta.snoozedUntil = undefined
        if (idle) {
          meta.updatedAt = Date.now()
          this.settleHandoff(entry)
        }
        this.changed(entry)
        const host = meta.asked && this.entries.get(meta.asked.of)
        if (host && idle) this.deliver(entry)
        else if (host) this.changed(host)
      },
      () => (meta.botId ? this.bots.instructions(meta.botId) : undefined),
      meta.review !== undefined,
      this.access
    )
    return session
  }

  private get(id: string): Entry {
    const entry = this.entries.get(id)
    if (!entry) throw new Error(t('Unknown thread: {id}', { id }))
    return entry
  }

  private summary({ meta, session }: Entry): Summary {
    const { status, failed } = session
    const { subdir: _, worktree, review, asked, shared: _shared, former: _former, handoff: _handoff, ...saved } = meta
    const working = this.botAtWork(meta.id)
    const rest = { ...saved, reviewOf: review?.of, askedBy: asked?.of, asking: working && (working.session.status === 'waiting' ? ('waiting' as const) : ('running' as const)), waitingFor: waitingFor(session.prompts()[0]), preview: toPreview(session.lastReply()) }
    const workdir = runDir(meta)
    if (!worktree) return { ...rest, workdir, status, failed, branch: currentBranch(workdir) }
    const missing = !worktree.removed && isMissing(meta)
    const branch = worktree.removed || missing ? undefined : currentBranch(workdir)
    return { ...rest, workdir, status, failed, branch, worktree: { ...worktree, missing } }
  }

  private changed(entry: Entry): void {
    // Um agente sendo encerrado ainda pode avisar depois de a thread ser apagada.
    if (this.entries.get(entry.meta.id) !== entry) return
    this.emit({ type: 'summary', summary: this.summary(entry) })
    this.scheduleSave(entry)
  }

  /** Cada palavra viraria uma mensagem e uma renderização; juntas, dão um texto igualmente fluido. */
  private addDelta(entry: Entry, id: string, text: string): void {
    if (entry.delta?.id !== id) this.flushDelta(entry)
    if (entry.delta) entry.delta.text += text
    else entry.delta = { id, text, timer: setTimeout(() => this.flushDelta(entry), DELTA_MS) }
  }

  private flushDelta(entry: Entry): void {
    const { delta, meta } = entry
    if (!delta) return
    clearTimeout(delta.timer)
    entry.delta = undefined
    this.emit({ type: 'conversation', id: meta.id, event: { type: 'textDelta', id: delta.id, delta: delta.text } })
  }

  private scheduleSave(entry: Entry): void {
    if (this.entries.get(entry.meta.id) !== entry) return
    entry.saveTimer ??= setTimeout(() => this.save(entry), entry.saveDelay ?? SAVE_DELAY_MS)
  }

  private save(entry: Entry): void {
    clearTimeout(entry.saveTimer)
    entry.saveTimer = undefined
    const started = performance.now()
    const { sessionId, model, chosenModel, mode } = entry.session
    const data: SavedFile = {
      ...entry.meta,
      sessionId,
      model,
      chosenModel,
      mode,
      items: entry.session.snapshot().items
    }
    const file = join(this.dir, `${basename(entry.meta.id)}.json`)
    // Troca atômica: uma queda no meio da escrita não corrompe a thread.
    writeFileSync(`${file}.tmp`, JSON.stringify(data))
    renameSync(`${file}.tmp`, file)
    // No máximo 2% do tempo gravando.
    entry.saveDelay = Math.min(MAX_SAVE_DELAY_MS, Math.max(SAVE_DELAY_MS, (performance.now() - started) * 50))
  }
}

/** A primeira linha, num tamanho que cabe na barra lateral. */
function toTitle(text: string): string {
  const line = text.trim().split('\n')[0]!
  return line.length > MAX_TITLE_CHARS ? `${line.slice(0, MAX_TITLE_CHARS)}…` : line
}

/** A primeira linha com texto, sem as marcas de Markdown. */
function toPreview(reply: string | undefined): string | undefined {
  const lines = reply?.split('\n').map((line) => line.replace(/^[\s#>*-]+|[*`]+/g, '').trim())
  return lines?.find((line) => /[\p{L}\p{N}]/u.test(line))?.slice(0, 200)
}

/** De quem é a pasta emprestada a esta thread, se for o caso. */
const hostOf = (meta: Meta) => meta.review ?? meta.asked ?? meta.shared

/** Onde o agente roda: a pasta do projeto, a equivalente na worktree ou a da thread revisada. */
function runDir(meta: Meta): string {
  const { cwd, worktree, subdir } = meta
  const host = hostOf(meta)
  if (host) return host.dir
  return worktree ? join(worktree.path, subdir ?? '') : cwd
}

/** O comando, arquivo ou pergunta, numa linha, para a barra lateral. */
function waitingFor(prompt: Prompt | undefined): string | undefined {
  if (!prompt) return undefined
  if (prompt.kind === 'question') return prompt.questions[0]?.question
  if (prompt.toolName === 'ExitPlanMode') return t('Plan to review')
  const { command, file_path: path, url } = prompt.input
  if (typeof command === 'string') return command.trim().split('\n')[0]!.slice(0, 200)
  if (typeof path === 'string') return path.split(', ').map((file) => basename(file)).join(', ')
  return typeof url === 'string' ? url : prompt.toolName
}

function isMissing(meta: Meta): boolean {
  return !existsSync(join(meta.worktree!.path, '.git')) || !existsSync(runDir(meta))
}

function createSession(
  provider: Provider,
  cwd: string,
  saved: SavedSession,
  emit: (event: ConversationEvent) => void,
  onStatus: () => void,
  instructions: () => string | undefined,
  readOnly: boolean,
  access: (id: Gateway) => GatewayAccess | undefined
): AgentSession {
  switch (engineOf(provider)) {
    case 'claude':
      return new ClaudeSession(
        cwd,
        saved,
        emit,
        onStatus,
        instructions,
        readOnly,
        isGateway(provider) ? { id: provider, access: () => access(provider) } : undefined
      )
    case 'codex':
      return new CodexSession(cwd, saved, emit, onStatus, instructions, readOnly)
    case 'grok':
      return new GrokSession(cwd, saved, emit, onStatus, instructions, readOnly)
    case 'devin':
      return new DevinSession(cwd, saved, emit, onStatus, instructions, readOnly)
  }
}
