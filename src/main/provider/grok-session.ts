import { AcpSession, type Live, type ShownTool } from './acp-session'
import { fullCall, type Ask } from './acp/ask'
import { HANDSHAKE_MS, initialize } from './acp/initialize'
import type { PermissionParams, SessionResponse, ToolCall } from './acp/protocol'
import { RpcError, type AppServer } from './codex/app-server'
import { editsInside } from './codex/edits'
import { claudeDefault } from './grok/claude-settings'
import { startGrok } from './grok/connect'
import { buildAsk } from './grok/requests'
import { describeTool, toolFailed, toolResult } from './grok/tools'
import { PROVIDER_NAME } from '../../shared/types'
import { t } from '../../shared/i18n'

const NOT_FOUND = -32002

// Mandado em toda sessão para não valer o padrão da configuração da pessoa: ela decide cada
// comando que não seja só de leitura e cada escrita em arquivo.
const ASK_FIRST = { yoloMode: false, autoMode: false }

export class GrokSession extends AcpSession {
  protected override readonly agent = PROVIDER_NAME.grok

  protected override launch(handlers: ConstructorParameters<typeof AppServer>[3]): AppServer {
    this.checkClaudeSettings()
    return startGrok(this.cwd, handlers)
  }

  protected override loginHint(): string {
    return t('You are not signed in to Grok. Run `grok login` in the Terminal and send the message again.')
  }

  protected override async handshake(live: Live): Promise<void> {
    const { server } = live
    const { authMethods = [], _meta } = await initialize(server)
    // Os outros métodos abrem um login interativo.
    const method = authMethods.find(({ id }) => id === 'cached_token' || id === 'xai.api_key')
    if (!method) throw new Error(this.loginHint())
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

  protected override sendModel(live: Live, modelId: string): Promise<unknown> {
    return live.server.request('session/set_model', { sessionId: this.sessionId, modelId }, HANDSHAKE_MS)
  }

  protected override buildAsk(method: string, params: unknown, id: string, known?: ToolCall): Ask | null {
    return buildAsk(this.cwd, method, params, id, known)
  }

  protected override describe(call: ToolCall): ShownTool {
    return describeTool(this.cwd, call)
  }

  protected override resultOf(call: ToolCall): string {
    return toolResult(call)
  }

  protected override hasFailed(call: ToolCall): boolean {
    return toolFailed(call)
  }

  /** Uma edição de arquivo do projeto, que nenhum hook da pessoa mandou perguntar. */
  protected override allows(params: PermissionParams, known: ToolCall | undefined): boolean {
    if (this.mode !== 'edits' || params._meta?.hookAsk) return false
    const { name, input } = describeTool(this.cwd, fullCall(params, known))
    if (name !== 'Edit' && name !== 'Write') return false
    return editsInside(this.cwd, { path: String(input.file_path), kind: { type: 'update', move_path: null }, diff: '' })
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
}

function isMissing(error: unknown): boolean {
  if (!(error instanceof RpcError)) return false
  return error.code === NOT_FOUND || (error.data as { code?: unknown } | undefined)?.code === 'FS_NOT_FOUND'
}
