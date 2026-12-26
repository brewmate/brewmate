import { useEffect, useState } from 'react'
import { duration } from '../../lib/format'
import { Matrix } from '../ui/Matrix'
import { markOf, TOOL_LABEL } from '../../lib/tools'
import { t } from '../../../../shared/i18n'

/** `since`: quando o turno começou. `tool`: a ferramenta em uso agora. */
export function Working({ since, tool }: { since: number; tool?: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const label = tool && TOOL_LABEL[tool]?.running
  return (
    <p className="working">
      <Matrix mark={tool ? markOf(tool) : 'think'} /> {t(label || 'Working')} <span className="muted">{duration(now - since)}</span>
    </p>
  )
}
