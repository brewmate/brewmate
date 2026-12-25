import { Plus, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { avatarOf, randomAvatar } from '../../shared/avatar'
import {
  MODES,
  PROVIDERS,
  type Bot,
  type BotInput,
  type Mode,
  type ModelOption,
  type Provider,
  type Schedule
} from '../../shared/types'
import { AgentRow } from './components/settings/AgentRow'
import { AvatarPicker } from './AvatarPicker'
import { BotAvatar } from './BotAvatar'
import { DAYS, FREQUENCY } from './lib/bots'
import { errorMessage, folderName } from './lib/format'
import { Select } from './components/ui/Select'
import { modelOptions, modeOptions, SelectRow, Switch } from './components/settings/SettingsPage'
import { t } from '../../shared/i18n'

type Props = {
  /** Ausente ao criar um bot. */
  bot?: Bot
  projects: string[]
  onSaved: (id: string) => void
  onRemoved: () => void
  onClose: () => void
}

export function BotDialog({ bot, projects, onSaved, onRemoved, onClose }: Props) {
  const [draft, setDraft] = useState<BotInput>(
    () =>
      bot ?? { name: '', role: '', provider: 'claude', mode: 'ask', schedules: [] }
  )
  const [avatar, setAvatar] = useState(() => (bot ? avatarOf(bot) : randomAvatar()))
  const [models, setModels] = useState<ModelOption[]>([])
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const name = useRef<HTMLInputElement>(null)
  const set = (change: Partial<BotInput>) => setDraft((current) => ({ ...current, ...change }))
  const setSchedule = (id: string, change: Partial<Schedule>) =>
    setDraft((current) => ({
      ...current,
      schedules: current.schedules.map((item) => (item.id === id ? { ...item, ...change } : item))
    }))

  useEffect(() => {
    dialog.current?.showModal()
    // Sozinho, o navegador põe o foco na área que rola.
    name.current?.focus()
  }, [])
  useEffect(() => {
    let stale = false
    setModels([])
    window.ade.listModels(draft.provider).then(
      (list) => !stale && setModels(list),
      () => {}
    )
    return () => {
      stale = true
    }
  }, [draft.provider])

  const chooseProvider = (provider: Provider) =>
    set({
      provider,
      model: undefined,
      mode: MODES[provider].includes(draft.mode) ? draft.mode : 'ask'
    })

  const addSchedule = () =>
    set({
      schedules: [
        ...draft.schedules,
        {
          id: crypto.randomUUID(),
          prompt: '',
          every: 'day',
          time: '09:00',
          day: 1,
          cwd: draft.cwd ?? projects[0] ?? '',
          enabled: true
        }
      ]
    })

  const save = async () => {
    setSaving(true)
    setError(undefined)
    try {
      onSaved(await window.ade.saveBot({ ...draft, avatar }))
    } catch (cause) {
      setError(errorMessage(cause))
      setSaving(false)
    }
  }

  const projectOptions = projects.map((path) => ({ value: path, label: folderName(path) }))

  return (
    <dialog
      ref={dialog}
      className="bot-dialog"
      aria-label={bot ? t('Edit bot') : t('New bot')}
      onClose={onClose}
      // O Escape daqui fecha só esta janela.
      onKeyDown={(event) => event.key === 'Escape' && event.stopPropagation()}
      onPointerMove={lookAtPointer}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void save()
        }}
      >
        <div className="bot-columns">
          <section className="bot-look" aria-label="Avatar">
            <div className="avatar-preview">
              {/* A chave refaz o desenho, para a troca de forma entrar com um salto. */}
              <BotAvatar key={avatar.shape} avatar={avatar} />
            </div>
            <AvatarPicker value={avatar} onChange={setAvatar} />
          </section>
          <div className="bot-fields">
            <h2>{bot ? t('Edit bot') : t('New bot')}</h2>
            <label className="field">
              {t('Name')}
              <input
                ref={name}
                required
                maxLength={40}
                value={draft.name}
                onChange={(event) => set({ name: event.target.value })}
              />
            </label>
            <label className="field">
              {t('What it does')}
              <textarea
                rows={3}
                value={draft.role}
                placeholder={t('E.g.: Takes care of the backend. Before changing an API, checks who uses it.')}
                onChange={(event) => set({ role: event.target.value })}
              />
            </label>
            <SelectRow
              label={t('Project')}
              value={draft.cwd ?? ''}
              options={[{ value: '', label: t('All projects') }, ...projectOptions]}
              onChange={(cwd) => set({ cwd: cwd || undefined })}
            />
            <AgentRow value={draft.provider} onChange={chooseProvider} />
            <SelectRow
              label={t('Model')}
              value={draft.model ?? ''}
              options={modelOptions(draft.provider, models, draft.model)}
              onChange={(model) => set({ model: model || undefined })}
            />
            <SelectRow
              label={t('Permission')}
              value={draft.mode}
              options={modeOptions(draft.provider)}
              onChange={(mode) => set({ mode: mode as Mode })}
            />
            <div className="setting">
              <span className="setting-text">
                {t('Scheduled tasks')}
                <small>{t('They run only while Brewmate is open. If one needs approval, it waits for you.')}</small>
              </span>
              <button type="button" className="add-schedule" disabled={projects.length === 0} onClick={addSchedule}>
                <Plus /> {t('Add')}
              </button>
            </div>
            {draft.schedules.map((schedule, index) => (
              <fieldset key={schedule.id} aria-label={t('Task {number}', { number: index + 1 })}>
                <textarea
                  required
                  rows={2}
                  value={schedule.prompt}
                  aria-label={t('What to do')}
                  placeholder={t('What to do')}
                  onChange={(event) => setSchedule(schedule.id, { prompt: event.target.value })}
                />
                <div className="schedule-row">
                  <Select
                    aria-label={t('Frequency')}
                    value={schedule.every}
                    options={Object.entries(FREQUENCY).map(([value, label]) => ({ value, label: t(label) }))}
                    onChange={(every) => setSchedule(schedule.id, { every: every as Schedule['every'] })}
                  />
                  {schedule.every === 'week' && (
                    <Select
                      aria-label={t('Day')}
                      value={String(schedule.day)}
                      options={DAYS.map((label, day) => ({ value: String(day), label: t(label) }))}
                      onChange={(day) => setSchedule(schedule.id, { day: Number(day) })}
                    />
                  )}
                  <input
                    type="time"
                    required
                    aria-label={t('Time')}
                    value={schedule.time}
                    onChange={(event) => setSchedule(schedule.id, { time: event.target.value })}
                  />
                  {!draft.cwd && (
                    <Select
                      aria-label={t('Task project')}
                      value={schedule.cwd}
                      options={projectOptions}
                      onChange={(cwd) => setSchedule(schedule.id, { cwd })}
                    />
                  )}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={schedule.enabled}
                      onChange={(event) => setSchedule(schedule.id, { enabled: event.target.checked })}
                    />
                    {t('On')}
                  </label>
                  <button
                    type="button"
                    className="icon push"
                    title={t('Remove task')}
                    onClick={() => set({ schedules: draft.schedules.filter((item) => item !== schedule) })}
                  >
                    <Trash2 />
                  </button>
                </div>
              </fieldset>
            ))}
          </div>
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          {bot && (
            <button
              type="button"
              className="danger"
              onClick={() =>
                window.ade.removeBot(bot.id).then(
                  (removed) => removed && onRemoved(),
                  (cause) => setError(errorMessage(cause))
                )
              }
            >
              {t('Delete bot')}
            </button>
          )}
          <button type="button" className="push" onClick={onClose}>
            {t('Cancel')}
          </button>
          <button className="primary" disabled={saving || !draft.name.trim()}>
            {bot ? t('Save') : t('Create bot')}
          </button>
        </footer>
      </form>
    </dialog>
  )
}

/** Os olhos da prévia seguem o ponteiro. Direto no elemento, sem redesenhar a janela a cada passo. */
function lookAtPointer({ currentTarget, clientX, clientY }: PointerEvent<HTMLElement>): void {
  const preview = currentTarget.querySelector<HTMLElement>('.avatar-preview')
  if (!preview || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const { left, top, width, height } = preview.getBoundingClientRect()
  const x = clientX - left - width / 2
  const y = clientY - top - height / 2
  // Perto do centro o olhar é suave; longe, para antes da borda do corpo.
  const reach = Math.max(Math.hypot(x, y), 90)
  preview.style.setProperty('--look-x', `${((x / reach) * 5).toFixed(2)}px`)
  preview.style.setProperty('--look-y', `${((y / reach) * 5).toFixed(2)}px`)
}
