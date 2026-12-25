import { accessSync, constants } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

// Adaptado do Orca (MIT, ver THIRD_PARTY_NOTICES.md): identidade de um agente que tenha
// iniciado este app e que não pode vazar para os agentes que o app inicia.
const PARENT_SESSION_KEYS = [
  'CLAUDECODE',
  'CLAUDE_CODE_CHILD_SESSION',
  'CLAUDE_CODE_SESSION_ID',
  'CLAUDE_CODE_BRIDGE_SESSION_ID',
  'CLAUDE_CODE_HOST_SESSION_ID',
  'CLAUDE_CODE_SESSION_ATTENDED',
  'CLAUDE_CODE_MESSAGING_SOCKET',
  'CLAUDE_CODE_MESSAGING_TOKEN',
  'CLAUDE_CODE_EXECPATH',
  'CLAUDE_CODE_ENTRYPOINT',
  'CLAUDE_CODE_DESKTOP_APP_VERSION',
  'CLAUDE_EFFORT',
  'CLAUDE_PID',
  'CLAUDE_AGENT_SDK_VERSION',
  'CODEX_THREAD_ID',
  'CODEX_SESSION_ID',
  'CODEX_TOOL_CALL_ID',
  'CODEX_VERSION',
  'CODEX_CI',
  'CODEX_PERMISSION_PROFILE',
  'CODEX_APPLY_PATCH_PRESERVE_LINE_ENDINGS',
  'CODEX_PLUGIN_METRICS_OUTPUT',
  'CODEX_WINDOWS_REGISTERED_CORE',
  'GROK_AGENT',
  'GROK_SESSION_ID'
]

// Um app aberto pelo Finder não recebe o PATH do shell.
const EXTRA_BIN_DIRS = [join(homedir(), '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin']

export function agentEnv(source: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(source)) {
    if (value !== undefined && !PARENT_SESSION_KEYS.includes(key)) env[key] = value
  }
  const dirs = (env.PATH ?? '').split(delimiter).filter(Boolean)
  env.PATH = [...new Set([...dirs, ...EXTRA_BIN_DIRS])].join(delimiter)
  return env
}

/** O CLI instalado pelo usuário; sem ele, o SDK usa o executável que traz embutido. */
export function findClaude(env: Record<string, string>): string | undefined {
  if (process.platform === 'win32') return undefined
  for (const dir of (env.PATH ?? '').split(delimiter)) {
    const candidate = join(dir, 'claude')
    try {
      accessSync(candidate, constants.X_OK)
      return candidate
    } catch {
      // Segue para o próximo diretório.
    }
  }
  return undefined
}
