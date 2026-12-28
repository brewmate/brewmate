import type { Update } from '../shared/types'

const REPOSITORY = 'brewmate/brewmate'
const EVERY_MS = 6 * 60 * 60_000
const TIMEOUT_MS = 15_000

/** O que interessa de cada versão publicada no GitHub. */
type Release = { tag_name?: unknown; html_url?: unknown; draft?: unknown }

const VERSION = /^v?(\d+)\.(\d+)\.(\d+)(?:-([\w.-]+))?$/

/** Se `a` é mais nova que `b`. Uma prévia (`0.1.0-alpha.2`) vem antes da versão que ela prepara. */
export function isNewer(a: string, b: string): boolean {
  const left = VERSION.exec(a)
  const right = VERSION.exec(b)
  if (!left || !right) return false
  for (const part of [1, 2, 3]) {
    const difference = Number(left[part]) - Number(right[part])
    if (difference) return difference > 0
  }
  if (!left[4] || !right[4]) return !left[4] && Boolean(right[4])
  return left[4].localeCompare(right[4], 'en', { numeric: true }) > 0
}

/** A versão mais nova que esta, se houver. As prévias contam: por enquanto só existem elas. */
export function newest(releases: unknown, current: string): Update | undefined {
  if (!Array.isArray(releases)) return undefined
  let found: Update | undefined
  for (const { tag_name: tag, html_url: url, draft } of releases as Release[]) {
    if (draft || typeof tag !== 'string' || typeof url !== 'string') continue
    if (!url.startsWith(`https://github.com/${REPOSITORY}/releases/`)) continue
    if (isNewer(tag, found?.version ?? current)) found = { version: tag.replace(/^v/, ''), url }
  }
  return found
}

/** Procura versão nova ao abrir e de tempos em tempos. Sem internet, tenta na próxima vez, sem incomodar. */
export function watchUpdates(current: string, found: (update: Update) => void): () => void {
  let known: string | undefined
  const check = async (): Promise<void> => {
    try {
      const response = await fetch(`https://api.github.com/repos/${REPOSITORY}/releases?per_page=20`, {
        headers: { Accept: 'application/vnd.github+json' },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      if (!response.ok) return
      const update = newest(await response.json(), current)
      if (!update || update.version === known) return
      known = update.version
      found(update)
    } catch {
      // Fica para a próxima.
    }
  }
  void check()
  const timer = setInterval(() => void check(), EVERY_MS)
  return () => clearInterval(timer)
}
