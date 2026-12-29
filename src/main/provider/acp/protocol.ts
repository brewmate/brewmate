/**
 * O pedaço do Agent Client Protocol (ACP) que o app usa com `grok agent stdio` e `devin acp`, escrito à mão a
 * partir do código aberto em github.com/xai-org/grok-build. Tudo é opcional onde o Grok pode omitir.
 */

export type TextBlock = { type: 'text'; text: string }
export type ImageBlock = { type: 'image'; mimeType: string; data: string }
export type PromptBlock = TextBlock | ImageBlock

export type ModelInfo = {
  modelId: string
  name?: string
  description?: string | null
  _meta?: { totalContextTokens?: number } | null
}
export type ModelState = { currentModelId?: string; availableModels?: ModelInfo[] }

export type InitializeResponse = {
  /** Na ordem de preferência do próprio Grok. */
  authMethods?: { id: string }[]
  _meta?: { modelState?: ModelState } | null
}

export type ConfigChoice = { value: string; name: string; description?: string | null }
/** Um ajuste da sessão, como o modo ou o modelo. */
export type ConfigOption = {
  id: string
  currentValue?: string
  options?: (ConfigChoice | { group: string; name: string; options: ConfigChoice[] })[]
}

export type SessionResponse = { sessionId?: string; models?: ModelState | null; configOptions?: ConfigOption[] | null }

export type PromptResponse = {
  stopReason: 'end_turn' | 'cancelled' | 'max_tokens' | 'max_turn_requests' | 'refusal' | (string & {})
}

export type ToolStatus = 'pending' | 'in_progress' | 'completed' | 'failed'

/** Uma chamada de ferramenta; as atualizações trazem só o que mudou. */
export type ToolCall = {
  toolCallId: string
  title?: string | null
  kind?: string | null
  status?: ToolStatus | null
  /** Com `variant`, os argumentos já interpretados; sem ele, os que o modelo escreveu. */
  rawInput?: Record<string, unknown> | null
  rawOutput?: Record<string, unknown> | null
  /** Um `diff` traz o arquivo e o antes e depois; `oldText` falta num arquivo novo. */
  content?:
    | { type: string; content?: { type: string; text?: string }; path?: string; oldText?: string | null; newText?: string }[]
    | null
  locations?: { path: string }[] | null
}

export type SessionUpdate = { _meta?: Record<string, unknown> | null } & (
  | { sessionUpdate: 'agent_message_chunk'; content?: { type: string; text?: string } }
  | ({ sessionUpdate: 'tool_call' | 'tool_call_update' } & ToolCall)
  | { sessionUpdate: 'agent_thought_chunk' | 'user_message_chunk' }
  | { sessionUpdate: 'usage_update'; used?: number; size?: number }
  | { sessionUpdate: 'current_mode_update'; currentModeId?: string }
)

export type SessionNotification = {
  sessionId: string
  update: SessionUpdate
  _meta?: { totalTokens?: number } | null
}

export type PermissionOption = { optionId: string; name: string; kind: string }

export type PermissionParams = {
  toolCall: ToolCall
  options: PermissionOption[]
  /** `hookAsk`: um hook da pessoa exigiu a pergunta. */
  _meta?: { hookAsk?: { hookName?: string; reason?: string } } | null
}

export type QuestionParams = {
  questions: {
    question: string
    options?: { label: string; description?: string }[]
    multiSelect?: boolean | null
  }[]
}

export type PlanParams = { planContent?: string | null }
