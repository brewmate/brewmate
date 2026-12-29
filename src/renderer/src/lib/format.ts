import { isBotFolder } from '../../../shared/bot-files'
import { t } from '../../../shared/i18n'

export const folderName = (path: string): string =>
  isBotFolder(path) ? t('No project') : path.split(/[\\/]/).filter(Boolean).at(-1) ?? path

export function ago(time: number, now: number): string {
  const minutes = Math.floor((now - time) / 60_000)
  if (minutes < 1) return t('now')
  if (minutes < 60) return `${minutes}min`
  if (minutes < 60 * 24) return `${Math.floor(minutes / 60)}h`
  return `${Math.floor(minutes / (60 * 24))}d`
}

export function duration(ms: number): string {
  const seconds = Math.max(1, Math.round(ms / 1000))
  const minutes = Math.floor(seconds / 60)
  if (minutes === 0) return `${seconds}s`
  if (minutes < 60) return `${minutes}min ${seconds % 60}s`
  return `${Math.floor(minutes / 60)}h ${minutes % 60}min`
}

/** Tira o prefixo que o Electron põe nos erros que vêm do processo principal. */
export const errorMessage = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (?:\w*Error: )?/,
    ''
  )

export const IS_MAC = navigator.platform.startsWith('Mac')
export const TERMINAL_KEY = IS_MAC ? '⌃`' : 'Ctrl+`'
