import { useEffect, useRef, useState } from 'react'
import { fitMode, type Mode, type ModelOption, type Routine, type RoutineInput, type Schedule, type Settings } from '../../../../shared/types'
import { DAYS, FREQUENCY } from '../../lib/bots'
import { errorMessage, folderName } from '../../lib/format'
import { ProjectBadge } from '../ProjectBadge'
import { AgentRow } from '../settings/AgentRow'
import { modelOptions, modeOptions, SelectRow } from '../settings/SettingsPage'
import { Select } from '../ui/Select'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'

type Props = {
  /** Ausente ao criar uma tarefa. */
  routine?: Routine
  projects: string[]
  /** As escolhas de uma tarefa nova. */
  settings: Settings
  onClose: () => void
}

export function RoutineDialog({ routine, projects, settings, onClose }: Props) {
  const [draft, setDraft] = useState<RoutineInput>(
    () =>
      routine ?? {
        prompt: '',
        every: 'day',
        time: '09:00',
        day: 1,
        cwd: projects[0] ?? '',
        enabled: true,
        provider: settings.provider,
        model: settings.model,
        mode: settings.mode
      }
  )
  const [models, setModels] = useState<ModelOption[]>()
  const [error, setError] = useState<string>()
  const [saving, setSaving] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const prompt = useRef<HTMLTextAreaElement>(null)
  const set = (change: Partial<RoutineInput>) => setDraft((current) => ({ ...current, ...change }))
  const { provider } = draft

  useEffect(() => {
    dialog.current?.showModal()
    prompt.current?.focus()
  }, [])
  useEffect(() => {
    let stale = false
    setModels(undefined)
    window.ade.listModels(provider).then(
      (list) => !stale && setModels(list),
      () => !stale && setModels([])
    )
    return () => {
      stale = true
    }
  }, [provider])

  const save = async () => {
    if (saving || !draft.prompt.trim()) return
    setSaving(true)
    setError(undefined)
    try {
      await window.ade.saveRoutine(draft)
      onClose()
    } catch (cause) {
      setError(errorMessage(cause))
      setSaving(false)
    }
  }

  // O projeto da tarefa aparece mesmo que tenha saído do app.
  const folders = draft.cwd && !projects.includes(draft.cwd) ? [draft.cwd, ...projects] : projects

  return (
    <dialog
      ref={dialog}
      className="bot-dialog task-dialog"
      aria-label={routine ? t('Edit scheduled task') : t('New scheduled task')}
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
          <h2>{routine ? t('Edit scheduled task') : t('New scheduled task')}</h2>
          <label className="field">
            {t('What to do')}
            <textarea
              ref={prompt}
              required
              rows={5}
              value={draft.prompt}
              placeholder={t('The first line is the title. The whole text goes to the agent.')}
              onChange={(event) => set({ prompt: event.target.value })}
            />
          </label>
          <div className="setting">
            <span className="setting-text">{t('When')}</span>
            <div className="schedule-row">
              <Select
                aria-label={t('Frequency')}
                value={draft.every}
                options={Object.entries(FREQUENCY).map(([value, label]) => ({ value, label: t(label) }))}
                onChange={(every) => set({ every: every as Schedule['every'] })}
              />
              {draft.every === 'week' && (
                <Select
                  aria-label={t('Day')}
                  value={String(draft.day)}
                  options={DAYS.map((label, day) => ({ value: String(day), label: t(label) }))}
                  onChange={(day) => set({ day: Number(day) })}
                />
              )}
              <input type="time" required aria-label={t('Time')} value={draft.time} onChange={(event) => set({ time: event.target.value })} />
            </div>
          </div>
          <SelectRow
            label={t('Project')}
            value={draft.cwd}
            options={folders.map((path) => ({ value: path, label: folderName(path), icon: <ProjectBadge cwd={path} /> }))}
            onChange={(cwd) => set({ cwd })}
          />
          {/* Os modelos de um agente não valem para o outro. */}
          <AgentRow value={provider} onChange={(next) => set({ provider: next, model: undefined, mode: fitMode(next, draft.mode) })} />
          <SelectRow
            label={t('Model')}
            value={draft.model ?? ''}
            options={modelOptions(provider, models, draft.model)}
            onChange={(model) => set({ model: model || undefined })}
          />
          <SelectRow
            label={t('Permission')}
            hint={t('They run only while Brewmate is open. If one needs approval, it waits for you.')}
            value={draft.mode}
            options={modeOptions(provider)}
            onChange={(mode) => set({ mode: mode as Mode })}
          />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <footer>
          {routine && (
            <Button
              type="button"
              variant="danger"
              onClick={() =>
                window.ade.removeRoutine(routine.id).then(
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
          <Button variant="primary" disabled={saving || !draft.prompt.trim()}>
            {routine ? t('Save') : t('Create task')}
          </Button>
        </footer>
      </form>
    </dialog>
  )
}
