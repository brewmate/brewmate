import { accessSync, chmodSync, constants } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import * as pty from 'node-pty'
import type { TerminalEvent, TerminalSnapshot } from '../../shared/types'
import { agentEnv, unpacked } from '../process/env'

const MAX_BUFFER = 200_000
/** Intervalo mínimo entre envios à tela: um comando que imprime muito chega em milhares de pedaços. */
const FLUSH_MS = 8

type Terminal = {
  process?: pty.IPty
  buffer: string
  next: number
  exited?: number
  /** O que chegou desde o último envio. */
  pending: string
  timer?: NodeJS.Timeout
}

/** Um shell por conversa. Continua rodando com o painel fechado. */
export class Terminals {
  private readonly terminals = new Map<string, Terminal>()

  constructor(private readonly emit: (event: TerminalEvent) => void) {}

  open(id: string, cwd: string, cols: number, rows: number): TerminalSnapshot {
    let terminal = this.terminals.get(id)
    // Um shell que terminou dá lugar a um novo quando o painel reabre.
    if (!terminal || terminal.exited !== undefined) {
      terminal = this.spawn(id, cwd, size(cols, 80), size(rows, 24))
    } else {
      this.resize(id, cols, rows)
    }
    // A foto já traz o que está pendente; enviado depois, apareceria duas vezes.
    this.flush(id, terminal)
    const { buffer, next, exited } = terminal
    return { buffer: buffer.slice(-MAX_BUFFER), next, exited }
  }

  write(id: string, data: string): void {
    this.terminals.get(id)?.process?.write(data)
  }

  resize(id: string, cols: number, rows: number): void {
    const running = this.terminals.get(id)?.process
    if (running) running.resize(size(cols, running.cols), size(rows, running.rows))
  }

  close(id: string): void {
    const terminal = this.terminals.get(id)
    this.terminals.delete(id)
    clearTimeout(terminal?.timer)
    if (!terminal?.process) return
    const { pid } = terminal.process
    try {
      // O shell lidera o próprio grupo: o sinal alcança o que ele iniciou.
      process.kill(-pid, 'SIGHUP')
    } catch {
      terminal.process.kill()
    }
  }

  closeAll(): void {
    for (const id of [...this.terminals.keys()]) this.close(id)
  }

  private spawn(id: string, cwd: string, cols: number, rows: number): Terminal {
    ensureHelper()
    const env = { ...agentEnv(), TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'Brewmate' }
    const shell = process.env.SHELL || '/bin/zsh'
    const child = pty.spawn(shell, ['-l'], { name: 'xterm-256color', cwd, cols, rows, env })
    const terminal: Terminal = { process: child, buffer: '', next: 0, pending: '' }
    this.terminals.set(id, terminal)
    child.onData((data) => {
      if (this.terminals.get(id) !== terminal) return
      terminal.buffer += data
      // Cortar a cada pedaço copiaria o histórico inteiro toda vez.
      if (terminal.buffer.length > MAX_BUFFER * 2) terminal.buffer = terminal.buffer.slice(-MAX_BUFFER)
      terminal.pending += data
      // O primeiro pedaço segue na hora, para o que a pessoa digita aparecer sem atraso.
      if (!terminal.timer) this.flush(id, terminal)
    })
    child.onExit(({ exitCode }) => {
      if (this.terminals.get(id) !== terminal) return
      this.flush(id, terminal)
      terminal.exited = exitCode
      terminal.process = undefined
      this.emit({ id, exited: exitCode })
    })
    return terminal
  }

  private flush(id: string, terminal: Terminal): void {
    clearTimeout(terminal.timer)
    terminal.timer = undefined
    if (!terminal.pending) return
    this.emit({ id, data: terminal.pending, seq: terminal.next++ })
    terminal.pending = ''
    terminal.timer = setTimeout(() => this.flush(id, terminal), FLUSH_MS)
  }
}

function size(value: number, fallback: number): number {
  return Number.isInteger(value) && value > 0 && value < 1000 ? value : fallback
}

let helperReady = false

/** O pacote do node-pty entrega o auxiliar do macOS sem permissão de execução. */
function ensureHelper(): void {
  if (helperReady || process.platform !== 'darwin') return
  const root = dirname(createRequire(import.meta.url).resolve('node-pty/package.json'))
  const helper = unpacked(join(root, 'prebuilds', `darwin-${process.arch}`, 'spawn-helper'))
  try {
    // Aberto direto do DMG, o app não pode gravar; se já dá para executar, não há o que mudar.
    accessSync(helper, constants.X_OK)
  } catch {
    chmodSync(helper, 0o755)
  }
  helperReady = true
}
