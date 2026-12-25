import { isBotFolder } from '../../../shared/bot-files'
import { folderName } from '../lib/format'

export function ProjectBadge({ cwd }: { cwd: string }) {
  // Sem projeto, quem identifica a thread é o bot.
  if (isBotFolder(cwd)) return null
  const name = folderName(cwd)
  const words = name.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const initials = words.length > 1 ? words[0]![0]! + words[1]![0]! : name.slice(0, 2)
  let hue = 0
  for (const char of cwd) hue = (hue * 31 + char.charCodeAt(0)) % 360
  return (
    <span className="badge" style={{ '--hue': hue } as React.CSSProperties} aria-hidden>
      {initials.toUpperCase()}
    </span>
  )
}
