import { readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import type { FileList } from '../../shared/types'
import { git } from '../git/changes'

const MAX_FILES = 20_000
const MAX_FOLDERS = 2000
const SKIPPED = new Set(['node_modules', '.git', 'Library'])

/** Arquivos da pasta para citar com `@`, relativos a ela e sem os ignorados pelo Git. */
export async function listFiles(cwd: string): Promise<FileList> {
  try {
    const output = await git(cwd, ['ls-files', '--cached', '--others', '--exclude-standard', '-z'])
    const files = [...new Set(output.split('\0').filter(Boolean))]
    return { files: files.slice(0, MAX_FILES), partial: files.length > MAX_FILES }
  } catch {
    return walk(cwd)
  }
}

/** Fora de um repositório: em largura, para que uma pasta enorme mostre primeiro o que está perto. */
async function walk(root: string): Promise<FileList> {
  const files: string[] = []
  const queue = [root]
  let read = 0
  for (; read < queue.length && read < MAX_FOLDERS && files.length <= MAX_FILES; read++) {
    const entries = await readdir(queue[read]!, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      const path = join(queue[read]!, entry.name)
      if (entry.isDirectory() && !SKIPPED.has(entry.name)) queue.push(path)
      else if (entry.isFile()) files.push(relative(root, path))
    }
  }
  return { files: files.slice(0, MAX_FILES), partial: read < queue.length || files.length > MAX_FILES }
}
