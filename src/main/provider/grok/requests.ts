import type { Prompt, PromptAnswer } from '@brewmate/contracts/types'
import type { PermissionParams, PlanParams, QuestionParams, ToolCall } from './protocol'
import { describeTool } from './tools'
import { t } from '@brewmate/shared/i18n'

/** Um pedido do Grok: o que mostrar à pessoa e o que responder a ele. */
export type Ask =
  | {
      prompt: Prompt
      respond: (answer: PromptAnswer) => unknown
      /** Resposta quando a pessoa interrompe o turno. */
      cancel: unknown
    }
  /** Respondido sem perguntar, sempre negando. */
  | { result: unknown; notice: string }

/** Só na memória do Grok. As outras opções "sempre" ele grava em disco, então o app não as oferece. */
const EDITS_IN_SESSION = 'allow-edits-session'

/** `null`: pedido que o app não atende. */
export function buildAsk(cwd: string, method: string, params: unknown, id: string, known?: ToolCall): Ask | null {
  switch (method) {
    case 'session/request_permission':
      return permissionAsk(cwd, params as PermissionParams, id, known)
    case 'x.ai/ask_user_question':
      return questionAsk(params as QuestionParams, id)
    case 'x.ai/exit_plan_mode':
      return planAsk(params as PlanParams, id)
    default:
      return null
  }
}

/** O pedido junto com o que já se sabia da ferramenta. */
export const fullCall = ({ toolCall }: PermissionParams, known?: ToolCall): ToolCall => ({
  ...known,
  ...toolCall,
  rawInput: toolCall.rawInput ?? known?.rawInput
})

function permissionAsk(cwd: string, params: PermissionParams, id: string, known?: ToolCall): Ask {
  const cancel = { outcome: { outcome: 'cancelled' } }
  const call = fullCall(params, known)
  const option = (optionId: string) => params.options.find((option) => option.optionId === optionId)
  const select = (optionId: string, _meta?: object) => ({
    outcome: { outcome: 'selected', optionId },
    ...(_meta && { _meta })
  })
  const reject = option('reject-once')
  const { name, input } = describeTool(cwd, call)
  if (!option('allow-once') || Object.keys(input).length === 0) {
    return {
      result: reject ? select(reject.optionId) : cancel,
      notice: t('I denied a Grok request that did not say what it was going to do.')
    }
  }
  const hook = params._meta?.hookAsk
  const session = option(EDITS_IN_SESSION)
  return {
    prompt: {
      kind: 'approval',
      id,
      toolName: name,
      input,
      reason: hook ? [t('Requested by the hook {hook}', { hook: hook.hookName ?? '' }).trim(), hook.reason].filter(Boolean).join(': ') : undefined,
      sessionGrant: session
        ? t('all file edits, in any folder, without asking again, while this thread\'s Grok is open')
        : undefined
    },
    respond: (answer) => {
      if (answer.type === 'allow') return select('allow-once')
      if (answer.type === 'allowSession' && session) return select(session.optionId)
      if (!reject) return cancel
      const feedback = answer.type === 'deny' ? answer.feedback?.trim() : ''
      return select(reject.optionId, feedback ? { followup_message: feedback } : undefined)
    },
    cancel
  }
}

function questionAsk(params: QuestionParams, id: string): Ask {
  const cancel = { outcome: 'cancelled' }
  return {
    prompt: {
      kind: 'question',
      id,
      questions: params.questions.map(({ question, options, multiSelect }) => ({
        question,
        header: '',
        multiSelect: multiSelect === true,
        options: (options ?? []).map(({ label, description }) => ({ label, description: description ?? '' }))
      }))
    },
    respond: (answer) =>
      answer.type !== 'answers'
        ? cancel
        : {
            outcome: 'accepted',
            answers: Object.fromEntries(
              Object.entries(answer.answers).map(([question, reply]) => [question, [reply]])
            )
          },
    cancel
  }
}

function planAsk({ planContent }: PlanParams, id: string): Ask {
  const cancel = { outcome: 'cancelled' }
  if (!planContent?.trim()) return { result: cancel, notice: t('I denied a Grok plan that came empty.') }
  return {
    prompt: { kind: 'approval', id, toolName: 'ExitPlanMode', input: { plan: planContent } },
    respond: (answer) => {
      if (answer.type === 'allow') return { outcome: 'approved' }
      const feedback = answer.type === 'deny' ? answer.feedback?.trim() : ''
      return feedback ? { ...cancel, feedback } : cancel
    },
    cancel
  }
}
