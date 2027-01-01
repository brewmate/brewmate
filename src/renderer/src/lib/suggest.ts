import type { SlashCommand } from '../../../shared/types'
import { citation, matchTargets, type Target } from './targets'

const MAX_RESULTS = 8

/** O pedaço que a pessoa está digitando: `@arquivo` em qualquer lugar ou `/comando` no começo. */
export type Token = { kind: 'file' | 'command'; start: number; query: string }

export function tokenAt(text: string, caret: number): Token | null {
  const before = text.slice(0, caret)
  const command = /^\/(\S*)$/.exec(before)
  if (command) return { kind: 'command', start: 0, query: command[1]! }
  const file = /(?:^|\s)@([^\s"]*)$/.exec(before)
  return file ? { kind: 'file', start: caret - file[1]!.length - 1, query: file[1]! } : null
}

export type Suggestion = {
  value: string
  label: string
  detail: string
  /** Ausente em arquivos e comandos. */
  target?: Target
}

/** Como citar um caminho; com espaços, ele vai entre aspas. */
export const mention = (path: string): string => (/\s/.test(path) ? `@"${path}" ` : `@${path} `)

export function matchFiles(files: string[], query: string): Suggestion[] {
  return best(files, query, (path) => path).map((path) => {
    const slash = path.lastIndexOf('/')
    return { value: mention(path), label: path.slice(slash + 1), detail: path.slice(0, Math.max(0, slash)) }
  })
}

/** Bots primeiro; com algo digitado, os arquivos vêm antes de threads e projetos. */
export function matchMentions(targets: Target[], files: string[], query: string): Suggestion[] {
  const of = (kind: Target['ref']['kind'], max: number) =>
    matchTargets(targets, kind, query, max).map(
      (target): Suggestion => ({ value: citation(target.name), label: target.name, detail: target.detail, target })
    )
  const bots = of('bot', 4)
  const places = [...of('thread', 4), ...of('project', 3)]
  const found = matchFiles(files, query)
  return query ? [...bots, ...found, ...places] : [...bots, ...places, ...found]
}

export function matchCommands(commands: SlashCommand[], query: string): Suggestion[] {
  return best(commands, query, ({ name }) => name).map(({ name, description, hint }) => ({
    value: `/${name} `,
    label: `/${name}${hint ? ` ${hint}` : ''}`,
    detail: description
  }))
}

export function best<T>(list: T[], query: string, key: (entry: T) => string, max = MAX_RESULTS): T[] {
  const term = query.toLowerCase()
  const scored: { entry: T; score: number; length: number }[] = []
  for (const entry of list) {
    const text = key(entry)
    const score = rank(text.toLowerCase(), term)
    if (score > 0) scored.push({ entry, score, length: text.length })
  }
  return scored
    .sort((a, b) => b.score - a.score || a.length - b.length)
    .slice(0, max)
    .map(({ entry }) => entry)
}

function rank(text: string, term: string): number {
  if (!term) return 1
  const name = text.slice(text.lastIndexOf('/') + 1)
  if (name.startsWith(term)) return 5
  if (name.includes(term)) return 4
  if (text.includes(term)) return 3
  // As letras na ordem, com outras no meio.
  let at = 0
  for (const letter of text) if (letter === term[at]) at++
  return at === term.length ? 2 : 0
}
