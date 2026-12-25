import { avatarOf, type Avatar } from '@brewmate/contracts/avatar'
import type { Bot, Mention, Summary } from '@brewmate/contracts/types'
import { folderName } from './format'
import { mention } from './suggest'
import { newest } from '../state/queue'
import { t } from '@brewmate/shared/i18n'

/** Com quem ou sobre o que dá para falar além de arquivos: bots, threads e projetos. */
export type Target = { name: string; detail: string; ref: Mention; avatar?: Avatar }

const refKey = (ref: Mention): string => `${ref.kind}:${ref.kind === 'project' ? ref.cwd : ref.id}`
export const targetKey = ({ ref }: Target): string => refKey(ref)

/** Como o nome aparece no texto; aspas dentro dele quebrariam a citação. */
export const citation = (name: string): string => mention(name.replaceAll('"', "'"))

export function allTargets(bots: Bot[], threads: Summary[], projects: string[]): Target[] {
  return [
    ...bots.map(({ id, name, role, cwd, avatar }): Target => ({
      name,
      avatar: avatarOf({ id, avatar }),
      detail: role.split('\n')[0] || (cwd ? folderName(cwd) : t('All projects')),
      ref: { kind: 'bot', id }
    })),
    ...newest(threads)
      .sort((a, b) => Number(a.archived) - Number(b.archived))
      .map(({ id, title, cwd }): Target => ({ name: title, detail: folderName(cwd), ref: { kind: 'thread', id } })),
    ...projects.map((cwd): Target => ({ name: folderName(cwd), detail: t('Project'), ref: { kind: 'project', cwd } }))
  ]
}

/** O bot chamado numa mensagem que abre uma thread, e o resto do que ela cita. */
export function calledBot(mentions: Mention[], bots: Bot[]): { bot?: Bot; cited: Mention[] } {
  const called = mentions.flatMap((mention) => (mention.kind === 'bot' ? bots.filter(({ id }) => id === mention.id) : []))
  if (called.length > 1) throw new Error(t('Call one bot at a time.'))
  return { bot: called[0], cited: mentions.filter(({ kind }) => kind !== 'bot') }
}

const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

export function matchTargets(targets: Target[], kind: Mention['kind'], query: string, max: number): Target[] {
  return targets.filter(({ ref, name }) => ref.kind === kind && plain(name).includes(plain(query))).slice(0, max)
}

/** O texto cita este nome, e não outro que só começa igual ou um caminho. */
function cites(text: string, name: string): boolean {
  const token = citation(name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|\\s)${token}(?![\\p{L}\\p{N}_-]|[./][\\p{L}\\p{N}])`, 'u').test(text)
}

/**
 * O que a mensagem cita de fato: o que foi escolhido na lista e continua no texto e, digitado à mão,
 * o nome de um bot. Nomes de threads e projetos podem coincidir com arquivos.
 */
export function mentionsIn(text: string, picked: Target[], targets: Target[]): Mention[] {
  const typed = targets.filter(({ ref }) => ref.kind === 'bot')
  const found = [...picked, ...typed].filter(({ name }) => cites(text, name))
  const seen = new Set<string>()
  return found.flatMap((target) => {
    const key = targetKey(target)
    if (seen.has(key)) return []
    seen.add(key)
    return [target.ref]
  })
}
