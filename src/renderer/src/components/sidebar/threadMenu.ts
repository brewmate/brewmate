import type { Summary } from '../../../../shared/types'
import { errorMessage } from '../../lib/format'
import type { MenuItem } from '../ui/Menu'
import { warn } from '../../lib/questions'
import { t } from '../../../../shared/i18n'

/** O que o menu pede à tela; o resto vai direto ao processo principal. */
export type ThreadActions = {
  /** Nova thread na mesma worktree ou, sem uma, na pasta do projeto. */
  onNewHere: (summary: Summary) => void
  /** Ao lado da thread ativa. */
  onBeside: (id: string) => void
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
    { id: 'hour', label: t('For 1 hour'), until: now.getTime() + HOUR },
    { id: 'evening', label: t('For 4 hours'), until: now.getTime() + 4 * HOUR },
    { id: 'tomorrow', label: t('Until tomorrow at 9:00'), until: at(1) },
    { id: 'week', label: t('Until Monday at 9:00'), until: at(monday) }
  ]
}

export function threadMenu(summary: Summary): MenuItem[] {
  const { status, archived, pinned, snoozedUntil, worktree, workdir, cwd, branch, asking } = summary
  const busy = status !== 'idle' || asking !== undefined
  const inWorktree = workdir !== cwd
  return [
    { id: 'beside', label: t('Open side by side') },
    {
      id: 'new',
      label: inWorktree ? t('New thread in this worktree') : t('New thread in this folder'),
      disabled: worktree?.removed !== undefined || worktree?.missing
    },
    { separator: true },
    ...(archived
      ? [{ id: 'reopen', label: t('Reopen') }]
      : [
          { id: 'pin', label: pinned ? t('Unpin') : t('Pin'), shortcut: 'p' },
          snoozedUntil
            ? { id: 'wake', label: t('Bring back now') }
            : busy
              ? { id: 'snooze', label: t('Snooze'), disabled: true }
              : { label: t('Snooze'), items: snoozeTimes(new Date()).map(({ id, label }) => ({ id, label })) },
          { id: 'conclude', label: t('Finish'), shortcut: 's', disabled: busy },
          { id: 'unread', label: t('Mark as unread'), disabled: busy }
        ]),
    { separator: true },
    { id: 'rename', label: t('Rename…') },
    {
      label: t('Copy'),
      items: [
        { id: 'copy-title', label: t('Title') },
        { id: 'copy-folder', label: t('Folder path') },
        { id: 'copy-branch', label: t('Branch name'), disabled: !branch }
      ]
    },
    { separator: true },
    { id: 'delete', label: t('Delete…'), danger: true, disabled: busy }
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
    else if (chosen === 'beside') actions.onBeside(id)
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
    warn(t('That did not work'), errorMessage(error))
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
