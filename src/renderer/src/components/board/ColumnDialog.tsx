import { useEffect, useRef, useState } from 'react'
import { avatarOf } from '../../../../shared/avatar'
import type { BoardColumn } from '../../../../shared/columns'
import type { Bot } from '../../../../shared/types'
import { errorMessage, folderName } from '../../lib/format'
import { BotAvatar } from '../bots/BotAvatar'
import { ProjectBadge } from '../ProjectBadge'
import { SelectRow } from '../settings/SettingsPage'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

type Props = {
  /** Ausente ao criar uma coluna. */
  column?: BoardColumn
  cwd: string
  /** No quadro de todos, diz de qual projeto é a coluna. */
  showProject: boolean
  /** As deste projeto, como os bots. */
  columns: BoardColumn[]
  bots: Bot[]
  onNewBot: () => void
  onClose: () => void
}

export function ColumnDialog({ column, cwd, showProject, columns, bots, onNewBot, onClose }: Props) {
  const others = columns.filter(({ id }) => id !== column?.id)
  const [name, setName] = useState(column?.name ?? '')
  const [mission, setMission] = useState(column?.mission ?? '')
  const [botId, setBotId] = useState(column?.botId ?? bots[0]?.id ?? '')
  const [after, setAfter] = useState((column ? columns[columns.indexOf(column) - 1] : others.at(-1))?.id ?? '')
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const first = useRef<HTMLInputElement>(null)
  const ready = name.trim() !== '' && mission.trim() !== '' && bots.some(({ id }) => id === botId)

  useEffect(() => {
    dialog.current?.showModal()
    first.current?.focus()
  }, [])

  const save = async () => {
    if (saving || !ready) return
    setSaving(true)
    setError(undefined)
    try {
      await window.ade.saveColumn({ id: column?.id, cwd, name, mission, botId, after })
      onClose()
    } catch (cause) {
      setError(errorMessage(cause))
      setSaving(false)
    }
  }

  return (
    <dialog
      ref={dialog}
      className="bot-dialog task-dialog"
      aria-label={column ? t('Edit column') : t('New column')}
      onClose={onClose}
      // Os atalhos da tela não valem aqui, e o Escape fecha só esta janela.
      onKeyDown={(event) => {
        event.stopPropagation()
        if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return
        event.preventDefault()
        void save()
      }}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="bot-fields">
          <h2>{column ? t('Edit column') : t('New column')}</h2>
          <p className="muted">{t('Drop a card here and the bot starts. Its answer appears in the thread.')}</p>
          {showProject && (
            <p className="column-project">
              <ProjectBadge cwd={cwd} /> {folderName(cwd)}
            </p>
          )}
          <label className="field">
            {t('Name')}
            <input ref={first} required maxLength={40} value={name} placeholder={t('E.g.: Security')} onChange={(event) => setName(event.target.value)} />
          </label>
          {bots.length === 0 ? (
            <div className="setting">
              <span className="setting-text">
                Bot
                <small>{t('No bot works in this project yet.')}</small>
              </span>
              <Button
                type="button"
                onClick={() => {
                  onClose()
                  onNewBot()
                }}
              >
                {t('Create a bot')}
              </Button>
            </div>
          ) : (
            <SelectRow
              label="Bot"
              value={botId}
              options={bots.map((bot) => ({ value: bot.id, label: bot.name, icon: <BotAvatar avatar={avatarOf(bot)} /> }))}
              onChange={setBotId}
            />
          )}
          <label className="field">
            {t('Mission')}
            <textarea
              required
              rows={5}
              value={mission}
              placeholder={t('E.g.: Look for security flaws in the changes of this thread and fix the serious ones.')}
              onChange={(event) => setMission(event.target.value)}
            />
          </label>
          {others.length > 0 && (
            <SelectRow
              label={t('Position')}
              value={after}
              options={[
                { value: '', label: t('After {name}', { name: t('To review') }) },
                ...others.map((other) => ({ value: other.id, label: t('After {name}', { name: other.name }) }))
              ]}
              onChange={setAfter}
            />
          )}
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          {column && (
            <Button
              type="button"
              variant="danger"
              onClick={() =>
                window.ade.removeColumn(column.id).then(
                  (removed) => removed && onClose(),
                  (cause) => setError(errorMessage(cause))
                )
              }
            >
              {t('Delete')}
            </Button>
          )}
          <Button type="button" className="push" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button variant="primary" disabled={saving || !ready}>
            {column ? t('Save') : t('Create column')}
          </Button>
        </footer>
      </form>
    </dialog>
  )
}
