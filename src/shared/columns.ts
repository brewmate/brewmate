/** Uma coluna criada pela pessoa: um chat solto nela chama o bot, com esta missão. Só o quadro do projeto dela a tem. */
export type BoardColumn = {
  id: string
  cwd: string
  name: string
  botId: string
  mission: string
}

/** `after` é a coluna criada do mesmo projeto que vem antes dela; vazio, ela é a primeira. Ausente, ela não muda de lugar. */
export type ColumnInput = Omit<BoardColumn, 'id'> & { id?: string; after?: string }

/**
 * Se mudar da coluna `from` para a `to` chama o bot. Só para a frente: voltar é arrumar o quadro, e não
 * pedir o trabalho de novo. Fora das colunas criadas, um chat aberto está antes delas, e um concluído, depois.
 */
export function callsBot(columns: BoardColumn[], from: string | undefined, to: string, archived: boolean): boolean {
  const at = (id: string | undefined) => columns.findIndex((column) => column.id === id)
  return !archived && at(to) > at(from)
}
