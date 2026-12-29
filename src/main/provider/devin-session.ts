import { AcpSession, type Live, type ShownTool } from './acp-session'
import { fullCall, type Ask } from './acp/ask'
import { HANDSHAKE_MS, initialize } from './acp/initialize'
import type { ConfigOption, PermissionParams, SessionNotification, SessionResponse, ToolCall } from './acp/protocol'
import { RpcError, type AppServer } from './codex/app-server'
import { option, startDevin } from './devin/connect'
import { permissionAsk } from './devin/requests'
import { describeTool } from './devin/tools'
import { loginCommand } from './find-cli'
import { PROVIDER_NAME, type Mode } from '../../shared/types'
import { t } from '../../shared/i18n'

const NOT_FOUND = -32016
/** O modo do Devin para cada um do app. O "Ask" dele só lê: serve à revisão, não a quem quer aprovar edições. */
const DEVIN_MODE: Partial<Record<Mode, string>> = { edits: 'accept-edits', auto: 'smart' }
const READ_ONLY = 'ask'

export class DevinSession extends AcpSession {
  protected override readonly agent = PROVIDER_NAME.devin
  /** As instruções que faltam mandar: o protocolo do Devin não tem um lugar para elas. */
  private rules = ''

  protected override launch(handlers: ConstructorParameters<typeof AppServer>[3]): AppServer {
    return startDevin(this.cwd, handlers)
  }

  protected override loginHint(): string {
    return t('You are not signed in to Devin. Run `{command}` in the Terminal and send the message again.', {
      command: loginCommand('devin')
    })
  }

  private get wantedMode(): string {
    return this.readOnly ? READ_ONLY : (DEVIN_MODE[this.mode] ?? 'accept-edits')
  }

  protected override async handshake(live: Live): Promise<void> {
    await initialize(live.server)
    const session = await this.openSession(live.server)
    const model = option(session.configOptions, 'model')?.currentValue || undefined
    live.models = { currentModelId: model }
    this.model = model
    if (model) this.emit({ type: 'model', model })
    await this.applyMode(live)
    this.rules = this.instructions?.() ?? ''
  }

  private async openSession(server: AppServer): Promise<SessionResponse> {
    const options = { cwd: this.cwd, mcpServers: [] }
    if (this.sessionId) {
      try {
        return await server.request<SessionResponse>('session/load', { sessionId: this.sessionId, ...options }, HANDSHAKE_MS)
      } catch (error) {
        if (!(error instanceof RpcError && error.code === NOT_FOUND)) throw error
        this.notice(
          'info',
          t('Devin no longer has the history of this thread. I started a new one: it does not remember the previous messages.')
        )
      }
    }
    const session = await server.request<SessionResponse>('session/new', options, HANDSHAKE_MS)
    if (!session.sessionId) throw new Error(t('Devin did not open the session.'))
    this.sessionId = session.sessionId
    return session
  }

  private async setOption(live: Live, configId: string, value: string): Promise<ConfigOption | undefined> {
    const { configOptions } = await live.server.request<SessionResponse>(
      'session/set_config_option',
      { sessionId: this.sessionId, configId, value },
      HANDSHAKE_MS
    )
    return option(configOptions, configId)
  }

  /** Um modo que ele não tem é ignorado sem erro, então a resposta é conferida. */
  private async applyMode(live: Live): Promise<void> {
    const wanted = this.wantedMode
    const mode = await this.setOption(live, 'mode', wanted)
    if (wanted === this.wantedMode && mode?.currentValue !== wanted) {
      throw new Error(t('Devin did not accept this permission mode. Your organization may have turned it off. Choose another one and send the message again.'))
    }
  }

  override setMode(mode: Mode): void {
    super.setMode(mode)
    this.enforceMode()
  }

  /** Num turno em andamento, sem o modo pedido ele poderia fazer mais do que a pessoa liberou. */
  private enforceMode(): void {
    const { live } = this
    // Durante a conexão, o modo vai no fim dela.
    if (!live?.connected) return
    this.applyMode(live).catch((error: Error) => {
      if (this.live !== live) return
      this.notice('error', error.message)
      this.stop()
    })
  }

  protected override async sendModel(live: Live, model: string): Promise<void> {
    const chosen = await this.setOption(live, 'model', model)
    if (chosen?.currentValue !== model) throw new Error(t('Devin did not accept the model {model}. Choose another one.', { model }))
  }

  protected override preamble(): string {
    const { rules } = this
    this.rules = ''
    return rules
  }

  protected override deliverFeedback(text: string): void {
    this.queue.push([{ type: 'text', text }])
  }

  protected override handleOwn(live: Live, { update }: SessionNotification): boolean {
    // O texto de um subagente não é a resposta a esta thread.
    const parent = update._meta?.['cognition.ai/subagent_context'] as { parentAgentId?: string } | undefined
    if (parent?.parentAgentId && parent.parentAgentId !== 'root') return true
    if (update.sessionUpdate === 'usage_update') {
      if (update.used && update.size) this.setUsage({ context: Math.min(100, (update.used / update.size) * 100) })
      return true
    }
    // Um comando dele, como `/bypass`, trocaria o modo sem a tela mostrar.
    if (update.sessionUpdate === 'current_mode_update') {
      if (this.live === live && update.currentModeId !== this.wantedMode) this.enforceMode()
      return true
    }
    // Não interrompem o texto que está chegando.
    return !['agent_message_chunk', 'agent_thought_chunk', 'user_message_chunk', 'tool_call', 'tool_call_update'].includes(update.sessionUpdate)
  }

  protected override buildAsk(method: string, params: unknown, id: string, known?: ToolCall): Ask | null {
    if (method !== 'session/request_permission') return null
    const request = params as PermissionParams
    return permissionAsk(request, this.describe(fullCall(request, known)), id)
  }

  protected override describe(call: ToolCall): ShownTool {
    return describeTool(this.cwd, call)
  }

  protected override resultOf({ content }: ToolCall): string {
    return (content ?? []).flatMap((part) => (part.content?.text ? [part.content.text] : [])).join('\n')
  }

  protected override hasFailed({ status }: ToolCall): boolean {
    return status === 'failed'
  }

  /** Ele escreve um diário na saída de erro; só o que não é diário explica a queda. */
  protected override errorOutput(stderr: string): string {
    return stderr
      .split('\n')
      .filter((line) => !/^\S*\d{2}:\d{2}:\S+Z\s+(TRACE|DEBUG|INFO|WARN)\b/.test(line))
      .join('\n')
      .trim()
  }
}
