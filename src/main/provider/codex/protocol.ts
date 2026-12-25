/**
 * O pedaço do protocolo do `codex app-server` que o app usa, escrito à mão a partir de
 * `codex app-server generate-ts --experimental` (codex-cli 0.180.0).
 */

export type RequestId = string | number

export type FileUpdateChange = {
  path: string
  kind: { type: 'add' } | { type: 'delete' } | { type: 'update'; move_path: string | null }
  /** Diff unificado em `update`; o conteúdo inteiro do arquivo em `add` e `delete`. */
  diff: string
}

type ItemStatus = 'inProgress' | 'completed' | 'failed' | 'declined'

export type ThreadItem =
  | { type: 'agentMessage'; id: string; text: string }
  | { type: 'plan'; id: string; text: string }
  | {
      type: 'commandExecution'
      id: string
      command: string
      cwd: string
      status: ItemStatus
      aggregatedOutput: string | null
      exitCode: number | null
    }
  | { type: 'fileChange'; id: string; changes: FileUpdateChange[]; status: ItemStatus }
  | {
      type: 'mcpToolCall'
      id: string
      server: string
      tool: string
      status: ItemStatus
      arguments: unknown
      result: unknown
      error: { message: string } | null
    }
  | { type: 'webSearch'; id: string; query: string }
  | { type: 'contextCompaction'; id: string }

export type TurnError = {
  message: string
  codexErrorInfo: string | Record<string, { httpStatusCode?: number | null }> | null
  additionalDetails: string | null
}

export type Turn = {
  id: string
  status: 'completed' | 'interrupted' | 'failed' | 'inProgress'
  error: TurnError | null
}

type RateLimitWindow = { usedPercent: number; windowDurationMins: number | null; resetsAt: number | null }

export type RateLimits = { primary: RateLimitWindow | null; secondary: RateLimitWindow | null }

export type Notification =
  | { method: 'account/rateLimits/updated'; params: { rateLimits: RateLimits } }
  | {
      method: 'thread/tokenUsage/updated'
      params: {
        threadId: string
        tokenUsage: { last: { totalTokens: number }; modelContextWindow: number | null }
      }
    }
  | { method: 'turn/started' | 'turn/completed'; params: { threadId: string; turn: Turn } }
  | {
      method: 'item/started' | 'item/completed'
      params: { threadId: string; turnId: string; item: ThreadItem }
    }
  | {
      method: 'item/agentMessage/delta' | 'item/plan/delta'
      params: { threadId: string; turnId: string; itemId: string; delta: string }
    }
  | {
      method: 'item/fileChange/patchUpdated'
      params: { threadId: string; turnId: string; itemId: string; changes: FileUpdateChange[] }
    }
  | {
      method: 'error'
      params: { threadId: string; turnId: string; error: TurnError; willRetry: boolean }
    }
  | { method: 'serverRequest/resolved'; params: { threadId: string; requestId: RequestId } }

/** O que `thread/start` e `thread/resume` devolvem e o app confere. */
export type ThreadResponse = {
  thread: { id: string }
  model: string
  approvalPolicy: unknown
  approvalsReviewer: string
  sandbox: { type: string }
}

export type AccountResponse = { account: { type: string } | null; requiresOpenaiAuth: boolean }

/** O que o app usa de cada modelo de `model/list`. */
export type ListedModel = { model: string; displayName: string; description: string; hidden: boolean; isDefault: boolean }
export type ModelListResponse = { data: ListedModel[]; nextCursor: string | null }
export type ConfigResponse = { config: { model: string | null } }

export type CommandDecision = 'accept' | 'acceptForSession' | 'decline' | 'cancel'

export type CommandApprovalParams = {
  threadId: string
  turnId: string
  itemId: string
  kind?: 'command' | 'humanCommand' | 'writeStdin'
  reason?: string | null
  command?: string | null
  cwd?: string | null
  networkApprovalContext?: { host: string; protocol: string } | null
  additionalPermissions?: unknown
  /** Só chega com `experimentalApi`. */
  availableDecisions?: unknown[] | null
}

export type FileChangeApprovalParams = {
  threadId: string
  turnId: string
  itemId: string
  reason?: string | null
  grantRoot?: string | null
}

export type PermissionsApprovalParams = {
  threadId: string
  turnId: string
  itemId: string
  cwd: string
  reason: string | null
  permissions: { network: unknown; fileSystem: unknown }
}

export type UserInputParams = {
  threadId: string
  turnId: string
  itemId: string
  questions: {
    id: string
    header: string
    question: string
    isSecret: boolean
    options: { label: string; description: string }[] | null
  }[]
}

export type ElicitationParams = {
  threadId: string
  serverName: string
  mode: string
  message: string
  requestedSchema?: { properties?: Record<string, unknown> }
  _meta: unknown
}
