import { FileText } from 'lucide-react'
import { useContext } from 'react'
import { headingOf } from '../../../../shared/documents'
import { t } from '../../../../shared/i18n'
import { Workspace } from '../../state/workspace'

/** O plano na conversa: só o título, que abre o texto inteiro ao lado. */
export function PlanCard({ id, text }: { id: string; text: string }) {
  const { showDocument } = useContext(Workspace)
  const heading = headingOf(text)
  return (
    <button className="plan-card" onClick={() => showDocument(id)}>
      <FileText />
      <span className="truncate">{heading ?? t('Plan')}</span>
      <small>{t('Open the plan')}</small>
    </button>
  )
}
