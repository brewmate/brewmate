import { useEffect, useState } from 'react'
import { duration } from './format'
import { Matrix } from './Matrix'

/** `since`: quando o turno começou. */
export function Working({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <p className="working">
      <Matrix /> Trabalhando <span className="muted">{duration(now - since)}</span>
    </p>
  )
}
