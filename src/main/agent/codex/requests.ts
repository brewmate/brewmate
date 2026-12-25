import type { Prompt, PromptAnswer, Question } from '../../../shared/types'
import type {
  CommandApprovalParams,
  CommandDecision,
  ElicitationParams,
  FileChangeApprovalParams,
  FileUpdateChange,
  PermissionsApprovalParams,
  UserInputParams
} from './protocol'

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

const WHILE_OPEN = 'sem perguntar de novo, enquanto o Codex desta thread estiver aberto'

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
      notice: 'Neguei um pedido do Codex que não informava o comando.'
    }
  }
  // Só o que o servidor listou: para um comando comum ele normalmente não oferece a sessão.
  const session = params.availableDecisions?.includes('acceptForSession') === true
  const input: Record<string, unknown> = network
    ? { host: network.host, protocol: network.protocol, ...(command ? { command } : {}) }
    : { command, cwd: params.cwd ?? undefined }
  if (params.kind === 'writeStdin') input.tipo = 'enviar entrada a um processo em execução'
  if (params.additionalPermissions) input.permissoesExtras = params.additionalPermissions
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
          ? `acessar ${network.host} pela rede ${WHILE_OPEN}`
          : `repetir exatamente este comando, nesta pasta, ${WHILE_OPEN}`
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
      notice: 'Neguei uma alteração de arquivos do Codex que não mostrava o que mudaria.'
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
        ? `Atenção: o Codex também está pedindo para escrever em qualquer arquivo de ${root}.`
        : undefined,
      sessionGrant: root
        ? undefined
        : `novas alterações, com qualquer conteúdo, em ${paths.join(', ')}, ${WHILE_OPEN}`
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
      sessionGrant: `as permissões acima, ${WHILE_OPEN}`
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
      notice: 'O Codex pediu um dado secreto. O Brewmate não coleta segredos, então não respondi.'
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
      notice: `O servidor MCP "${params.serverName}" pediu dados que o Brewmate ainda não sabe coletar.`
    }
  }
  return {
    prompt: {
      kind: 'approval',
      id,
      toolName: `MCP ${params.serverName}`,
      input: { pedido: params.message, detalhes: params._meta ?? undefined }
    },
    respond: (answer) => reply(answer.type === 'allow' ? 'accept' : 'decline'),
    cancel: reply('cancel')
  }
}
