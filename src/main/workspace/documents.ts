import { readFile, realpath, stat } from 'node:fs/promises'
import { resolve, sep } from 'node:path'
import { t } from '../../shared/i18n'

const MAX_BYTES = 2_000_000
/** A text has no zero byte; a binary almost always has one at the start, as Git also assumes. */
const SNIFFED_BYTES = 8000

/** O texto de um arquivo da pasta; nem `..` nem um link simbólico leem fora dela. */
export async function readDocument(cwd: string, path: string): Promise<string> {
  const [root, file] = await Promise.all([realpath(cwd), realpath(resolve(cwd, path)).catch(() => undefined)])
  if (!file) throw new Error(t('This file is no longer in the folder.'))
  if (!file.startsWith(root.endsWith(sep) ? root : root + sep)) {
    throw new Error(t('Only files from the folder of the thread open here.'))
  }
  const info = await stat(file)
  if (!info.isFile()) throw new Error(t('This file is no longer in the folder.'))
  if (info.size > MAX_BYTES) throw new Error(t('This file is too large to show here.'))
  const data = await readFile(file)
  if (data.subarray(0, SNIFFED_BYTES).includes(0)) throw new Error(t('This kind of file cannot be shown here.'))
  return data.toString('utf8')
}
