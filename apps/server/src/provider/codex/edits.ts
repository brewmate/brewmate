import { realpathSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import type { FileUpdateChange } from './protocol'

/** Mudar estas pastas pode fazer o Git ou o agente executar algo depois. */
const PROTECTED = new Set(['.git', '.codex', '.grok', '.agents', '.claude'])

/** Se a mudança fica toda dentro da pasta, seguindo links simbólicos. */
export function editsInside(cwd: string, { path, kind }: FileUpdateChange): boolean {
  const targets = kind.type === 'update' && kind.move_path ? [path, kind.move_path] : [path]
  const root = realpathSync(cwd)
  return targets.every((target) => {
    const real = realTarget(resolve(cwd, target))
    if (!real.startsWith(root + sep)) return false
    return !real.slice(root.length + 1).split(sep).some((part) => PROTECTED.has(part.toLowerCase()))
  })
}

/** O caminho real, mesmo quando o arquivo e as pastas dele ainda não existem. */
function realTarget(path: string): string {
  try {
    return realpathSync(path)
  } catch {
    const parent = dirname(path)
    return parent === path ? path : resolve(realTarget(parent), path.slice(parent.length).replace(/^[\\/]/, ''))
  }
}
