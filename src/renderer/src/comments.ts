export type LineComment = {
  conversation: string
  path: string
  line: number
  /** Num trecho removido, a linha é a do arquivo antigo. */
  removed: boolean
  code: string
  text: string
}

/** A mensagem que leva os comentários ao agente. */
export function formatComments(comments: LineComment[]): string {
  const parts = comments.map(
    ({ path, line, removed, code, text }) =>
      `${path}:${line}${removed ? ' (linha removida)' : ''}\n> ${code.trim()}\n${text}`
  )
  return `Comentários sobre as mudanças:\n\n${parts.join('\n\n')}`
}
