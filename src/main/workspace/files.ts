import { readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { git } from '../git/changes'

const MAX_FILES = 20_000
const SKIPPED = new Set(['node_modules', '.git', 'Library'])

/** Arquivos da pasta para citar com `@`, relativos a ela e sem os ignorados pelo Git. */
export async function listFiles(cwd: string): Promise<string[]> {
  try {
    const output = await git(cwd, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
    return [...new Set(output.split('\0').filter(Boolean))].slice(0, MAX_FILES)
  } catch {
    return walk(cwd)
  }
}

/** Fora de um repositório: em largura, para que uma pasta enorme mostre primeiro o que está perto. */
async function walk(root: string): Promise<string[]> {
  const files: string[] = []
  const queue = [root]
  for (let i = 0; i < queue.length && i < 2000 && files.length < MAX_FILES; i++) {
    const entries = await readdir(queue[i]!, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const path = join(queue[i]!, entry.name)
      if (entry.isDirectory() && !SKIPPED.has(entry.name)) queue.push(path)
      else if (entry.isFile()) files.push(relative(root, path))
    }
  }
  return files.slice(0, MAX_FILES)
}
