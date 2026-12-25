import { useEffect, useState } from 'react'
import { duration } from '../../lib/format'
import { Matrix } from '../ui/Matrix'
import { t } from '../../../../shared/i18n'

/** `since`: quando o turno começou. */
export function Working({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  return (
    <p className="working">
      <Matrix /> {t('Working')} <span className="muted">{duration(now - since)}</span>
    </p>
  )
}
