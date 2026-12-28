import { randomUUID } from 'node:crypto'
import {
  query,
  type CanUseTool,
  type PermissionMode,
  type PermissionResult,
  type Query,
  type SDKMessage,
  type SDKRateLimitInfo,
  type SDKUserMessage
} from '@anthropic-ai/claude-agent-sdk'
import { PROVIDER_NAME, type ConversationEvent, type Gateway, type ImageAttachment, type Limit, type Mode, type Usage } from '../../shared/types'
import { AgentSession, type SavedSession } from './agent-session'
import { launch } from './find-cli'
import { defaultModel, gatewayEnv, type GatewayAccess } from './gateway'
import { MessageQueue } from './message-queue'
import { buildPrompt, toPermissionResult } from './permissions'
import { t } from '../../shared/i18n'

const MAX_RESULT_CHARS = 20_000
/** Sem Bash: leem sem pedir aprovação e não têm como gravar. */
const READ_TOOLS = ['Read', 'Grep', 'Glob']

const PERMISSION_MODE: Record<Mode, PermissionMode> = {
  ask: 'default',
  edits: 'acceptEdits',
  plan: 'plan',
  auto: 'auto'
}

type Live = {
  query: Query
  queue: MessageQueue<SDKUserMessage>
  /** Modelo pedido a este processo; `null` é o que a thread retomada usava. */
  model: string | undefined | null
  /** Resolve quando o processo aceitou a última troca de modelo. */
  ready: Promise<void>
  /** A chave e o plano com que este processo começou. */
  access?: GatewayAccess
}

/** O serviço no lugar da conta da Anthropic; `access` é lido a cada mensagem e falta se ele foi desconectado. */
export type SessionGateway = { id: Gateway; access: () => GatewayAccess | undefined }

export class ClaudeSession extends AgentSession {
  /** Textos recebidos em streaming que ainda aguardam a versão final, por mensagem. */
  private readonly streamed = new Map<string, string[]>()
  private streamMessageId = ''
  private live: Live | null = null
  private interrupting = false

  constructor(
    cwd: string,
    saved: SavedSession,
    emit: (event: ConversationEvent) => void,
    onStatus: () => void,
    instructions?: () => string | undefined,
    readOnly = false,
    private readonly gateway?: SessionGateway
  ) {
    super(cwd, saved, emit, onStatus, instructions, readOnly)
  }

  override send(text: string, images: ImageAttachment[] = [], attached = ''): void {
    const access = this.gateway?.access()
    // Com a conexão trocada, o próximo turno começa outro processo e retoma a thread.
    if (!this.isBusy && this.live && this.live.access !== access) this.stop()
    this.putUser(text, images)
    this.interrupting = false
    this.failed = false
    this.setBusy(true)
    if (this.gateway && !access && !this.live) {
      const name = PROVIDER_NAME[this.gateway.id]
      this.notice('error', t('{name} is not connected. Connect it in Settings, Providers, and send again.', { name }))
      return this.finishTurn()
    }
    let live: Live
    try {
      live = this.live ??= this.start(access)
    } catch (error) {
      // Sem o Claude Code instalado, não há processo que conte o que houve.
      this.notice('error', error instanceof Error ? error.message : String(error))
      return this.finishTurn()
    }
    if (live.model !== this.wantedModel(live.access)) this.switchModel(live)
    // A mensagem só segue depois da troca de modelo, na ordem em que foi enviada.
    void live.ready.then(() =>
      live.queue.push({
        type: 'user',
        message: { role: 'user', content: toContent(text + attached, images) },
        parent_tool_use_id: null
      })
    )
  }

  /** Num serviço, o padrão é explícito: o da conta da pessoa pode não existir lá. */
  private wantedModel(access: GatewayAccess | undefined): string | undefined {
    return this.chosenModel ?? (access && defaultModel(access))
  }

  override setModel(model: string | undefined): void {
    this.chosenModel = model
    // O modelo informado até aqui já não representa a próxima mensagem.
    this.model = undefined
    this.emit({ type: 'chosenModel', model })
  }

  override setMode(mode: Mode): void {
    const { live, mode: previous } = this
    super.setMode(mode)
    live?.query.setPermissionMode(PERMISSION_MODE[mode]).catch((error: unknown) => {
      if (this.live !== live) return
      super.setMode(previous)
      const detail = error instanceof Error ? error.message : String(error)
      this.notice('info', t('Could not change the mode.\n{detail}', { detail }))
    })
  }

  /** O próprio Claude Code muda de modo, por exemplo quando um plano é aprovado. */
  private syncMode(reported: PermissionMode | undefined): void {
    const modes = Object.keys(PERMISSION_MODE) as Mode[]
    const mode = modes.find((key) => PERMISSION_MODE[key] === reported)
    if (mode) super.setMode(mode)
  }

  private switchModel(live: Live): void {
    const previous = live.model
    const model = this.wantedModel(live.access)
    live.model = model
    live.ready = live.ready
      .then(() => live.query.setModel(model))
      .catch((error: unknown) => {
        if (this.live !== live) return
        live.model = previous
        const detail = error instanceof Error ? error.message : String(error)
        this.notice('error', t('Could not change the model.\n{detail}', { detail }))
      })
  }

  override async interrupt(): Promise<void> {
    if (!this.live || !this.isBusy) return
    this.interrupting = true
    await this.live.query.interrupt()
  }

  /** Encerra o processo; uma nova mensagem retoma a thread. */
  override stop(): void {
    const live = this.live
    this.live = null
    live?.queue.end()
    live?.query.close()
    this.finishTurn()
  }

  private start(access?: GatewayAccess): Live {
    const service = access && gatewayEnv(access)
    const claude = launch('claude')
    const env = { ...claude.env, ...service }
    const model = this.wantedModel(access)
    const queue = new MessageQueue<SDKUserMessage>()
    let stderr = ''
    this.streamMessageId = ''
    const live: Live = {
      queue,
      // Retomar mantém o último modelo; `null` força a volta ao padrão da pessoa.
      model: this.sessionId && !model ? null : model,
      ready: Promise.resolve(),
      access,
      query: query({
        prompt: queue,
        options: {
          cwd: this.cwd,
          env,
          pathToClaudeCodeExecutable: claude.command,
          executableArgs: claude.args,
          resume: this.sessionId,
          model,
          // Explícito para não herdar um modo padrão que pule as aprovações.
          permissionMode: PERMISSION_MODE[this.mode],
          includePartialMessages: true,
          // O `env` das configurações da pessoa ou do projeto venceria o do processo. Vai pela entrada
          // padrão porque os argumentos de um processo são visíveis para outros usuários da máquina.
          ...(service && { settings: { env: service }, settingsDelivery: 'initialize' as const }),
          systemPrompt: { type: 'preset', preset: 'claude_code', append: this.instructions?.() },
          ...(this.readOnly && { tools: READ_TOOLS }),
          canUseTool: this.canUseTool,
          stderr: (data) => (stderr = (stderr + data).slice(-2000))
        }
      })
    }
    void this.consume(live, () => stderr)
    return live
  }

  private async consume(live: Live, stderr: () => string): Promise<void> {
    let failure = ''
    try {
      for await (const message of live.query) this.handle(message)
    } catch (error) {
      failure = error instanceof Error ? error.message : String(error)
    }
    // Encerrado por `stop`, que já fechou o turno.
    if (this.live !== live) return
    // O processo acabou; a próxima mensagem inicia outro e retoma a thread.
    this.live = null
    if (this.isBusy && !this.interrupting) {
      const detail = [failure || t('The Claude Code process ended.'), stderr().trim()]
      this.notice('error', detail.filter(Boolean).join('\n'))
    }
    this.finishTurn()
  }

  private readonly canUseTool: CanUseTool = (toolName, input, options) =>
    new Promise<PermissionResult>((resolve) => {
      const prompt = buildPrompt(toolName, input, options)
      const finish = (result: PermissionResult): void => {
        if (!this.pending.delete(prompt.id)) return
        options.signal.removeEventListener('abort', onAbort)
        this.emitPrompts()
        resolve(result)
      }
      const onAbort = (): void =>
        finish({ behavior: 'deny', message: 'User cancelled tool execution.' })
      this.pending.set(prompt.id, {
        prompt,
        settle: (answer) => finish(toPermissionResult(answer, input, options))
      })
      options.signal.addEventListener('abort', onAbort)
      this.emitPrompts()
      if (options.signal.aborted) onAbort()
    })

  private handle(message: SDKMessage): void {
    switch (message.type) {
      case 'system':
        if (message.subtype === 'init') {
          this.sessionId = message.session_id
          this.model = message.model
          this.emit({ type: 'model', model: message.model })
          this.syncMode(message.permissionMode)
        } else if (message.subtype === 'status') {
          this.syncMode(message.permissionMode)
        } else if (message.subtype === 'api_retry' && this.gateway && message.error_status === 401) {
          // O Claude Code insistiria por minutos com uma chave que não vale mais.
          const name = PROVIDER_NAME[this.gateway.id]
          this.notice('error', t('{name} no longer accepts the saved key. Change it in Settings, Providers, and send again.', { name }))
          this.stop()
        }
        return
      case 'stream_event':
        if (message.parent_tool_use_id === null) this.handleStream(message.event)
        return
      case 'assistant':
        this.handleAssistant(message)
        return
      case 'user':
        this.handleToolResults(message.message.content)
        return
      case 'rate_limit_event': {
        this.setUsage(readLimits(message.rate_limit_info))
        return
      }
      case 'result': {
        void this.readContext()
        if (message.is_error && !this.interrupting) {
          const text = message.subtype === 'success' ? message.result : message.errors.join('\n')
          const last = [...this.items.values()].at(-1)
          const alreadyShown = last?.kind === 'assistant' && last.text === text
          if (alreadyShown) this.failed = true
          else this.notice('error', text || message.subtype)
        }
        if (this.interrupting) this.notice('info', t('Interrupted by you.'))
        this.interrupting = false
        if (!message.queued_turn_count) this.finishTurn()
      }
    }
  }

  /** Quanto do contexto o último turno deixou ocupado. */
  private async readContext(): Promise<void> {
    const { live } = this
    try {
      const usage = await live?.query.getContextUsage({ detail: 'summary' })
      if (usage && this.live === live) this.setUsage({ context: usage.percentage })
    } catch {
      // Um CLI antigo ou já encerrado não informa.
    }
  }

  private handleStream(event: Extract<SDKMessage, { type: 'stream_event' }>['event']): void {
    // Uma tarefa em segundo plano pode iniciar um turno sem mensagem do usuário.
    this.setBusy(true)
    if (event.type === 'message_start') {
      this.streamMessageId = event.message.id
    } else if (event.type === 'content_block_start' && event.content_block.type === 'text') {
      const id = `${this.streamMessageId}:${event.index}`
      const waiting = this.streamed.get(this.streamMessageId) ?? []
      this.streamed.set(this.streamMessageId, [...waiting, id])
      this.put({ kind: 'assistant', id, text: event.content_block.text })
    } else if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
      const id = `${this.streamMessageId}:${event.index}`
      const item = this.items.get(id)
      if (item?.kind !== 'assistant') return
      this.items.set(id, { ...item, text: item.text + event.delta.text })
      this.emit({ type: 'textDelta', id, delta: event.delta.text })
    }
  }

  private handleAssistant(message: Extract<SDKMessage, { type: 'assistant' }>): void {
    const parentId = message.parent_tool_use_id ?? undefined
    for (const block of message.message.content) {
      if (block.type === 'text' && !parentId) {
        const id = this.streamed.get(message.message.id)?.shift() ?? randomUUID()
        this.put({ kind: 'assistant', id, text: block.text })
      } else if (block.type === 'tool_use') {
        const input = (block.input ?? {}) as Record<string, unknown>
        this.put({ kind: 'tool', id: block.id, name: block.name, input, status: 'running', parentId })
      }
    }
  }

  private handleToolResults(content: string | unknown[]): void {
    if (typeof content === 'string') return
    for (const block of content as { type: string; [key: string]: unknown }[]) {
      if (block.type !== 'tool_result') continue
      const item = this.items.get(String(block.tool_use_id))
      if (item?.kind !== 'tool') continue
      const text = resultText(block.content)
      this.put({
        ...item,
        status: block.is_error ? 'error' : 'done',
        result: text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n[cortado]` : text
      })
    }
  }


  protected override finishTurn(): void {
    this.streamed.clear()
    super.finishTurn()
  }
}

function toContent(text: string, images: ImageAttachment[]): SDKUserMessage['message']['content'] {
  if (images.length === 0) return text
  return [
    ...images.map(({ type, data }) => ({
      type: 'image' as const,
      source: { type: 'base64' as const, media_type: type, data }
    })),
    ...(text ? [{ type: 'text' as const, text }] : [])
  ]
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((part) => (part?.type === 'text' ? String(part.text) : `[${part?.type ?? t('content')}]`))
    .join('\n')
}

type Window = { utilization?: number; resetsAt?: number }

/** `unifiedWindows` chega no evento, mas ainda não está nos tipos do SDK. */
function readLimits(info: SDKRateLimitInfo): Usage {
  const { unifiedWindows: windows, rateLimitType } = info as SDKRateLimitInfo & {
    unifiedWindows?: { five_hour?: Window; seven_day?: Window }
  }
  const limit = (window: Window | undefined): Limit | undefined =>
    typeof window?.utilization === 'number'
      ? { used: window.utilization * 100, resetsAt: window.resetsAt && window.resetsAt * 1000 }
      : undefined
  const session = limit(windows?.five_hour ?? (rateLimitType === 'five_hour' ? info : undefined))
  const week = limit(windows?.seven_day ?? (rateLimitType === 'seven_day' ? info : undefined))
  return { ...(session && { session }), ...(week && { week }) }
}
