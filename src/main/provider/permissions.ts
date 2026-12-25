// Adaptado do T3 Code (MIT, ver THIRD_PARTY_NOTICES.md).
import type { CanUseTool, PermissionResult, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk'
import type { Prompt, PromptAnswer, Question } from '@brewmate/contracts/types'
import { t } from '@brewmate/shared/i18n'

type Options = Parameters<CanUseTool>[2]

/** Só o que o Claude Code sugeriu, e só até a sessão acabar: nada é gravado em disco. */
export function sessionUpdates(options: Options): PermissionUpdate[] {
  if (options.suppressAlwaysAllowRule || options.autoModeUnchecked) return []
  if ('requiresUserInteraction' in options && options.requiresUserInteraction) return []
  return (options.suggestions ?? []).map((update) => ({ ...update, destination: 'session' }))
}

function describeUpdate(update: PermissionUpdate): string {
  switch (update.type) {
    case 'addRules':
    case 'replaceRules':
    case 'removeRules':
      return update.rules
        .map((rule) => (rule.ruleContent ? `${rule.toolName}(${rule.ruleContent})` : rule.toolName))
        .join(', ')
    case 'setMode':
      // Este modo do Claude Code também libera comandos de arquivo no Bash, não só edições.
      return update.mode === 'acceptEdits'
        ? t('edit files and run mkdir, touch, mv, cp and rm in the project')
        : t('{mode} mode', { mode: update.mode })
    case 'addDirectories':
    case 'removeDirectories':
      return t('access to {folders}', { folders: update.directories.join(', ') })
  }
}

function parseQuestions(input: Record<string, unknown>): Question[] {
  if (!Array.isArray(input.questions)) return []
  return input.questions.flatMap((raw: Partial<Question> | null) =>
    typeof raw?.question === 'string'
      ? [
          {
            question: raw.question,
            header: raw.header ?? '',
            multiSelect: raw.multiSelect === true,
            options: (raw.options ?? []).map((option) => ({
              label: String(option.label),
              description: option.description ?? ''
            }))
          }
        ]
      : []
  )
}

export function buildPrompt(
  toolName: string,
  input: Record<string, unknown>,
  options: Options
): Prompt {
  const id = options.toolUseID
  if (toolName === 'AskUserQuestion') {
    const questions = parseQuestions(input)
    if (questions.length > 0) return { kind: 'question', id, questions }
  }
  const grant = sessionUpdates(options).map(describeUpdate).filter(Boolean).join('; ')
  return {
    kind: 'approval',
    id,
    toolName,
    input,
    title: options.title,
    description: options.description,
    reason: options.decisionReason,
    sessionGrant: grant || undefined
  }
}

export function toPermissionResult(
  answer: PromptAnswer,
  input: Record<string, unknown>,
  options: Options
): PermissionResult {
  const toolUseID = options.toolUseID
  switch (answer.type) {
    case 'allow':
      return { behavior: 'allow', toolUseID, decisionClassification: 'user_temporary' }
    case 'allowSession':
      return {
        behavior: 'allow',
        toolUseID,
        updatedPermissions: sessionUpdates(options),
        decisionClassification: 'user_permanent'
      }
    case 'answers':
      return { behavior: 'allow', toolUseID, updatedInput: { ...input, answers: answer.answers } }
    case 'deny': {
      const feedback = answer.feedback?.trim()
      return {
        behavior: 'deny',
        toolUseID,
        message: feedback
          ? `The user declined this tool call and said:\n${feedback}`
          : 'User declined tool execution.',
        decisionClassification: 'user_reject'
      }
    }
  }
}
