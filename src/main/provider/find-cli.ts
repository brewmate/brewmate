import { execFile } from 'node:child_process'
import { accessSync, constants, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'
import { ENGINES, parseArgs, parseEnv } from '../../shared/agent-config'
import { t } from '../../shared/i18n'
import { PROVIDER_NAME, type Engine, type FoundAgent, type FoundAgents, type Settings } from '../../shared/types'
import { agentEnv } from '../process/env'

const VERSION_MS = 10_000
const DEVIN_APP_BIN = '/Applications/Devin.app/Contents/Resources/app/extensions/windsurf/devin/bin'

let configs: Settings['agents'] = {}

/** O que a pessoa ajustou em cada agente; vale para os próximos processos. */
export function configureAgents(agents: Settings['agents']): void {
  configs = agents
}

/** Onde estes CLIs costumam ser instalados e um app aberto pelo Finder não procura. */
function extraDirs(): string[] {
  const home = homedir()
  const nvm = join(home, '.nvm/versions/node')
  let versions: string[] = []
  try {
    versions = readdirSync(nvm).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
  } catch {
    // Sem nvm.
  }
  return [
    ...['.claude/local', '.grok/bin', '.npm-global/bin', '.bun/bin', '.volta/bin'].map((dir) => join(home, dir)),
    // O app do Devin traz o CLI dentro dele.
    DEVIN_APP_BIN,
    ...versions.map((version) => join(nvm, version, 'bin'))
  ]
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK)
    return statSync(path).isFile()
  } catch {
    return false
  }
}

/** O CLI instalado pelo usuário; `env.PATH` ganha a pasta dele quando preciso. */
function find(engine: Engine, env: Record<string, string>): string | undefined {
  const wanted = (configs[engine]?.command ?? ENGINES[engine].command).replace(/^~(?=\/)/, homedir())
  const path = (env.PATH ?? '').split(delimiter).filter(Boolean)
  // Instalado pelo npm, o CLI é um script que precisa do `node` vizinho.
  const use = (command: string): string => {
    const dir = dirname(command)
    if (!path.includes(dir)) env.PATH = [...path, dir].join(delimiter)
    return command
  }
  if (isAbsolute(wanted)) return isExecutable(wanted) ? use(wanted) : undefined
  // Um caminho relativo dependeria da pasta de cada thread.
  if (/[/\\]/.test(wanted)) return undefined
  const name = process.platform === 'win32' && !wanted.endsWith('.exe') ? `${wanted}.exe` : wanted
  const found = [...path, ...extraDirs()].map((dir) => join(dir, name)).find(isExecutable)
  return found && use(found)
}

function envOf(engine: Engine): Record<string, string> {
  return { ...agentEnv(), ...parseEnv(configs[engine]?.env ?? '') }
}

/** Dá para usar: instalado e ligado nas Configurações. */
export const isAvailable = (engine: Engine): boolean => !configs[engine]?.off && find(engine, envOf(engine)) !== undefined

/** O comando que entra na conta, com o caminho inteiro se o Terminal não acharia o programa. */
export function loginCommand(engine: 'devin'): string {
  const path = find(engine, envOf(engine))
  const found = path?.startsWith(DEVIN_APP_BIN) || configs[engine]?.command ? path : undefined
  return `${found ?? ENGINES[engine].command} auth login`
}

type Launch = { command: string; args: string[]; env: Record<string, string> }

/** Como abrir um agente, já com os ajustes da pessoa; falha dizendo o que instalar ou corrigir. */
export function launch(engine: Engine): Launch
/** O Claude Code no Windows: sem `command`, o SDK usa o que instalou junto do código. */
export function launch(engine: 'claude'): Omit<Launch, 'command'> & { command?: string }
export function launch(engine: Engine): Omit<Launch, 'command'> & { command?: string } {
  const env = envOf(engine)
  const command = find(engine, env)
  const custom = configs[engine]?.command
  if (!command && custom) {
    throw new Error(
      t('Could not run `{command}`, the command set for {name}. Fix it in Settings, Agents, and send the message again.', {
        command: custom,
        name: PROVIDER_NAME[engine]
      })
    )
  }
  if (!command && !(engine === 'claude' && process.platform === 'win32')) throw new Error(MISSING[engine]())
  return { command, args: parseArgs(configs[engine]?.args ?? '') ?? [], env }
}

const MISSING: Record<Engine, () => string> = {
  claude: () =>
    t('Could not find Claude Code. Install it with `curl -fsSL https://claude.ai/install.sh | bash`, run `claude` in the Terminal to sign in and send the message again.'),
  codex: () =>
    t('Could not find the Codex CLI. Install it with `npm install -g @openai/codex`, run `codex login` in the Terminal and send the message again.'),
  grok: () =>
    t('Could not find the Grok CLI. Install it with `curl -fsSL https://x.ai/cli/install.sh | bash`, run `grok login` in the Terminal and send the message again.'),
  devin: () =>
    t('Could not find the Devin CLI. Install it with `curl -fsSL https://cli.devin.ai/install.sh | bash`, run `devin auth login` in the Terminal and send the message again.')
}

/** Os agentes instalados neste computador, com a versão de cada um. */
export async function detectAgents(): Promise<FoundAgents> {
  const found = await Promise.all(
    (Object.keys(ENGINES) as Engine[]).map(async (engine): Promise<[Engine, FoundAgent][]> => {
      const env = envOf(engine)
      const path = find(engine, env)
      if (!path) return []
      const version = await new Promise<string | undefined>((resolve) =>
        execFile(path, ['--version'], { env, cwd: homedir(), timeout: VERSION_MS }, (error, stdout) =>
          resolve(error ? undefined : /\d+\.\d+[\w.-]*/.exec(stdout)?.[0])
        )
      )
      return [[engine, { path, ...(version && { version }) }]]
    })
  )
  return Object.fromEntries(found.flat())
}
