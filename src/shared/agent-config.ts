import type { AgentConfig, Engine } from './types'

/** Os agentes que o app abre, com o que é preciso para instalar e entrar em cada um. */
export const ENGINES: Record<Engine, { command: string; install: string }> = {
  claude: { command: 'claude', install: 'curl -fsSL https://claude.ai/install.sh | bash' },
  codex: { command: 'codex', install: 'npm install -g @openai/codex' },
  grok: { command: 'grok', install: 'curl -fsSL https://x.ai/cli/install.sh | bash' },
  devin: { command: 'devin', install: 'curl -fsSL https://cli.devin.ai/install.sh | bash' }
}
export const isEngine = (value: unknown): value is Engine => typeof value === 'string' && Object.hasOwn(ENGINES, value)

/** Separa os argumentos como um terminal, com aspas e `\`; `undefined` se uma aspa ficou aberta. */
export function parseArgs(text: string): string[] | undefined {
  const args: string[] = []
  let current: string | undefined
  let quote = ''
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!
    if (char === '\\' && quote !== "'" && i + 1 < text.length) current = (current ?? '') + text[++i]
    else if (quote) {
      if (char === quote) quote = ''
      else current += char
    } else if (char === '"' || char === "'") {
      quote = char
      current ??= ''
    } else if (/\s/.test(char)) {
      if (current !== undefined) args.push(current)
      current = undefined
    } else current = (current ?? '') + char
  }
  if (quote) return undefined
  return current === undefined ? args : [...args, current]
}

/** Uma variável `NOME=valor` por linha; `undefined` se alguma linha não é assim. */
export function parseEnv(text: string): Record<string, string> | undefined {
  const env: Record<string, string> = {}
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue
    const match = /^\s*([A-Za-z_]\w*)=(.*)$/.exec(line)
    if (!match) return undefined
    env[match[1]!] = match[2]!.trim()
  }
  return env
}

/** Só o que foi preenchido e dá para usar. */
export function cleanConfig(input: unknown): AgentConfig {
  const { off, command, args, env } = (input ?? {}) as Partial<Record<keyof AgentConfig, unknown>>
  const text = (value: unknown): string => (typeof value === 'string' && !value.includes('\0') ? value.trim() : '')
  const [cleanCommand, cleanArgs, cleanEnv] = [text(command), text(args), text(env)]
  return {
    ...(off === true && { off }),
    ...(cleanCommand && { command: cleanCommand }),
    ...(cleanArgs && parseArgs(cleanArgs) && { args: cleanArgs }),
    ...(cleanEnv && parseEnv(cleanEnv) && { env: cleanEnv })
  }
}
