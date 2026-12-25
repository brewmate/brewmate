import type { Prompt, PromptAnswer, Question } from '@brewmate/contracts/types'
import type {
  CommandApprovalParams,
  CommandDecision,
  ElicitationParams,
  FileChangeApprovalParams,
  FileUpdateChange,
  PermissionsApprovalParams,
  UserInputParams
} from './protocol'
import { t, type Label } from '@brewmate/shared/i18n'

/** Um pedido do Codex: o que mostrar à pessoa e o que responder a ele. */
export type Ask =
  | {
      prompt: Prompt
      respond: (answer: PromptAnswer) => unknown
      /** Resposta quando a pessoa interrompe o turno. */
      cancel: unknown
    }
  /** Respondido sem perguntar, sempre negando. */
  | { result: unknown; notice: string }

export type Known = {
  /** Comando e arquivos de um item que já começou. */
  command?: string
  changes?: FileUpdateChange[]
}

const WHILE_OPEN: Label = 'without asking again, while this thread\'s Codex is open'

/** `null`: pedido que o app não atende. */
export function buildAsk(method: string, params: unknown, id: string, known: Known): Ask | null {
  switch (method) {
    case 'item/commandExecution/requestApproval':
      return commandAsk(params as CommandApprovalParams, id, known)
    case 'item/fileChange/requestApproval':
      return fileAsk(params as FileChangeApprovalParams, id, known)
    case 'item/permissions/requestApproval':
      return permissionsAsk(params as PermissionsApprovalParams, id)
    case 'item/tool/requestUserInput':
      return questionAsk(params as UserInputParams, id)
    case 'mcpServer/elicitation/request':
      return elicitationAsk(params as ElicitationParams, id)
    default:
      return null
  }
}

function decision(answer: PromptAnswer): CommandDecision {
  if (answer.type === 'allow') return 'accept'
  return answer.type === 'allowSession' ? 'acceptForSession' : 'decline'
}

function commandAsk(params: CommandApprovalParams, id: string, known: Known): Ask {
  const network = params.networkApprovalContext
  const command = params.command ?? known.command
  if (!command && !network) {
    return {
      result: { decision: 'decline' },
      notice: t('I denied a Codex request that did not include the command.')
    }
  }
  // Só o que o servidor listou: para um comando comum ele normalmente não oferece a sessão.
  const session = params.availableDecisions?.includes('acceptForSession') === true
  const input: Record<string, unknown> = network
    ? { host: network.host, protocol: network.protocol, ...(command ? { command } : {}) }
    : { command, cwd: params.cwd ?? undefined }
  if (params.kind === 'writeStdin') input.action = t('send input to a running process')
  if (params.additionalPermissions) input.extraPermissions = params.additionalPermissions
  return {
    prompt: {
      kind: 'approval',
      id,
      toolName: network ? 'Network' : 'Bash',
      input,
      reason: params.reason ?? undefined,
      sessionGrant: !session
        ? undefined
        : network
          ? t('access {host} over the network {scope}', { host: network.host, scope: t(WHILE_OPEN) })
          : t('repeat exactly this command, in this folder, {scope}', { scope: t(WHILE_OPEN) })
    },
    respond: (answer) => ({ decision: decision(answer) }),
    cancel: { decision: 'cancel' }
  }
}

function fileAsk(params: FileChangeApprovalParams, id: string, known: Known): Ask {
  const changes = known.changes ?? []
  if (changes.length === 0) {
    return {
      result: { decision: 'decline' },
      notice: t('I denied a Codex file change that did not show what would change.')
    }
  }
  const paths = changes.map((change) => change.path)
  const root = params.grantRoot
  return {
    prompt: {
      kind: 'approval',
      id,
      toolName: 'Patch',
      input: patchInput(changes),
      reason: params.reason ?? undefined,
      description: root
        ? t('Careful: Codex is also asking to write to any file in {root}.', { root })
        : undefined,
      sessionGrant: root
        ? undefined
        : t('new changes, with any content, to {paths}, {scope}', { paths: paths.join(', '), scope: t(WHILE_OPEN) })
    },
    respond: (answer) => ({ decision: decision(answer) }),
    cancel: { decision: 'cancel' }
  }
}

export function patchInput(changes: FileUpdateChange[]): Record<string, unknown> {
  return { file_path: changes.map((change) => change.path).join(', '), changes }
}

function permissionsAsk(params: PermissionsApprovalParams, id: string): Ask {
  const { network, fileSystem } = params.permissions
  const requested = { ...(network ? { network } : {}), ...(fileSystem ? { fileSystem } : {}) }
  const nothing = { permissions: {}, scope: 'turn' }
  return {
    prompt: {
      kind: 'approval',
      id,
      toolName: 'Permissions',
      input: { cwd: params.cwd, ...requested },
      reason: params.reason ?? undefined,
      sessionGrant: t('the permissions above, {scope}', { scope: t(WHILE_OPEN) })
    },
    respond: (answer) =>
      answer.type === 'allow' || answer.type === 'allowSession'
        ? { permissions: requested, scope: answer.type === 'allow' ? 'turn' : 'session' }
        : nothing,
    cancel: nothing
  }
}

function questionAsk(params: UserInputParams, id: string): Ask {
  const nothing = { answers: {} }
  // O app grava a thread em disco e não tem campo de senha.
  if (params.questions.some((question) => question.isSecret)) {
    return {
      result: nothing,
      notice: t('Codex asked for a secret. Brewmate does not collect secrets, so I did not answer.')
    }
  }
  const questions: Question[] = params.questions.map((question) => ({
    question: question.question,
    header: question.header,
    multiSelect: false,
    options: question.options ?? []
  }))
  return {
    prompt: { kind: 'question', id, questions },
    respond: (answer) =>
      answer.type !== 'answers'
        ? nothing
        : {
            answers: Object.fromEntries(
              params.questions.map((question) => [
                question.id,
                { answers: [answer.answers[question.question] ?? ''] }
              ])
            )
          },
    cancel: nothing
  }
}

/** Só confirmações de sim ou não; o app não monta formulários de servidores MCP. */
function elicitationAsk(params: ElicitationParams, id: string): Ask {
  const reply = (action: 'accept' | 'decline' | 'cancel') => ({
    action,
    content: action === 'accept' ? {} : null,
    _meta: null
  })
  const fields = Object.keys(params.requestedSchema?.properties ?? {})
  if (params.mode !== 'form' || fields.length > 0) {
    return {
      result: reply('decline'),
      notice: t('The MCP server "{serverName}" asked for data that Brewmate cannot collect yet.', { serverName: params.serverName })
    }
  }
  return {
    prompt: {
      kind: 'approval',
      id,
      toolName: `MCP ${params.serverName}`,
      input: { request: params.message, details: params._meta ?? undefined }
    },
    respond: (answer) => reply(answer.type === 'allow' ? 'accept' : 'decline'),
    cancel: reply('cancel')
  }
}
