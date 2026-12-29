import type { Prompt, PromptAnswer } from '../../../shared/types'
import type { PermissionParams, ToolCall } from './protocol'

/** Um pedido do agente: o que mostrar à pessoa e o que responder a ele. */
export type Ask =
  | {
      prompt: Prompt
      respond: (answer: PromptAnswer) => unknown
      /** Resposta quando a pessoa interrompe o turno. */
      cancel: unknown
    }
  /** Respondido sem perguntar, sempre negando. */
  | { result: unknown; notice: string }

/** O pedido junto com o que já se sabia da ferramenta. */
export const fullCall = ({ toolCall }: PermissionParams, known?: ToolCall): ToolCall => ({
  ...known,
  ...toolCall,
  rawInput: toolCall.rawInput ?? known?.rawInput
})
