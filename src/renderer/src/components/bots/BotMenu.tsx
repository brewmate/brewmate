import type { Bot } from '../../../../shared/types'
import { errorMessage } from '../../lib/format'
import { warn } from '../../lib/questions'
import { Menu } from '../ui/Menu'
import { t } from '../../../../shared/i18n'

type Props = { bot: Bot; at: { x: number; y: number }; onEdit: (id: string) => void; onClose: () => void }

/** O botão direito num bot. */
export function BotMenu({ bot, at, onEdit, onClose }: Props) {
  return (
    <Menu
      label={t('Options for {title}', { title: bot.name })}
      at={at}
      items={[
        { id: 'edit', label: t('Edit') },
        { id: 'memory', label: t('Memory') }
      ]}
      onPick={(chosen) => {
        if (chosen === 'edit') onEdit(bot.id)
        else window.ade.openMemory(bot.id).catch((error) => warn(t('Could not open the memory'), errorMessage(error)))
      }}
      onClose={onClose}
    />
  )
}
