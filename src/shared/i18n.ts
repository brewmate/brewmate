import { pt } from './pt'
import type { Language } from '@brewmate/contracts/types'

/** Todo texto do app, em inglês. O português vem de `pt.ts`. */
export type Text = keyof typeof pt

type Names<T extends string> = T extends `${string}{${infer Name}}${infer Rest}` ? Name | Names<Rest> : never
/** Um texto sem valores para preencher, como os das tabelas de nomes. */
export type Label = { [T in Text]: [Names<T>] extends [never] ? T : never }[Text]

/** Só compila se cada tradução preenche os mesmos valores que o texto em inglês. */
type Mismatch = {
  [T in Text]: [Names<T>, Names<(typeof pt)[T]>] extends [Names<(typeof pt)[T]>, Names<T>] ? never : T
}[Text]
type None<T extends never> = T
export type SameValues = None<Mismatch>

let language: Language = 'en'

export const getLanguage = (): Language => language
/** O idioma no formato que `Intl` entende. */
export const locale = (): string => (language === 'pt' ? 'pt-BR' : 'en-US')

export const setLanguage = (next: Language): void => {
  language = next
}

/** Português para quem usa o sistema em português; inglês para os outros. */
export const languageOf = (tag: string | undefined): Language => (tag?.toLowerCase().startsWith('pt') ? 'pt' : 'en')

/**
 * O texto no idioma atual. O que vem depois de `|` só separa textos iguais em inglês que
 * mudam em português, e não aparece.
 */
export function t<T extends Text>(
  text: T,
  ...[values]: [Names<T>] extends [never] ? [] : [Record<Names<T>, string | number>]
): string {
  const found: string = language === 'pt' ? pt[text] : text.replace(/\|\w+$/, '')
  if (!values) return found
  return found.replace(/\{(\w+)\}/g, (whole, name: string) => String((values as Record<string, string | number>)[name] ?? whole))
}
