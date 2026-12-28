import { randomUUID } from 'node:crypto'
import type {
  ChatItem,
  Conversation,
  ConversationEvent,
  ImageAttachment,
  Mode,
  Prompt,
  PromptAnswer,
  SessionStatus,
  Usage
} from '../../shared/types'
import { t } from '../../shared/i18n'

type PendingPrompt = { prompt: Prompt; settle: (answer: PromptAnswer) => void }

export type SavedSession = {
  items: ChatItem[]
  sessionId?: string
  model?: string
  chosenModel?: string
  mode?: Mode
}

/**
 * O que toda thread tem, seja qual for o agente: itens, pedidos à pessoa e estado do turno.
 * Não importa `electron`, para poder rodar fora da janela no futuro.
 */
export abstract class AgentSession {
  protected readonly items = new Map<string, ChatItem>()
  protected readonly pending = new Map<string, PendingPrompt>()
  private busy = false
  private startedAt = 0

  /** Id da thread no próprio agente, usado para retomá-la. */
  sessionId: string | undefined
  model: string | undefined
  /** Escolha da pessoa, diferente do modelo que o agente informa. */
  chosenModel: string | undefined
  mode: Mode
  failed = false
  private usage: Usage = {}

  constructor(
    readonly cwd: string,
    saved: SavedSession,
    protected readonly emit: (event: ConversationEvent) => void,
    private readonly onStatus: () => void,
    /** Função e memória de um bot; lidas a cada nova sessão. */
    protected readonly instructions?: () => string | undefined,
    /** Numa revisão, o agente não deve alterar nada. */
    protected readonly readOnly = false
  ) {
    this.sessionId = saved.sessionId
    this.model = saved.model
    this.chosenModel = saved.chosenModel
    this.mode = saved.mode ?? 'ask'
    for (const item of saved.items) {
      // O app fechou no meio desta ferramenta.
      const stale = (item.kind === 'tool' || item.kind === 'bot') && item.status === 'running'
      this.items.set(item.id, stale ? { ...item, status: 'error' } : item)
    }
  }

  get status(): SessionStatus {
    if (this.pending.size > 0) return 'waiting'
    return this.busy ? 'running' : 'idle'
  }

  snapshot(): Omit<Conversation, 'id'> {
    return {
      model: this.model,
      chosenModel: this.chosenModel,
      mode: this.mode,
      usage: this.usage,
      items: [...this.items.values()],
      prompts: this.prompts()
    }
  }

  /** A última coisa que o agente disse. */
  lastReply(): string | undefined {
    return [...this.items.values()].findLast((item) => item.kind === 'assistant')?.text
  }

  /** A resposta à última mensagem; ausente se o agente parou sem dizer nada. */
  replyToLast(): string | undefined {
    const items = [...this.items.values()]
    const asked = items.findLastIndex(({ kind }) => kind === 'user')
    return items
      .slice(asked + 1)
      .flatMap((item) => (item.kind === 'assistant' && item.text ? [item.text] : []))
      .at(-1)
  }

  /** A pessoa chamou um bot aqui: a mensagem fica nesta thread, mas não vai ao agente dela. */
  callBot(text: string, images: ImageAttachment[], bot: { threadId: string; botId: string; name: string }): void {
    this.putUser(text, images)
    this.put({ kind: 'bot', id: randomUUID(), status: 'running', ...bot })
  }

  /** Este agente assumiu a thread no lugar de outro. */
  announce(name: string): void {
    this.notice('info', t('{name} took over this thread.', { name }))
  }

  /** O bot terminou; devolve `false` se ninguém esperava por ele. */
  settleBot(threadId: string, reply: string | undefined): boolean {
    const item = [...this.items.values()].findLast(
      (item) => item.kind === 'bot' && item.threadId === threadId && item.status === 'running'
    )
    if (item?.kind !== 'bot') return false
    this.put({ ...item, status: reply ? 'done' : 'error', text: reply })
    return true
  }

  /** O que bots disseram desde a última mensagem ao agente, para ele não ficar por fora. */
  takeBotNotes(): string {
    const notes: string[] = []
    let asked = ''
    for (const item of this.items.values()) {
      if (item.kind === 'user') asked = item.text
      if (item.kind !== 'bot' || item.told || !item.text) continue
      notes.push(t('The person asked: {asked}\n\n{name} answered: {text}', { asked, name: item.name, text: item.text }))
      this.put({ ...item, told: true })
    }
    if (notes.length === 0) return ''
    return (
      t('\n\n<bots>\nBefore this message, the person talked to other agents (bots) in this same folder. They may have changed files.\n\n{notes}\n</bots>', { notes: notes.join('\n\n') })
    )
  }

  /** `attached` vai junto para o agente, mas não aparece na thread. */
  abstract send(text: string, images?: ImageAttachment[], attached?: string): void
  /** Vale a partir da próxima mensagem. */
  abstract setModel(model: string | undefined): void
  /** Vale já, inclusive para o turno em andamento. */
  setMode(mode: Mode): void {
    if (this.mode === mode) return
    this.mode = mode
    this.emit({ type: 'mode', mode })
  }

  abstract interrupt(): Promise<void>
  /** Encerra o processo; uma nova mensagem retoma a thread. */
  abstract stop(): void

  answer(promptId: string, answer: PromptAnswer): void {
    this.pending.get(promptId)?.settle(answer)
  }

  protected finishTurn(): void {
    for (const { settle } of [...this.pending.values()]) settle({ type: 'deny' })
    for (const item of this.items.values()) {
      if (item.kind === 'tool' && item.status === 'running') this.put({ ...item, status: 'error' })
    }
    if (!this.busy) return
    this.put({ kind: 'worked', id: randomUUID(), ms: Date.now() - this.startedAt })
    this.setBusy(false)
  }

  protected put(item: ChatItem): void {
    this.items.set(item.id, item)
    this.emit({ type: 'item', item })
  }

  protected putUser(text: string, images: ImageAttachment[] = []): void {
    const thumbs = images.map(({ thumb }) => thumb)
    this.put({ kind: 'user', id: randomUUID(), text, ...(thumbs.length > 0 && { thumbs }) })
  }

  protected notice(level: 'info' | 'error', text: string): void {
    if (level === 'error') this.failed = true
    this.put({ kind: 'notice', id: randomUUID(), level, text })
  }

  protected setBusy(busy: boolean): void {
    if (this.busy === busy) return
    this.busy = busy
    if (busy) this.startedAt = Date.now()
    this.onStatus()
  }

  protected setUsage(usage: Usage): void {
    this.usage = { ...this.usage, ...usage }
    this.emit({ type: 'usage', usage: this.usage })
  }

  prompts(): Prompt[] {
    return [...this.pending.values()].map(({ prompt }) => prompt)
  }

  protected get isBusy(): boolean {
    return this.busy
  }

  protected emitPrompts(): void {
    this.emit({ type: 'prompts', prompts: this.prompts() })
    this.onStatus()
  }
}
