import { memo, useEffect, useMemo, useRef, useState } from 'react'
import type { Token } from '../../lib/highlight'

/** Lines drawn together. The browser skips the blocks that are out of sight. */
const BLOCK = 100
const LINE_HEIGHT = 20

type Props = {
  path: string
  text: string
  line?: number
  /** Changes each time the person asks for the line, even if it is the same one. */
  asked?: number
}

/** The code of a file, only to read. */
export function CodeView({ path, text, line, asked }: Props) {
  const view = useRef<HTMLDivElement>(null)
  const blocks = useMemo(() => {
    const lines = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
    return Array.from({ length: Math.ceil(lines.length / BLOCK) }, (_, index) => lines.slice(index * BLOCK, (index + 1) * BLOCK))
  }, [text])
  const width = useMemo(() => blocks.reduce((max, lines) => lines.reduce((max, line) => Math.max(max, line.length), max), 0), [blocks])
  const [colored, setColored] = useState<{ blocks: string[][]; tokens: Token[][][] }>()

  useEffect(() => {
    let stale = false
    const color = async () => {
      // Most threads never open code, and the highlighter is large.
      const { highlight } = await import('../../lib/highlight')
      const tokens: Token[][][] = []
      for await (const block of highlight(path, blocks)) {
        if (stale) return
        tokens.push(block)
        setColored({ blocks, tokens: [...tokens] })
      }
    }
    // Without colors the text is still there.
    color().catch((error: unknown) => console.error('Could not color the code', error))
    return () => {
      stale = true
    }
  }, [path, blocks])

  useEffect(() => {
    if (line) view.current?.querySelector(`[data-line="${line}"]`)?.scrollIntoView({ block: 'center' })
  }, [line, asked])

  const digits = String(blocks.length * BLOCK).length
  return (
    <div ref={view} className="code-view" style={{ '--digits': `${digits}ch`, minWidth: `calc(${width}ch + ${digits}ch + 48px)` } as React.CSSProperties}>
      {blocks.map((lines, index) => (
        <Block
          key={index}
          first={index * BLOCK + 1}
          lines={lines}
          tokens={colored?.blocks === blocks ? colored.tokens[index] : undefined}
          marked={line && Math.floor((line - 1) / BLOCK) === index ? line : undefined}
        />
      ))}
    </div>
  )
}

const Block = memo(function Block({ first, lines, tokens, marked }: { first: number; lines: string[]; tokens?: Token[][]; marked?: number }) {
  return (
    <div className="code-lines" style={{ containIntrinsicBlockSize: lines.length * LINE_HEIGHT }}>
      {lines.map((text, index) => {
        const number = first + index
        return (
          <div key={index} data-line={number} className={number === marked ? 'marked' : undefined}>
            {text === '' ? <br /> : (tokens?.[index]?.map(({ content, color }, position) => <span key={position} style={{ color }}>{content}</span>) ?? text)}
          </div>
        )
      })}
    </div>
  )
})
