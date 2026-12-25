// Os textos de uma revisão: o pedido a quem revisa e a volta a quem escreveu.
import { isAbsolute, relative } from 'node:path'
import type { Changes } from '../../shared/changes'
import { editedFiles } from '../../shared/edits'
import { PROVIDER_NAME, type ChatItem, type Provider } from '../../shared/types'
import { findCodex } from './codex/find-codex'
import { agentEnv } from './env'

const MAX_REQUEST_CHARS = 6000
const MAX_FILES = 60

/** O outro agente; sem o Codex instalado, um novo do mesmo tipo, que não viu a thread. */
export function reviewerFor(author: Provider): Provider {
  if (author === 'codex' || author === 'grok') return 'claude'
  return findCodex(agentEnv()) ? 'codex' : author
}

type Work = {
  dir: string
  /** Numa worktree, tudo o que mudou é desta thread. */
  isolated: boolean
  changes: Changes
  items: ChatItem[]
}

const list = (paths: string[]): string => {
  const shown = paths.slice(0, MAX_FILES).map((path) => `- ${path}`)
  if (paths.length > MAX_FILES) shown.push(`- e mais ${paths.length - MAX_FILES}`)
  return shown.join('\n')
}

/** Só o que a pessoa pediu: a explicação de quem escreveu puxaria a revisão para o lado dela. */
function requests(items: ChatItem[]): string {
  const text = items.flatMap((item) => (item.kind === 'user' && item.text ? [item.text] : [])).join('\n\n')
  if (text.length <= MAX_REQUEST_CHARS) return text
  // O começo diz o objetivo e o fim, os últimos ajustes.
  const half = MAX_REQUEST_CHARS / 2
  return `${text.slice(0, half)}\n[…]\n${text.slice(-half)}`
}

/** O pedido de revisão; `null` quando não há nada para revisar. */
export function reviewRequest({ dir, isolated, changes, items }: Work): string | null {
  const files = changes.state === 'ok' ? changes.files : []
  const edited = editedFiles(items).map((path) => (isAbsolute(path) ? relative(dir, path) : path))
  if (files.length === 0 && edited.length === 0) return null

  const where: string[] = []
  if (files.length > 0) {
    where.push(`Arquivos que mudaram (o diff vai anexado):\n${list(files.map(({ path }) => path))}`)
  }
  if (!isolated && edited.length > 0) {
    where.push(`Arquivos que o agente editou:\n${list(edited)}`)
    if (files.length > 0) where.push('Outras mudanças na pasta podem não ser desta tarefa.')
  }

  return [
    'Revise o trabalho que outro agente fez nesta pasta. Só leia: não altere nenhum arquivo.',
    `O que foi pedido a ele:\n<pedido>\n${requests(items)}\n</pedido>`,
    ...where,
    'Procure o que quebra de verdade: erros, casos esquecidos, falhas de segurança e o que foi ' +
      'pedido e não foi feito. Confirme cada ponto no código antes de citar. Deixe de fora gosto e estilo.',
    'Para ler mais, use as ferramentas de leitura e busca ou um comando simples por vez: comandos ' +
      'compostos param à espera de aprovação.',
    'Responda em português. A primeira linha é o veredito: "Pode seguir" ou "Precisa de ajustes", ' +
      'com o motivo em poucas palavras. Depois, do mais grave ao menos grave, cada problema com ' +
      'arquivo:linha, o que acontece e como corrigir. Se não achar nada, diga só isso.'
  ].join('\n\n')
}

/** A revisão, entregue a quem fez o trabalho. */
export function reviewFeedback(reviewer: Provider, review: string): string {
  return [
    `Outro agente (${PROVIDER_NAME[reviewer]}) revisou o seu trabalho. Confira cada ponto no código antes de ` +
      'mudar algo: corrija o que procede e diga com o que você não concorda, e por quê.',
    `<revisao>\n${review}\n</revisao>`
  ].join('\n\n')
}
