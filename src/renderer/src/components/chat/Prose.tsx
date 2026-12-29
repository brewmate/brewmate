import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useContext, type ReactNode } from 'react'
import { isMarkdown } from '../../../../shared/documents'
import { isFile } from '../../lib/refs'
import { relativeTo, Workspace } from '../../state/workspace'

/** O texto do agente, com Markdown. */
export function Prose({ text }: { text: string }) {
  return (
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
  )
}

/** Um arquivo citado ganha cor; um Markdown da pasta abre ao lado. */
function Code({ className, children }: { className?: string; children?: ReactNode }) {
  const { cwd, showDocument } = useContext(Workspace)
  if (typeof children !== 'string' || !isFile(children)) return <code className={className}>{children}</code>
  const path = relativeTo(cwd, children.replace(/^@|:[\d:-]+$/g, '').replace(/^\.\//, ''))
  if (!cwd || !isMarkdown(path) || path.startsWith('/')) return <code className="ref file">{children}</code>
  return (
    <button className="document-link" onClick={() => showDocument(path)}>
      <code className="ref file">{children}</code>
    </button>
  )
}
