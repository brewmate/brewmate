/** O que um nome no meio do texto é, para a cor dizer antes da leitura. */
export type Ref = 'file' | 'chat' | 'tool'

/** Só extensões conhecidas: `option.price` também tem um ponto e não é arquivo. */
const FILE =
  /^@?(?:[\w@.~+-]*\/)*[\w@.+-]*\.(?:[cm]?[jt]sx?|json|md|mdx|css|scss|html|vue|svelte|py|rb|go|rs|swift|kt|java|c|h|cc|cpp|cs|php|sql|sh|zsh|ya?ml|toml|lock|txt|csv|pdf|png|jpe?g|gif|webp|svg|env|plist|xml|ipynb)(?::\d+(?:[:-]\d+)?)?$/i

export const isFile = (text: string): boolean => FILE.test(text)

/** Separa de uma mensagem o `/comando` do começo e o que ela cita com `@`. */
export function splitRefs(text: string, bots: string[]): { text: string; ref?: Ref }[] {
  const names = [...bots]
    .sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  const token = new RegExp(
    `^/[\\w:-]+(?=\\s|$)|(?<=^|\\s)@(?:"[^"\\n]+"${names && `|(?:${names})(?![\\p{L}\\p{N}_-])`}|[^\\s"]*[^\\s".,;:!?)])`,
    'gu'
  )
  const parts: { text: string; ref?: Ref }[] = []
  let end = 0
  for (const { 0: found, index } of text.matchAll(token)) {
    if (index > end) parts.push({ text: text.slice(end, index) })
    parts.push({ text: found, ref: refOf(found, bots) })
    end = index + found.length
  }
  if (end < text.length) parts.push({ text: text.slice(end) })
  return parts
}

function refOf(found: string, bots: string[]): Ref {
  if (found.startsWith('/')) return 'tool'
  const name = found.slice(1).replace(/^"|"$/g, '')
  return !bots.includes(name) && (isFile(name) || name.includes('/')) ? 'file' : 'chat'
}
