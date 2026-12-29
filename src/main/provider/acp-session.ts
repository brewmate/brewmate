import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { ImageAttachment, PromptAnswer } from '../../shared/types'
import { AgentSession } from './agent-session'
import { RpcError, type AppServer } from './codex/app-server'
import type { RequestId } from './codex/protocol'
import type { Ask } from './acp/ask'
import type {
  ModelState,
  PermissionParams,
  PromptBlock,
  PromptResponse,
  SessionNotification,
  ToolCall
} from './acp/protocol'
import { t } from '../../shared/i18n'

const MAX_RESULT_CHARS = 20_000
const INTERRUPT_MS = 8_000
/** O fim do texto pode chegar logo depois do fim do turno. */
const SETTLE_MS = 100
const MAX_SETTLES = 20
const AUTH_REQUIRED = -32000

export type Live = {
  server: AppServer
  ready: Promise<void>
  connected: boolean
  models: ModelState
  /** Há um turno em andamento. */
  prompting: boolean
  /** Quantas atualizações já chegaram. */
  updates: number
}

type Pending = { cancel: () => void }

/** O nome e os campos que a tela sabe mostrar. */
export type ShownTool = { name: string; input: Record<string, unknown> }

/** Uma thread com um agente que fala o Agent Client Protocol; cada um diz só no que difere. */
export abstract class AcpSession extends AgentSession {
  /** Nas frases mostradas à pessoa. */
  protected abstract readonly agent: string
  /** Abre o processo, ou falha dizendo por que não dá. */
  protected abstract launch(handlers: ConstructorParameters<typeof AppServer>[3]): AppServer
  /** Do processo recém-aberto até a sessão pronta, com `sessionId` e `model` preenchidos. */
  protected abstract handshake(live: Live): Promise<void>
  protected abstract sendModel(live: Live, model: string): Promise<unknown>
  protected abstract loginHint(): string
  /** `null`: pedido que o app não atende. */
  protected abstract buildAsk(method: string, params: unknown, id: string, known?: ToolCall): Ask | null
  protected abstract describe(call: ToolCall): ShownTool
  protected abstract resultOf(call: ToolCall): string
  protected abstract hasFailed(call: ToolCall): boolean
  /** Liberado sem perguntar pelo modo da thread. */
  protected allows(_params: PermissionParams, _known: ToolCall | undefined): boolean {
    return false
  }
  /** O que vai na frente da próxima mensagem, sem aparecer na thread. */
  protected preamble(): string {
    return ''
  }
  /** Trata o que é só deste agente; `true` encerra ali. */
  protected handleOwn(_live: Live, _notification: SessionNotification): boolean {
    return false
  }
  /** O que a pessoa escreveu ao negar, quando a resposta ao pedido não leva texto. */
  protected deliverFeedback(_text: string): void {}
  /** O que o processo escreveu ao cair. */
  protected errorOutput(stderr: string): string {
    return stderr.trim()
  }

  protected live: Live | null = null
  /** Muda quando o que está em andamento deixa de valer. */
  private generation = 0
  /** Mensagens que ainda não foram ao agente, uma por turno. */
  protected queue: PromptBlock[][] = []
  private pumping = false
  private interrupting = false
  /** A pessoa voltou ao modelo padrão dela, e o agente ainda não sabe. */
  private backToDefault = false
  private readonly requests = new Map<string, Pending>()
  private readonly calls = new Map<string, ToolCall>()
  /** O item de texto que está recebendo pedaços. */
  private textId: string | undefined

  override send(text: string, images: ImageAttachment[] = [], attached = ''): void {
    this.putUser(text, images)
    this.failed = false
    this.setBusy(true)
    this.queue.push(toBlocks(text + attached, images))
    if (!this.pumping) void this.pump()
  }

  override setModel(model: string | undefined): void {
    this.chosenModel = model
    this.backToDefault = model === undefined
    // O modelo informado até aqui já não representa a próxima mensagem.
    this.model = undefined
    this.emit({ type: 'chosenModel', model })
  }

  override async interrupt(): Promise<void> {
    if (!this.isBusy) return
    this.interrupting = true
    this.queue = []
    for (const { cancel } of [...this.requests.values()]) cancel()
    const { live, generation } = this
    if (!live?.prompting) {
      // Ainda conectando: nada chegou ao agente.
      this.disconnect()
      this.notice('info', t('Interrupted by you.'))
      this.finishTurn()
      return
    }
    live.server.notify('session/cancel', { sessionId: this.sessionId })
    setTimeout(() => {
      if (generation !== this.generation || !this.interrupting) return
      this.notice('info', t('{name} did not confirm the interruption, so I ended its process.', { name: this.agent }))
      this.stop()
    }, INTERRUPT_MS).unref()
  }

  override stop(): void {
    // Com o processo ainda aberto, os pedidos pendentes recebem a negativa.
    this.finishTurn()
    this.disconnect()
  }

  private disconnect(): void {
    const live = this.live
    this.live = null
    this.generation++
    this.queue = []
    this.pumping = false
    this.interrupting = false
    this.textId = undefined
    this.requests.clear()
    this.calls.clear()
    live?.server.close()
  }

  /** Entrega as mensagens uma a uma: a seguinte só vai quando o turno anterior acaba. */
  private async pump(): Promise<void> {
    const generation = this.generation
    const stale = (): boolean => generation !== this.generation
    this.pumping = true
    for (let blocks = this.queue.shift(); blocks; blocks = this.queue.shift()) {
      try {
        const live = await this.connect()
        if (stale()) return
        await this.submit(live, blocks)
      } catch (error) {
        if (stale()) return
        if (!this.interrupting) this.notice('error', this.describeError(error))
        if (isUnauthorized(error)) {
          // Um processo novo relê o login.
          this.stop()
          return
        }
      }
      if (stale()) return
      this.interrupting = false
    }
    this.pumping = false
    this.finishTurn()
  }

  private async submit(live: Live, prompt: PromptBlock[]): Promise<void> {
    await this.applyModel(live)
    // Interrompido durante a troca do modelo.
    if (this.live !== live) return
    this.textId = undefined
    const preamble = this.preamble()
    live.prompting = true
    try {
      const { stopReason } = await live.server.request<PromptResponse>('session/prompt', {
        sessionId: this.sessionId,
        prompt: preamble ? [{ type: 'text', text: preamble }, ...prompt] : prompt
      })
      await this.settle(live)
      if (this.live !== live) return
      if (stopReason === 'cancelled') {
        this.notice('info', this.interrupting ? t('Interrupted by you.') : t('Turn interrupted.'))
      } else if (stopReason !== 'end_turn') {
        this.notice('error', STOPPED[stopReason]?.(this.agent) ?? t('{name} stopped before finishing ({stopReason}).', { name: this.agent, stopReason }))
      }
    } finally {
      live.prompting = false
    }
  }

  private async settle(live: Live): Promise<void> {
    for (let count = 0; count < MAX_SETTLES && this.live === live; count++) {
      const before = live.updates
      await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
      if (live.updates === before) return
    }
  }

  private async applyModel(live: Live): Promise<void> {
    const wanted = this.chosenModel ?? (this.backToDefault ? live.models.currentModelId : undefined)
    if (wanted && wanted !== this.model) {
      await this.sendModel(live, wanted)
      if (this.live !== live) return
      this.backToDefault = false
      this.model = wanted
      this.emit({ type: 'model', model: wanted })
    }
  }

  private connect(): Promise<Live> {
    const live = this.live ?? this.start()
    return live.ready.then(() => live)
  }

  private start(): Live {
    if (!existsSync(this.cwd)) throw new Error(t('The folder {cwd} no longer exists.', { cwd: this.cwd }))
    const server: AppServer = this.launch({
      notification: (method, params) => {
        if (method === 'session/update' && this.live?.server === server) {
          this.handleUpdate(this.live, params as SessionNotification)
        }
      },
      request: (id, method, params) => this.handleRequest(server, id, method, params),
      exit: (reason) => this.handleExit(server, reason)
    })
    const live: Live = {
      server,
      ready: Promise.resolve(),
      connected: false,
      models: {},
      prompting: false,
      updates: 0
    }
    this.live = live
    live.ready = this.handshake(live).then(
      () => void (live.connected = true),
      (error: Error) => {
        // A próxima mensagem começa um processo novo, que relê o login.
        if (this.live === live) this.live = null
        server.close()
        const detail = server.exited ? this.errorOutput(server.stderr) : ''
        throw detail ? new Error(`${error.message}\n${detail}`) : error
      }
    )
    return live
  }

  private handleExit(server: AppServer, reason: string): void {
    const live = this.live
    // Durante a conexão, o erro chega por quem a esperava.
    if (live?.server !== server || !live.connected) return
    const busy = this.isBusy && !this.interrupting
    // A próxima mensagem inicia outro processo e retoma a thread.
    this.disconnect()
    if (busy) this.notice('error', [reason, this.errorOutput(server.stderr)].filter(Boolean).join('\n'))
    this.finishTurn()
  }

  private handleRequest(server: AppServer, id: RequestId, wireMethod: string, params: unknown): void {
    if (this.live?.server !== server) return server.reject(id, 'This session was closed.', -32600)
    // O ACP põe um `_` na frente dos métodos que não são dele.
    const method = wireMethod.replace(/^_/, '')
    const promptId = `acp-${randomUUID()}`
    const permission = method === 'session/request_permission' ? (params as PermissionParams) : undefined
    const known = permission && this.calls.get(permission.toolCall.toolCallId)
    const ask = this.buildAsk(method, params, promptId, known)
    // Nunca há aprovação implícita: o que não se conhece volta como erro.
    if (!ask) return server.reject(id, `Unsupported request: ${method}`)
    if ('result' in ask) {
      server.respond(id, ask.result)
      this.notice('info', ask.notice)
      return
    }
    if (permission && this.allows(permission, known)) {
      server.respond(id, ask.respond({ type: 'allow' }))
      return
    }
    const finish = (result: unknown): void => {
      if (!this.pending.delete(promptId)) return
      this.requests.delete(promptId)
      this.emitPrompts()
      server.respond(id, result)
    }
    this.requests.set(promptId, { cancel: () => finish(ask.cancel) })
    this.pending.set(promptId, {
      prompt: ask.prompt,
      settle: (answer: PromptAnswer) => {
        const feedback = answer.type === 'deny' && answer.feedback?.trim()
        if (feedback) this.putUser(feedback)
        finish(ask.respond(answer))
        if (feedback) this.deliverFeedback(feedback)
      }
    })
    this.emitPrompts()
  }

  private handleUpdate(live: Live, notification: SessionNotification): void {
    const { sessionId, update, _meta } = notification
    // Antes de conectar chega o histórico, que a thread já tem; outra sessão é de um subagente.
    if (!live.connected || sessionId !== this.sessionId) return
    live.updates++
    if (this.handleOwn(live, notification)) return
    this.updateContext(live, _meta?.totalTokens)
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        if (update.content?.type === 'text' && update.content.text) this.addText(update.content.text)
        return
      case 'tool_call':
      case 'tool_call_update': {
        this.textId = undefined
        const { sessionUpdate: _, ...call } = update
        this.updateTool(call)
        return
      }
      default:
        this.textId = undefined
    }
  }

  private updateContext(live: Live, tokens: number | undefined): void {
    const model = live.models.availableModels?.find(({ modelId }) => modelId === this.model)
    const total = model?._meta?.totalContextTokens
    if (tokens && total) this.setUsage({ context: Math.min(100, (tokens / total) * 100) })
  }

  private addText(delta: string): void {
    const item = this.textId ? this.items.get(this.textId) : undefined
    if (item?.kind === 'assistant') {
      this.items.set(item.id, { ...item, text: item.text + delta })
      this.emit({ type: 'textDelta', id: item.id, delta })
      return
    }
    this.textId = randomUUID()
    this.put({ kind: 'assistant', id: this.textId, text: delta })
  }

  private updateTool(update: ToolCall): void {
    const known = this.calls.get(update.toolCallId)
    // Uma atualização traz só o que mudou.
    const changed = Object.fromEntries(Object.entries(update).filter(([, value]) => value != null))
    const call: ToolCall = { ...known, ...changed, toolCallId: update.toolCallId }
    this.calls.set(call.toolCallId, call)
    const completed = call.status === 'completed' || call.status === 'failed'
    this.put({
      kind: 'tool',
      id: `${this.sessionId}:${call.toolCallId}`,
      ...this.describe(call),
      status: !completed ? 'running' : this.hasFailed(call) ? 'error' : 'done',
      // Antes do fim, o conteúdo é a descrição do pedido.
      result: completed ? clip(this.resultOf(call)) : undefined
    })
  }

  /** Os erros do ACP têm um título genérico; o motivo vem em `data`. */
  private describeError(error: unknown): string {
    if (!(error instanceof RpcError)) return error instanceof Error ? error.message : String(error)
    const { data } = error
    const { detail, message } = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>
    const reason = [data, detail, message].find((value) => typeof value === 'string')
    return [isUnauthorized(error) && this.loginHint(), error.message, reason].filter(Boolean).join('\n')
  }
}

const STOPPED: Record<string, (name: string) => string> = {
  max_tokens: (name) => t('{name} stopped: the answer reached the size limit.', { name }),
  max_turn_requests: (name) => t('{name} stopped: the turn reached the step limit.', { name }),
  refusal: (name) => t('{name} refused to continue.', { name })
}

const isUnauthorized = (error: unknown): boolean => error instanceof RpcError && error.code === AUTH_REQUIRED

function clip(text: string): string {
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n[cortado]` : text
}

function toBlocks(text: string, images: ImageAttachment[]): PromptBlock[] {
  return [
    ...images.map(({ type, data }) => ({ type: 'image' as const, mimeType: type, data })),
    ...(text ? [{ type: 'text' as const, text }] : [])
  ]
}
