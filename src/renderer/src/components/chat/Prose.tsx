import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { isFile } from '../../lib/refs'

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
          code: ({ className, children }) => (
            <code className={typeof children === 'string' && isFile(children) ? 'ref file' : className}>{children}</code>
          ),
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
