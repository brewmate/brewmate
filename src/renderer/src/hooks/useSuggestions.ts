import { useEffect, useRef, useState } from 'react'
import type { Place, Provider, SlashCommand } from '../../../shared/types'
import type { Target } from '../lib/targets'
import { matchCommands, matchMentions, type Suggestion, type Token } from '../lib/suggest'
import { t } from '../../../shared/i18n'

/** Os comandos demoram a abrir e quase não mudam: ficam guardados por pasta. */
const commandCache = new Map<string, Promise<SlashCommand[]>>()

function loadCommands(place: Place, provider: Provider): Promise<SlashCommand[]> {
  const key = `${provider}:${JSON.stringify(place)}`
  let commands = commandCache.get(key)
  if (!commands) {
    commands = window.ade.listCommands(place, provider)
    commandCache.set(key, commands)
    commands.catch(() => commandCache.delete(key))
  }
  return commands
}

type Result = { suggestions: Suggestion[]; note?: string }

/** O que oferecer para o pedaço que está sendo digitado. */
export function useSuggestions(token: Token | null, place: Place, provider: Provider, targets: Target[]): Result {
  const [files, setFiles] = useState<string[]>()
  const [commands, setCommands] = useState<SlashCommand[]>()
  const [failed, setFailed] = useState(false)
  const kind = token?.kind
  const latest = useRef({ place, provider })
  latest.current = { place, provider }

  // Cada vez que o menu abre, a lista de arquivos é relida: o agente pode ter criado algum.
  useEffect(() => {
    if (!kind) return
    let stale = false
    const { place, provider } = latest.current
    setFailed(false)
    const loading =
      kind === 'file'
        ? window.ade.listFiles(place).then((loaded) => !stale && setFiles(loaded.files))
        : loadCommands(place, provider).then((loaded) => !stale && setCommands(loaded))
    loading.catch(() => !stale && setFailed(true))
    return () => {
      stale = true
    }
  }, [kind])

  if (!token) return { suggestions: [] }
  if (failed) return { suggestions: token.kind === 'file' ? matchMentions(targets, [], token.query) : [], note: t('Could not load the list.') }
  if (token.kind === 'file') {
    return { suggestions: matchMentions(targets, files ?? [], token.query), note: files ? undefined : t('Loading…') }
  }
  return commands ? { suggestions: matchCommands(commands, token.query) } : { suggestions: [], note: t('Loading…') }
}
