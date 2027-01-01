import { createCssVariablesTheme, createHighlighterCore, type HighlighterCore, type LanguageRegistration, type ThemedToken } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

type Grammar = () => Promise<{ default: LanguageRegistration[] }>

/** Each one is its own file, read only when a file of that language opens. */
const GRAMMARS = {
  c: () => import('shiki/langs/c.mjs'),
  cpp: () => import('shiki/langs/cpp.mjs'),
  csharp: () => import('shiki/langs/csharp.mjs'),
  css: () => import('shiki/langs/css.mjs'),
  docker: () => import('shiki/langs/docker.mjs'),
  go: () => import('shiki/langs/go.mjs'),
  html: () => import('shiki/langs/html.mjs'),
  java: () => import('shiki/langs/java.mjs'),
  json: () => import('shiki/langs/jsonc.mjs'),
  kotlin: () => import('shiki/langs/kotlin.mjs'),
  markdown: () => import('shiki/langs/markdown.mjs'),
  php: () => import('shiki/langs/php.mjs'),
  python: () => import('shiki/langs/python.mjs'),
  ruby: () => import('shiki/langs/ruby.mjs'),
  rust: () => import('shiki/langs/rust.mjs'),
  scss: () => import('shiki/langs/scss.mjs'),
  shell: () => import('shiki/langs/shellscript.mjs'),
  sql: () => import('shiki/langs/sql.mjs'),
  svelte: () => import('shiki/langs/svelte.mjs'),
  swift: () => import('shiki/langs/swift.mjs'),
  toml: () => import('shiki/langs/toml.mjs'),
  tsx: () => import('shiki/langs/tsx.mjs'),
  typescript: () => import('shiki/langs/typescript.mjs'),
  vue: () => import('shiki/langs/vue.mjs'),
  xml: () => import('shiki/langs/xml.mjs'),
  yaml: () => import('shiki/langs/yaml.mjs')
} satisfies Record<string, Grammar>
type Language = keyof typeof GRAMMARS

/** By the extension, or by the whole name of a file without one. */
const LANGUAGE: Record<string, Language> = {
  bash: 'shell', c: 'c', cc: 'cpp', cjs: 'tsx', cpp: 'cpp', cs: 'csharp', css: 'css', cts: 'typescript', dockerfile: 'docker', go: 'go', h: 'c',
  hpp: 'cpp', html: 'html', java: 'java', js: 'tsx', json: 'json', jsonc: 'json', jsx: 'tsx', kt: 'kotlin', kts: 'kotlin', markdown: 'markdown',
  md: 'markdown', mdx: 'markdown', mjs: 'tsx', mts: 'typescript', php: 'php', plist: 'xml', py: 'python', rb: 'ruby', rs: 'rust', scss: 'scss',
  sh: 'shell', sql: 'sql', svelte: 'svelte', svg: 'xml', swift: 'swift', toml: 'toml', ts: 'typescript', tsx: 'tsx', vue: 'vue', xml: 'xml',
  yaml: 'yaml', yml: 'yaml', zsh: 'shell'
}

/** Beyond this the colors cost more than they help, and the text shows without them. */
const MAX_LINES = 10_000
const MAX_LINE = 2_000

const THEME = 'variables'
let loading: Promise<HighlighterCore> | undefined
// The JavaScript engine: the page does not allow WebAssembly.
const highlighter = () =>
  (loading ??= createHighlighterCore({
    themes: [createCssVariablesTheme({ name: THEME, variablePrefix: '--code-' })],
    langs: [],
    engine: createJavaScriptRegexEngine({ forgiving: true })
  }))

export type Token = Pick<ThemedToken, 'content' | 'color'>

/** The colors of a file, a few lines at a time so that a long one does not freeze the screen. */
export async function* highlight(path: string, blocks: string[][]): AsyncGenerator<Token[][]> {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase()
  const language = LANGUAGE[name.slice(name.lastIndexOf('.') + 1)]
  if (!language || blocks.reduce((sum, lines) => sum + lines.length, 0) > MAX_LINES) return
  if (blocks.some((lines) => lines.some((line) => line.length > MAX_LINE))) return
  const shiki = await highlighter()
  const grammar = (await GRAMMARS[language]()).default
  await shiki.loadLanguage(grammar)
  const lang = grammar.at(-1)!.name
  let grammarState: ReturnType<typeof shiki.getLastGrammarState> | undefined
  for (const lines of blocks) {
    const tokens = shiki.codeToTokensBase(lines.join('\n'), { lang, theme: THEME, grammarState })
    grammarState = shiki.getLastGrammarState(tokens)
    yield tokens
    await new Promise((resolve) => setTimeout(resolve))
  }
}
