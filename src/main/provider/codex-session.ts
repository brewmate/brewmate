import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import type { ChatItem, ImageAttachment, PromptAnswer } from '../../shared/types'
import { AgentSession } from './agent-session'
import type { AppServer } from './codex/app-server'
import { defaultModel, HANDSHAKE_MS, initialize, startCodex } from './codex/connect'
import { editsInside } from './codex/edits'
import type {
  AccountResponse,
  FileChangeApprovalParams,
  FileUpdateChange,
  Notification,
  RequestId,
  ThreadItem,
  ThreadResponse,
  TurnError
} from './codex/protocol'
import { buildAsk, patchInput, type Known } from './codex/requests'
import { t, type Label } from '../../shared/i18n'

const MAX_RESULT_CHARS = 20_000
const INTERRUPT_MS = 8_000
const LOGIN_HINT: Label =
  'You are not signed in to Codex. Run `codex login` in the Terminal and send the message again.'

// Mandados em toda thread e turno para não valer o padrão da configuração da pessoa: ela
// decide cada comando que não seja só de leitura e cada escrita em arquivo.
// A sandbox deixa escrever no projeto porque um comando já aprovado rodaria preso nela: com
// só leitura ele falharia ou pediria uma segunda aprovação.
const APPROVAL = { approvalPolicy: 'untrusted', approvalsReviewer: 'user' }

type Live = {
  server: AppServer
  ready: Promise<void>
  connected: boolean
  /** Turno em andamento. */
  turnId?: string
  completed: Set<string>
  /** Há um `turn/start` sem resposta. */
  starting: boolean
  interruptPending: boolean
}

type Pending = { requestId: RequestId; cancel: () => void }

export class CodexSession extends AgentSession {
  private live: Live | null = null
  /** Muda quando as mensagens em fila deixam de valer. */
  private generation = 0
  private queued = 0
  private chain = Promise.resolve()
  private interrupting = false
  /** A pessoa voltou ao modelo padrão dela, e o Codex ainda não sabe. */
  private backToDefault = false
  private readonly requests = new Map<string, Pending>()
  private readonly known = new Map<string, Known>()
  private requestCount = 0
  private lastError = ''

  override send(text: string, images: ImageAttachment[] = [], attached = ''): void {
    this.putUser(text, images)
    this.interrupting = false
    this.failed = false
    this.setBusy(true)
    this.deliver(toInput(text + attached, images))
  }

  /** Vale do próximo turno em diante. */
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
    for (const { cancel } of [...this.requests.values()]) cancel()
    const live = this.live
    if (live?.turnId) {
      this.interruptTurn(live, live.turnId)
    } else if (live?.starting) {
      live.interruptPending = true
    } else {
      // Ainda conectando: nada chegou ao Codex.
      this.disconnect()
      this.notice('info', t('Interrupted by you.'))
      this.finishTurn()
    }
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
    this.queued = 0
    this.chain = Promise.resolve()
    this.requests.clear()
    live?.server.close()
  }

  private deliver(input: UserInput[]): void {
    const generation = this.generation
    const stale = (): boolean => generation !== this.generation
    this.queued++
    this.chain = this.chain.then(async () => {
      if (stale()) return
      try {
        const live = await this.connect()
        if (!stale()) await this.submit(live, input)
      } catch (error) {
        if (stale()) return
        this.notice('error', error instanceof Error ? error.message : String(error))
      }
      if (stale()) return
      this.queued--
      this.finishIfDone()
    })
  }

  private async submit(live: Live, input: UserInput[]): Promise<void> {
    const threadId = this.sessionId!
    if (live.turnId) {
      try {
        await live.server.request('turn/steer', { threadId, input, expectedTurnId: live.turnId })
        return
      } catch {
        // O turno acabou antes; a mensagem abre outro.
      }
    }
    live.starting = true
    try {
      const chosen = this.chosenModel
      const wanted = chosen ?? (this.backToDefault ? await defaultModel(live.server, this.cwd) : undefined)
      const { turn } = await live.server.request<{ turn: { id: string } }>('turn/start', {
        threadId,
        input,
        ...APPROVAL,
        sandboxPolicy: { type: 'workspaceWrite', networkAccess: false },
        // Vale para este turno e os seguintes.
        ...(wanted && { model: wanted })
      })
      // Trocado de novo enquanto o pedido ia, o modelo é o do próximo turno.
      if (wanted && wanted !== this.model && chosen === this.chosenModel) {
        this.backToDefault = false
        this.model = wanted
        this.emit({ type: 'model', model: wanted })
      }
      if (!live.completed.has(turn.id)) live.turnId = turn.id
      if (live.interruptPending && live.turnId) this.interruptTurn(live, live.turnId)
    } finally {
      live.starting = false
      live.interruptPending = false
    }
  }

  private interruptTurn(live: Live, turnId: string): void {
    live.server.request('turn/interrupt', { threadId: this.sessionId, turnId }).catch(() => {
      // O turno já tinha acabado.
    })
    setTimeout(() => {
      if (this.live !== live || live.turnId !== turnId) return
      this.notice('info', t('Codex did not confirm the interruption, so I ended its process.'))
      this.stop()
    }, INTERRUPT_MS).unref()
  }

  private connect(): Promise<Live> {
    const live = this.live ?? this.start()
    return live.ready.then(() => live)
  }

  private start(): Live {
    if (!existsSync(this.cwd)) throw new Error(t('The folder {cwd} no longer exists.', { cwd: this.cwd }))
    const server: AppServer = startCodex(this.cwd, {
      notification: (method, params) => {
        if (this.live?.server === server) this.handle({ method, params } as Notification)
      },
      request: (id, method, params) => this.handleRequest(server, id, method, params),
      exit: (reason) => this.handleExit(server, reason)
    })
    const live: Live = {
      server,
      ready: Promise.resolve(),
      connected: false,
      completed: new Set(),
      starting: false,
      interruptPending: false
    }
    this.live = live
    live.ready = this.handshake(server).then(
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

  private async handshake(server: AppServer): Promise<void> {
    await initialize(server)
    const account = await server.request<AccountResponse>('account/read', {}, HANDSHAKE_MS)
    if (!account.account && account.requiresOpenaiAuth) throw new Error(t(LOGIN_HINT))
    await this.openThread(server)
  }

  private async openThread(server: AppServer): Promise<void> {
    const options = {
      cwd: this.cwd,
      ...APPROVAL,
      sandbox: 'workspace-write',
      model: this.chosenModel,
      developerInstructions: this.instructions?.()
    }
    let response: ThreadResponse | undefined
    if (this.sessionId) {
      try {
        response = await server.request<ThreadResponse>(
          'thread/resume',
          { threadId: this.sessionId, excludeTurns: true, ...options },
          HANDSHAKE_MS
        )
      } catch (error) {
        if (!(error instanceof Error && error.message.includes('no rollout found'))) throw error
        this.notice(
          'info',
          t('Codex no longer has the history of this thread. I started a new one: it does not remember the previous messages.')
        )
      }
    }
    response ??= await server.request<ThreadResponse>('thread/start', options, HANDSHAKE_MS)
    const { approvalPolicy, approvalsReviewer, sandbox } = response
    if (
      approvalPolicy !== APPROVAL.approvalPolicy ||
      approvalsReviewer !== APPROVAL.approvalsReviewer ||
      sandbox?.type !== 'workspaceWrite'
    ) {
      throw new Error(
        t('Codex did not agree to ask for approval for commands and writes (is there a managed configuration?). To be safe, the thread was not started.')
      )
    }
    this.sessionId = response.thread.id
    this.model = response.model
    this.emit({ type: 'model', model: response.model })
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

  private handleRequest(server: AppServer, id: RequestId, method: string, params: unknown): void {
    if (this.live?.server !== server) return server.reject(id, 'This session was closed.', -32600)
    const { turnId, itemId } = (params ?? {}) as { turnId?: string; itemId?: string }
    const promptId = `codex-${++this.requestCount}-${randomUUID()}`
    const known = this.known.get(`${turnId}:${itemId}`) ?? {}
    const ask = buildAsk(method, params, promptId, known)
    // Nunca há aprovação implícita: o que não se conhece volta como erro.
    if (!ask) return server.reject(id, `Unsupported request: ${method}`)
    if ('result' in ask) {
      server.respond(id, ask.result)
      this.notice('info', ask.notice)
      return
    }
    if (
      this.mode === 'edits' &&
      method === 'item/fileChange/requestApproval' &&
      !(params as FileChangeApprovalParams).grantRoot &&
      known.changes?.every((change) => editsInside(this.cwd, change))
    ) {
      server.respond(id, ask.respond({ type: 'allow' }))
      return
    }
    const finish = (result: () => unknown): void => {
      if (!this.pending.delete(promptId)) return
      this.requests.delete(promptId)
      this.emitPrompts()
      server.respond(id, result())
    }
    this.requests.set(promptId, { requestId: id, cancel: () => finish(() => ask.cancel) })
    this.pending.set(promptId, {
      prompt: ask.prompt,
      settle: (answer: PromptAnswer) =>
        finish(() => {
          // A recusa não leva texto no protocolo: ele entra no turno antes da resposta.
          if (answer.type === 'deny' && answer.feedback?.trim()) this.steer(answer.feedback.trim())
          return ask.respond(answer)
        })
    })
    this.emitPrompts()
  }

  private steer(feedback: string): void {
    this.putUser(feedback)
    const live = this.live
    if (!live?.turnId) return this.deliver(toInput(feedback))
    const generation = this.generation
    this.queued++
    live.server
      .request('turn/steer', {
        threadId: this.sessionId,
        input: toInput(feedback),
        expectedTurnId: live.turnId
      })
      // Não chegou ao turno atual: vai como a próxima mensagem.
      .catch(() => generation === this.generation && this.deliver(toInput(feedback)))
      .finally(() => {
        if (generation !== this.generation) return
        this.queued--
        this.finishIfDone()
      })
  }

  private finishIfDone(): void {
    if (this.queued > 0 || this.live?.turnId) return
    this.interrupting = false
    this.finishTurn()
  }

  private handle({ method, params }: Notification): void {
    const live = this.live!
    if (method === 'serverRequest/resolved') {
      for (const [promptId, request] of this.requests) {
        if (request.requestId !== params.requestId) continue
        this.requests.delete(promptId)
        if (this.pending.delete(promptId)) this.emitPrompts()
      }
      return
    }
    if (method === 'item/started' || method === 'item/fileChange/patchUpdated') {
      // Guardado também para subagentes, cujos pedidos de aprovação chegam aqui.
      this.remember(params)
    }
    if (method === 'account/rateLimits/updated') {
      for (const window of [params.rateLimits.primary, params.rateLimits.secondary]) {
        if (!window?.windowDurationMins) continue
        const limit = {
          used: window.usedPercent,
          resetsAt: window.resetsAt === null ? undefined : window.resetsAt * 1000
        }
        this.setUsage(window.windowDurationMins <= 24 * 60 ? { session: limit } : { week: limit })
      }
      return
    }
    // Daqui em diante, só a thread desta thread.
    if (params?.threadId !== this.sessionId) return
    switch (method) {
      case 'turn/started':
        live.turnId = params.turn.id
        this.lastError = ''
        this.setBusy(true)
        return
      case 'turn/completed': {
        const { id, status, error } = params.turn
        live.completed.add(id)
        if (live.turnId === id) live.turnId = undefined
        if (status === 'failed' && error && !this.interrupting) this.fail(error)
        if (status === 'interrupted') {
          this.notice('info', this.interrupting ? t('Interrupted by you.') : t('Turn interrupted.'))
        }
        this.finishIfDone()
        return
      }
      case 'error':
        if (!params.willRetry && !this.interrupting) this.fail(params.error)
        return
      case 'item/started':
      case 'item/completed':
        this.handleItem(params.turnId, params.item, method === 'item/completed')
        return
      case 'item/agentMessage/delta':
      case 'item/plan/delta': {
        const id = `${params.turnId}:${params.itemId}`
        const item = this.items.get(id)
        if (!item) this.put({ kind: 'assistant', id, text: params.delta })
        else if (item.kind === 'assistant') {
          this.items.set(id, { ...item, text: item.text + params.delta })
          this.emit({ type: 'textDelta', id, delta: params.delta })
        }
        return
      }
      case 'thread/tokenUsage/updated': {
        const { last, modelContextWindow } = params.tokenUsage
        if (modelContextWindow) {
          this.setUsage({ context: Math.min(100, (last.totalTokens / modelContextWindow) * 100) })
        }
        return
      }
      case 'item/fileChange/patchUpdated': {
        const item = this.items.get(`${params.turnId}:${params.itemId}`)
        if (item?.kind === 'tool') this.put({ ...item, input: patchInput(params.changes) })
      }
    }
  }

  private remember(params: {
    turnId: string
    item?: ThreadItem
    itemId?: string
    changes?: FileUpdateChange[]
  }): void {
    const { turnId, item } = params
    const key = `${turnId}:${item?.id ?? params.itemId}`
    if (item?.type === 'commandExecution') this.known.set(key, { command: item.command })
    else if (item?.type === 'fileChange') this.known.set(key, { changes: item.changes })
    else if (params.changes) this.known.set(key, { changes: params.changes })
  }

  private handleItem(turnId: string, item: ThreadItem, completed: boolean): void {
    const id = `${turnId}:${item.id}`
    if (item.type === 'agentMessage' || item.type === 'plan') {
      // O começo vem vazio; a versão final substitui o que chegou aos pedaços.
      if (completed || !this.items.has(id)) this.put({ kind: 'assistant', id, text: item.text })
    } else if (item.type === 'contextCompaction') {
      if (completed) this.notice('info', t('Codex summarized the context of the thread.'))
    } else {
      const tool = toolItem(id, item, completed)
      if (tool) this.put(tool)
    }
  }

  private fail({ message, codexErrorInfo, additionalDetails }: TurnError): void {
    const unauthorized =
      codexErrorInfo === 'unauthorized' ||
      (typeof codexErrorInfo === 'object' &&
        Object.values(codexErrorInfo ?? {}).some((info) => info?.httpStatusCode === 401))
    const text = [unauthorized ? t(LOGIN_HINT) : '', message, additionalDetails]
      .filter(Boolean)
      .join('\n')
    // O mesmo erro chega em `error` e em `turn/completed`.
    if (text === this.lastError) return
    this.lastError = text
    this.notice('error', text)
    // Um processo novo relê o login.
    if (unauthorized) this.stop()
  }
}

function toolItem(id: string, item: ThreadItem, completed: boolean): ChatItem | null {
  const base = { kind: 'tool' as const, id }
  const status = (failed: boolean) => (!completed ? 'running' : failed ? 'error' : 'done')
  switch (item.type) {
    case 'commandExecution':
      return {
        ...base,
        name: 'Bash',
        input: { command: item.command, cwd: item.cwd },
        status: status(item.status !== 'completed'),
        result: item.status === 'declined' ? t('Declined.') : clip(item.aggregatedOutput ?? '')
      }
    case 'fileChange':
      return {
        ...base,
        name: 'Patch',
        input: patchInput(item.changes),
        status: status(item.status !== 'completed'),
        result: item.status === 'declined' ? t('Declined.') : undefined
      }
    case 'mcpToolCall':
      return {
        ...base,
        name: `${item.server}.${item.tool}`,
        input: { arguments: item.arguments },
        status: status(item.status !== 'completed'),
        result: clip(item.error?.message ?? (item.result ? JSON.stringify(item.result) : ''))
      }
    case 'webSearch':
      return { ...base, name: 'WebSearch', input: { query: item.query }, status: status(false) }
    default:
      return null
  }
}

function clip(text: string): string {
  return text.length > MAX_RESULT_CHARS ? `${text.slice(0, MAX_RESULT_CHARS)}\n[cortado]` : text
}

type UserInput =
  | { type: 'text'; text: string; text_elements: never[] }
  | { type: 'image'; url: string }

function toInput(text: string, images: ImageAttachment[] = []): UserInput[] {
  return [
    ...images.map(({ type, data }) => ({ type: 'image' as const, url: `data:${type};base64,${data}` })),
    ...(text ? [{ type: 'text' as const, text, text_elements: [] }] : [])
  ]
}
