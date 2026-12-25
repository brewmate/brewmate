import type { Summary } from '../../shared/types'
import { errorMessage } from './format'
import type { MenuItem } from './Menu'
import { warn } from './Questions'

/** O que o menu pede à tela; o resto vai direto ao processo principal. */
export type ThreadActions = {
  /** Nova thread na mesma worktree ou, sem uma, na pasta do projeto. */
  onNewHere: (summary: Summary) => void
  onConclude: (id: string) => void
  onReopen: (id: string) => void
  onUnread: (id: string) => void
}

const HOUR = 3_600_000

/** As opções de adiar, sempre no futuro. */
function snoozeTimes(now: Date): { id: string; label: string; until: number }[] {
  const at = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 9).getTime()
  // De segunda, a próxima é daqui a sete dias.
  const monday = (8 - now.getDay()) % 7 || 7
  return [
    { id: 'hour', label: 'Por 1 hora', until: now.getTime() + HOUR },
    { id: 'evening', label: 'Por 4 horas', until: now.getTime() + 4 * HOUR },
    { id: 'tomorrow', label: 'Até amanhã, às 9h', until: at(1) },
    { id: 'week', label: 'Até segunda, às 9h', until: at(monday) }
  ]
}

export function threadMenu(summary: Summary): MenuItem[] {
  const { status, archived, pinned, snoozedUntil, worktree, workdir, cwd, branch, asking } = summary
  const busy = status !== 'idle' || asking !== undefined
  const inWorktree = workdir !== cwd
  return [
    {
      id: 'new',
      label: inWorktree ? 'Nova thread nesta worktree' : 'Nova thread nesta pasta',
      disabled: worktree?.removed !== undefined || worktree?.missing
    },
    { separator: true },
    ...(archived
      ? [{ id: 'reopen', label: 'Reabrir' }]
      : [
          { id: 'pin', label: pinned ? 'Desafixar' : 'Fixar', shortcut: 'p' },
          snoozedUntil
            ? { id: 'wake', label: 'Trazer de volta agora' }
            : busy
              ? { id: 'snooze', label: 'Adiar', disabled: true }
              : { label: 'Adiar', items: snoozeTimes(new Date()).map(({ id, label }) => ({ id, label })) },
          { id: 'conclude', label: 'Concluir', shortcut: 's', disabled: busy },
          { id: 'unread', label: 'Marcar como não lida', disabled: busy }
        ]),
    { separator: true },
    { id: 'rename', label: 'Renomear…' },
    {
      label: 'Copiar',
      items: [
        { id: 'copy-title', label: 'Título' },
        { id: 'copy-folder', label: 'Caminho da pasta' },
        { id: 'copy-branch', label: 'Nome da branch', disabled: !branch }
      ]
    },
    { separator: true },
    { id: 'delete', label: 'Apagar…', danger: true, disabled: busy }
  ]
}

export async function runThreadMenu(
  chosen: string,
  summary: Summary,
  actions: ThreadActions,
  rename: () => void
): Promise<void> {
  const { id, title, archived, pinned, workdir, branch } = summary
  const time = snoozeTimes(new Date()).find((time) => time.id === chosen)
  try {
    if (time) await window.ade.snooze(id, time.until)
    else if (chosen === 'new') actions.onNewHere(summary)
    else if (chosen === 'pin') await window.ade.setPinned(id, !pinned)
    else if (chosen === 'wake') await window.ade.snooze(id)
    else if (chosen === 'conclude') actions.onConclude(id)
    else if (chosen === 'reopen') actions.onReopen(id)
    else if (chosen === 'unread') actions.onUnread(id)
    else if (chosen === 'rename') rename()
    else if (chosen === 'copy-title') await navigator.clipboard.writeText(title)
    else if (chosen === 'copy-folder') await navigator.clipboard.writeText(workdir)
    else if (chosen === 'copy-branch') await navigator.clipboard.writeText(branch ?? '')
    else if (chosen === 'delete') await erase(id, archived)
  } catch (error) {
    warn('Não deu certo', errorMessage(error))
  }
}

/** Só concluídas podem ser apagadas; se a pessoa desistir, a thread volta a ficar aberta. */
async function erase(id: string, archived: boolean): Promise<void> {
  if (archived) return void (await window.ade.remove(id))
  await window.ade.setArchived(id, true)
  let gone = false
  try {
    gone = await window.ade.remove(id)
  } finally {
    if (!gone) await window.ade.setArchived(id, false)
  }
}
