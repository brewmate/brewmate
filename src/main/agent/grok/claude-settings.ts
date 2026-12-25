import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * O Grok também obedece ao `defaultMode` do `.claude/settings.json`, da pessoa e do projeto, e não
 * há como pedir que o ignore. Devolve o primeiro que libera algo sem perguntar.
 */
export function claudeDefault(cwd: string, home = homedir()): { file: string; mode: string } | undefined {
  const dirs = [home]
  for (let dir = cwd; ; dir = dirname(dir)) {
    dirs.push(dir)
    if (dirname(dir) === dir) break
  }
  const found = dirs.flatMap((dir) =>
    ['settings.json', 'settings.local.json'].flatMap((name) => {
      const file = join(dir, '.claude', name)
      const mode = defaultMode(file)
      return mode ? [{ file, mode }] : []
    })
  )
  // O que libera tudo pesa mais do que o que libera só edições.
  return (
    found.find(({ mode }) => mode === 'bypassPermissions' || mode === 'auto') ??
    found.find(({ mode }) => mode === 'acceptEdits')
  )
}

function defaultMode(file: string): string | undefined {
  try {
    const settings = JSON.parse(readFileSync(file, 'utf8'))
    const mode = settings?.permissions?.defaultMode ?? settings?.defaultMode
    return typeof mode === 'string' ? mode : undefined
  } catch {
    // Não existe ou não é JSON.
    return undefined
  }
}
