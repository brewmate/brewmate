import { createContext, useContext } from 'react'
import type { Language } from '../../../shared/i18n'

export const LanguageContext = createContext<Language>('en')

/** Um componente com `memo` chama isto para renderizar de novo quando o idioma muda. */
export const useLanguage = (): Language => useContext(LanguageContext)
