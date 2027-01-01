import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Play } from 'lucide-react'
import { createContext, isValidElement, useContext, type ReactNode } from 'react'
import { isFile } from '../../lib/refs'
import { relativeTo, Workspace } from '../../state/workspace'
import { t } from '../../../../shared/i18n'
import { Button } from '../ui/Button'
import { CodeBlock } from '../ui/CodeBlock'

/** The languages that the shell of the terminal understands. */
const SHELL = /^(?:bash|sh|zsh|shell)$/i

/** `arriving`: the text is still being written, so a command may be cut in half. */
type Running = { onRun?: (code: string) => void; arriving?: boolean }
const RunningContext = createContext<Running>({})

/** O texto do agente, com Markdown. Só com `onRun` os blocos de shell podem ser executados. */
export function Prose({ text, onRun, arriving }: { text: string } & Running) {
  return (
    <RunningContext value={{ onRun, arriving }}>
      <div className="prose">
        <Markdown
          remarkPlugins={[remarkGfm]}
          components={{
            a: ({ href, children }) => (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            ),
            code: Code,
            pre: Pre,
            // Uma tabela larga rola sozinha, sem alargar a thread.
            table: ({ children }) => (
              <div className="table-scroll">
                <table>{children}</table>
              </div>
            )
          }}
        >
          {text}
        </Markdown>
      </div>
    </RunningContext>
  )
}

function Pre({ children }: { children?: ReactNode }) {
  const { onRun, arriving } = useContext(RunningContext)
  if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return <pre>{children}</pre>
  const code = String(children.props.children ?? '').replace(/\n$/, '')
  const language = /language-(\S+)/.exec(children.props.className ?? '')?.[1]
  return (
    <CodeBlock
      code={code}
      language={language}
      actions={
        onRun &&
        SHELL.test(language ?? '') && (
          <Button variant="ghost" disabled={arriving} title={arriving ? t('Wait for the message to finish') : t('Runs in your terminal')} onClick={() => onRun(code)}>
            <Play /> {t('Run code')}
          </Button>
        )
      }
    />
  )
}

/** Um arquivo citado ganha cor, e o da pasta abre ao lado, na linha citada. */
function Code({ className, children }: { className?: string; children?: ReactNode }) {
  const { cwd, showFile } = useContext(Workspace)
  if (typeof children !== 'string' || !isFile(children)) return <code className={className}>{children}</code>
  const [, name, line] = /^@?(.*?)(?::(\d+)[\d:-]*)?$/.exec(children)!
  const path = relativeTo(cwd, name!.replace(/^\.\//, ''))
  if (!cwd || /^(?:[/~]|\.\.\/)/.test(path)) return <code className="ref file">{children}</code>
  return (
    <button className="document-link" onClick={() => showFile(path, line ? Number(line) : undefined)}>
      <code className="ref file">{children}</code>
    </button>
  )
}
