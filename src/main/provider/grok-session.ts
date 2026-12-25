import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { ImageAttachment, PromptAnswer } from '../../shared/types'
import { AgentSession } from './agent-session'
import { RpcError, type AppServer } from '../agent/codex/app-server'
import { editsInside } from '../agent/codex/edits'
import type { RequestId } from '../agent/codex/protocol'
import { claudeDefault } from '../agent/grok/claude-settings'
import { initialize, startGrok } from '../agent/grok/connect'
import type {
  ModelState,
  PermissionParams,
  PromptBlock,
  PromptResponse,
  SessionNotification,
  SessionResponse,
  ToolCall
} from '../agent/grok/protocol'
import { buildAsk, fullCall } from '../agent/grok/requests'
import { describeTool, toolFailed, toolResult } from '../agent/grok/tools'
import { t, type Label } from '../../shared/i18n'

const MAX_RESULT_CHARS = 20_000
const HANDSHAKE_MS = 30_000
const INTERRUPT_MS = 8_000
/** O fim do texto pode chegar logo depois do fim do turno. */
const SETTLE_MS = 100
const MAX_SETTLES = 20
const LOGIN_HINT: Label =
  'You are not signed in to Grok. Run `grok login` in the Terminal and send the message again.'
const AUTH_REQUIRED = -32000
const NOT_FOUND = -32002

// Mandado em toda sessão para não valer o padrão da configuração da pessoa: ela decide cada
// comando que não seja só de leitura e cada escrita em arquivo.
const ASK_FIRST = { yoloMode: false, autoMode: false }

type Live = {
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

export class GrokSession extends AgentSession {
  private live: Live | null = null
  /** Muda quando o que está em andamento deixa de valer. */
  private generation = 0
  /** Mensagens que ainda não foram ao Grok, uma por turno. */
  private queue: PromptBlock[][] = []
  private pumping = false
  private interrupting = false
  /** A pessoa voltou ao modelo padrão dela, e o Grok ainda não sabe. */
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
      // Ainda conectando: nada chegou ao Grok.
      this.disconnect()
      this.notice('info', t('Interrupted by you.'))
      this.finishTurn()
      return
    }
    live.server.notify('session/cancel', { sessionId: this.sessionId })
    setTimeout(() => {
      if (generation !== this.generation || !this.interrupting) return
      this.notice('info', t('Grok did not confirm the interruption, so I ended its process.'))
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
        if (!this.interrupting) this.notice('error', describeError(error))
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
    live.prompting = true
    try {
      const { stopReason } = await live.server.request<PromptResponse>('session/prompt', {
        sessionId: this.sessionId,
        prompt
      })
      await this.settle(live)
      if (this.live !== live) return
      if (stopReason === 'cancelled') {
        this.notice('info', this.interrupting ? t('Interrupted by you.') : t('Turn interrupted.'))
      } else if (stopReason !== 'end_turn') {
        this.notice('error', STOPPED[stopReason] ? t(STOPPED[stopReason]) : t('Grok stopped before finishing ({stopReason}).', { stopReason }))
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
      await live.server.request('session/set_model', { sessionId: this.sessionId, modelId: wanted }, HANDSHAKE_MS)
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
    this.checkClaudeSettings()
    const server: AppServer = startGrok(this.cwd, {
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
        const detail = server.exited ? server.stderr.trim() : ''
        throw detail ? new Error(`${error.message}\n${detail}`) : error
      }
    )
    return live
  }

  private checkClaudeSettings(): void {
    const found = claudeDefault(this.cwd)
    if (!found) return
    if (found.mode === 'acceptEdits') {
      this.notice(
        'info',
        t('Grok also follows your {file}, which accepts edits: it will edit files without asking.', { file: found.file })
      )
      return
    }
    throw new Error(
      t('Grok also follows your {file}, and the `defaultMode` "{mode}" in it would let Grok run commands without asking for approval. To be safe, the thread was not started. To use Grok here, remove that line from the file.', { file: found.file, mode: found.mode })
    )
  }

  private async handshake(live: Live): Promise<void> {
    const { server } = live
    const { authMethods = [], _meta } = await initialize(server)
    // Os outros métodos abrem um login interativo.
    const method = authMethods.find(({ id }) => id === 'cached_token' || id === 'xai.api_key')
    if (!method) throw new Error(t(LOGIN_HINT))
    await server.request('authenticate', { methodId: method.id, _meta: { headless: true } }, HANDSHAKE_MS)
    const session = await this.openSession(server)
    live.models = {
      availableModels: session.models?.availableModels ?? _meta?.modelState?.availableModels,
      currentModelId: _meta?.modelState?.currentModelId ?? session.models?.currentModelId
    }
    this.model = session.models?.currentModelId
    if (this.model) this.emit({ type: 'model', model: this.model })
  }

  private async openSession(server: AppServer): Promise<SessionResponse> {
    const rules = this.instructions?.()
    const options = { cwd: this.cwd, mcpServers: [], _meta: { ...ASK_FIRST, ...(rules && { rules }) } }
    if (this.sessionId) {
      try {
        return await server.request<SessionResponse>(
          'session/resume',
          { sessionId: this.sessionId, ...options },
          HANDSHAKE_MS
        )
      } catch (error) {
        if (!isMissing(error)) throw error
        this.notice(
          'info',
          t('Grok no longer has the history of this thread. I started a new one: it does not remember the previous messages.')
        )
      }
    }
    const session = await server.request<SessionResponse>('session/new', options, HANDSHAKE_MS)
    if (!session.sessionId) throw new Error(t('Grok did not open the session.'))
    this.sessionId = session.sessionId
    return session
  }

  private handleExit(server: AppServer, reason: string): void {
    const live = this.live
    // Durante a conexão, o erro chega por quem a esperava.
    if (live?.server !== server || !live.connected) return
    const busy = this.isBusy && !this.interrupting
    // A próxima mensagem inicia outro processo e retoma a thread.
    this.disconnect()
    if (busy) this.notice('error', [reason, server.stderr.trim()].filter(Boolean).join('\n'))
    this.finishTurn()
  }

  private handleRequest(server: AppServer, id: RequestId, wireMethod: string, params: unknown): void {
    if (this.live?.server !== server) return server.reject(id, 'This session was closed.', -32600)
    // O ACP põe um `_` na frente dos métodos que não são dele.
    const method = wireMethod.replace(/^_/, '')
    const promptId = `grok-${randomUUID()}`
    const permission = method === 'session/request_permission' ? (params as PermissionParams) : undefined
    const known = permission && this.calls.get(permission.toolCall.toolCallId)
    const ask = buildAsk(this.cwd, method, params, promptId, known)
    // Nunca há aprovação implícita: o que não se conhece volta como erro.
    if (!ask) return server.reject(id, `Unsupported request: ${method}`)
    if ('result' in ask) {
      server.respond(id, ask.result)
      this.notice('info', ask.notice)
      return
    }
    if (permission && this.mode === 'edits' && this.isOwnEdit(permission, known)) {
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
      }
    })
    this.emitPrompts()
  }

  /** Uma edição de arquivo do projeto, que nenhum hook da pessoa mandou perguntar. */
  private isOwnEdit(params: PermissionParams, known: ToolCall | undefined): boolean {
    if (params._meta?.hookAsk) return false
    const { name, input } = describeTool(this.cwd, fullCall(params, known))
    if (name !== 'Edit' && name !== 'Write') return false
    return editsInside(this.cwd, { path: String(input.file_path), kind: { type: 'update', move_path: null }, diff: '' })
  }

  private handleUpdate(live: Live, { sessionId, update, _meta }: SessionNotification): void {
    // Antes de conectar chega o histórico, que a thread já tem; outra sessão é de um subagente.
    if (!live.connected || sessionId !== this.sessionId) return
    live.updates++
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
      ...describeTool(this.cwd, call),
      status: !completed ? 'running' : toolFailed(call) ? 'error' : 'done',
      // Antes do fim, o conteúdo é a descrição do pedido.
      result: completed ? clip(toolResult(call)) : undefined
    })
  }
}

const STOPPED: Record<string, Label> = {
  max_tokens: 'Grok stopped: the answer reached the size limit.',
  max_turn_requests: 'Grok stopped: the turn reached the step limit.',
  refusal: 'Grok refused to continue.'
}

const isUnauthorized = (error: unknown): boolean => error instanceof RpcError && error.code === AUTH_REQUIRED

function isMissing(error: unknown): boolean {
  if (!(error instanceof RpcError)) return false
  return error.code === NOT_FOUND || (error.data as { code?: unknown } | undefined)?.code === 'FS_NOT_FOUND'
}

/** Os erros do ACP têm um título genérico; o motivo vem em `data`. */
function describeError(error: unknown): string {
  if (!(error instanceof RpcError)) return error instanceof Error ? error.message : String(error)
  const { data } = error
  const { detail, message } = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>
  const reason = [data, detail, message].find((value) => typeof value === 'string')
  return [isUnauthorized(error) && t(LOGIN_HINT), error.message, reason].filter(Boolean).join('\n')
}

function clip(text: string): string {
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n[cortado]` : text
}

function toBlocks(text: string, images: ImageAttachment[]): PromptBlock[] {
  return [
    ...images.map(({ type, data }) => ({ type: 'image' as const, mimeType: type, data })),
    ...(text ? [{ type: 'text' as const, text }] : [])
  ]
}
