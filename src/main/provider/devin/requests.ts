import type { ShownTool } from '../acp-session'
import type { Ask } from '../acp/ask'
import type { PermissionOption, PermissionParams } from '../acp/protocol'
import { t } from '../../../shared/i18n'

/** Aprovar um plano não pode ligar o modo que libera tudo. */
const isBypass = ({ optionId }: PermissionOption): boolean => /bypass/i.test(optionId)

/** O Devin também oferece liberar pelo projeto ou para sempre; ele grava isso em disco, então o app não oferece. */
export function permissionAsk({ options }: PermissionParams, { name, input }: ShownTool, id: string): Ask {
  const cancel = { outcome: { outcome: 'cancelled' } }
  const select = (option: PermissionOption | undefined) =>
    option ? { outcome: { outcome: 'selected', optionId: option.optionId } } : cancel
  const allow = options.find((option) => option.kind === 'allow_once' && !isBypass(option))
  const reject = options.find(({ kind }) => kind === 'reject_once')
  if (!allow || Object.values(input).every((value) => !value)) {
    return { result: select(reject), notice: t('I denied a Devin request that did not say what it was going to do.') }
  }
  return {
    prompt: { kind: 'approval', id, toolName: name, input },
    respond: (answer) => select(answer.type === 'allow' ? allow : reject),
    cancel
  }
}
