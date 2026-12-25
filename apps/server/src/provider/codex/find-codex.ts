import { accessSync, constants, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

/** Onde estes CLIs costumam ser instalados e um app aberto pelo Finder não procura. */
function extraDirs(): string[] {
  const home = homedir()
  const nvm = join(home, '.nvm/versions/node')
  let versions: string[] = []
  try {
    versions = readdirSync(nvm).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  } catch {
    // Sem nvm.
  }
  return [
    ...['.grok/bin', '.npm-global/bin', '.bun/bin', '.volta/bin'].map((dir) => join(home, dir)),
    ...versions.map((version) => join(nvm, version, 'bin'))
  ]
}

export const findCodex = (env: Record<string, string>): string | undefined => findCli('codex', env)
export const findGrok = (env: Record<string, string>): string | undefined => findCli('grok', env)

/** O CLI instalado pelo usuário, e o ambiente com que ele deve rodar. */
function findCli(cli: string, env: Record<string, string>): string | undefined {
  const name = process.platform === 'win32' ? `${cli}.exe` : cli
  const path = (env.PATH ?? '').split(delimiter).filter(Boolean)
  for (const dir of [...path, ...extraDirs()]) {
    const candidate = join(dir, name)
    try {
      accessSync(candidate, constants.X_OK)
    } catch {
      continue
    }
    // Instalado pelo npm, o CLI é um script que precisa do `node` vizinho.
    if (!path.includes(dirname(candidate))) env.PATH = [...path, dir].join(delimiter)
    return candidate
  }
  return undefined
}
