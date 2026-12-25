import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import type { VoiceEvent } from '../../shared/types'
import { t, type Label } from '../../shared/i18n'

/** Depois do fim do áudio, a última frase chega em bem menos que isto. */
const FINISH_MS = 10_000

const REASON: Record<string, Label> = {
  locale: 'macOS does not transcribe this language.',
  download: 'Could not download the language. Check your connection and try again.'
}

/** O ditado: um processo por fala, que transcreve no próprio Mac o áudio que a tela capta. */
export class Voice {
  private child: ChildProcessWithoutNullStreams | undefined
  private known: Promise<string[]> | undefined

  constructor(
    private readonly binary: string,
    private readonly emit: (event: VoiceEvent) => void
  ) {}

  /** Os idiomas que este Mac transcreve; nenhum quando ele não tem o recurso. */
  locales(): Promise<string[]> {
    this.known ??= new Promise((resolve) => {
      execFile(this.binary, ['locales'], { timeout: FINISH_MS }, (error, stdout) => {
        try {
          resolve(error ? [] : (JSON.parse(stdout) as { locales: string[] }).locales)
        } catch {
          resolve([])
        }
      })
    })
    return this.known
  }

  start(locale: string): void {
    this.cancel()
    const child = spawn(this.binary, [locale], { stdio: 'pipe' })
    this.child = child
    let buffer = ''
    let error: string | undefined
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      const lines = (buffer + chunk).split('\n')
      buffer = lines.pop()!
      for (const line of lines) {
        const message = JSON.parse(line) as VoiceEvent | { type: 'error'; code: string; detail?: string }
        if (message.type === 'error') {
          console.error('Dictation failed:', message.code, message.detail)
          error = t(REASON[message.code] ?? 'The transcription stopped. Try again.')
        } else if (this.child === child) this.emit(message)
      }
    })
    child.stderr.resume()
    // Escrever num processo que acabou de sair não pode derrubar o app.
    child.stdin.on('error', () => {})
    const ended = (failed: boolean): void => {
      if (this.child !== child) return
      this.child = undefined
      this.emit({ type: 'end', error: error ?? (failed ? t('The transcription stopped. Try again.') : undefined) })
    }
    child.on('error', () => ended(true))
    child.on('close', (code) => ended(code !== 0))
  }

  write(chunk: Uint8Array): void {
    if (this.child?.stdin.writable) this.child.stdin.write(chunk)
  }

  /** Acabou a fala: o que falta transcrever ainda chega, e depois o `end`. */
  finish(): void {
    const child = this.child
    if (!child) return
    child.stdin.end()
    setTimeout(() => child.kill(), FINISH_MS).unref()
  }

  /** Para sem esperar o resto e sem avisar. */
  cancel(): void {
    const child = this.child
    this.child = undefined
    child?.kill()
  }
}
