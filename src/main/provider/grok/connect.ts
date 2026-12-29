import { AppServer, type Cli } from '../codex/app-server'
import { launch } from '../find-cli'

/** Um processo só desta thread, que não se atualiza sozinho no meio do trabalho. */
const GROK: Cli = {
  name: 'Grok',
  args: ['--no-auto-update', 'agent', '--no-leader', 'stdio'],
  envelope: { jsonrpc: '2.0' }
}

export function startGrok(cwd: string, handlers: ConstructorParameters<typeof AppServer>[3]): AppServer {
  const { command, args, env } = launch('grok')
  return new AppServer(command, cwd, env, handlers, { ...GROK, args: [...args, ...GROK.args] })
}
