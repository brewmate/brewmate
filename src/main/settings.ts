import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { cleanConfig, isEngine } from '../shared/agent-config'
import { DEFAULT_SETTINGS, isProvider, MODES, ZOOMS, type Settings } from '../shared/types'

/** Preferências da pessoa; um valor ausente ou estranho volta ao padrão. */
export class SettingsStore {
  private current: Settings

  constructor(private readonly file: string) {
    let saved: unknown
    try {
      saved = JSON.parse(readFileSync(file, 'utf8'))
    } catch {
      saved = {}
    }
    this.current = sanitize(saved)
  }

  get(): Settings {
    return this.current
  }

  save(input: unknown): Settings {
    this.current = sanitize(input)
    writeFileSync(`${this.file}.tmp`, JSON.stringify(this.current, null, 2), { mode: 0o600 })
    renameSync(`${this.file}.tmp`, this.file)
    return this.current
  }
}

export function sanitize(input: unknown): Settings {
  const value = (input ?? {}) as Partial<Settings>
  const base = DEFAULT_SETTINGS
  const flag = (key: 'background' | 'notifications' | 'badge'): boolean =>
    typeof value[key] === 'boolean' ? value[key] : base[key]
  const provider = isProvider(value.provider) ? value.provider : base.provider
  const model = typeof value.model === 'string' ? value.model : undefined
  const agents = Object.entries(value.agents ?? {}).flatMap(([id, config]) => (isEngine(id) ? [[id, cleanConfig(config)]] : []))
  return {
    theme: value.theme === 'light' || value.theme === 'dark' ? value.theme : base.theme,
    language: value.language === 'en' || value.language === 'pt' ? value.language : base.language,
    zoom: ZOOMS.includes(value.zoom!) ? value.zoom! : base.zoom,
    background: flag('background'),
    notifications: flag('notifications'),
    badge: flag('badge'),
    provider,
    ...(model && /^[~a-zA-Z0-9][\w.:/@[\]-]{0,199}$/.test(model) && { model }),
    mode: MODES[provider].includes(value.mode!) ? value.mode! : base.mode,
    agents: Object.fromEntries(agents)
  }
}
