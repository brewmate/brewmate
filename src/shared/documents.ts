import { editedFiles } from './edits'
import type { ChatItem, Prompt } from './types'

/** O que o painel lateral mostra. */
export type Document = { id: string; title: string } & ({ kind: 'plan'; text: string } | { kind: 'markdown' | 'code'; path: string })

export const isMarkdown = (path: string): boolean => /\.(?:md|mdx|markdown)$/i.test(path)

/** O plano dentro do pedido ou da ferramenta que o propôs. */
export function planOf(name: string, input: Record<string, unknown>): string | undefined {
  return name === 'ExitPlanMode' && typeof input.plan === 'string' && input.plan.trim() ? input.plan : undefined
}

/** O plano que espera a resposta da pessoa. */
export const planPrompt = (prompts: Prompt[]) =>
  prompts.find((prompt) => prompt.kind === 'approval' && planOf(prompt.toolName, prompt.input) !== undefined)

/** O primeiro título do texto, sem as marcas do Markdown. */
export const headingOf = (text: string): string | undefined =>
  /^#{1,6}[ \t]+(.+?)[ \t#]*$/m.exec(text)?.[1]?.replace(/[*_`]/g, '')

const plan = (id: string, text: string): Document => ({ id, kind: 'plan', text, title: headingOf(text) ?? '' })

/** Um arquivo da pasta, pelo caminho relativo a ela. */
export const fileDocument = (path: string): Document => ({ id: path, kind: isMarkdown(path) ? 'markdown' : 'code', path, title: path.split('/').at(-1)! })

/** Os planos e os arquivos que a thread escreveu na pasta, do mais antigo ao mais novo. */
export function documentsOf(items: ChatItem[], prompts: Prompt[], relative: (path: string) => string): Document[] {
  const found = new Map<string, Document>()
  // O escrito por último vai para o fim, mesmo que já estivesse na lista.
  const add = (document: Document) => {
    found.delete(document.id)
    found.set(document.id, document)
  }
  for (const item of items) {
    if (item.kind !== 'tool') continue
    const text = planOf(item.name, item.input)
    if (text) add(plan(item.id, text))
    for (const path of editedFiles([item]).map(relative)) {
      // O que ficou absoluto está fora da pasta.
      if (!path.startsWith('/')) add(fileDocument(path))
    }
  }
  const waiting = planPrompt(prompts)
  const text = waiting?.kind === 'approval' && planOf(waiting.toolName, waiting.input)
  // O mesmo plano pode já estar na lista, pela ferramenta.
  if (waiting && text && ![...found.values()].some((other) => other.kind === 'plan' && other.text === text)) add(plan(waiting.id, text))
  return [...found.values()]
}
