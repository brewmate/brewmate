import type { ChatItem } from '../../../shared/types'
import type { Label } from '../../../shared/i18n'
import type { Mark } from '../components/ui/Matrix'

type ToolStatus = Extract<ChatItem, { kind: 'tool' }>['status']

const verb = (running: Label, done: Label, error: Label): Record<ToolStatus, Label> => ({ running, done, error })
const EDIT = verb('Editing', 'Edited', 'Edit')
const SEARCH = verb('Searching', 'Searched', 'Search')

/** O que cada ferramenta faz; as outras aparecem com o próprio nome. */
export const TOOL_LABEL: Record<string, Record<ToolStatus, Label>> = {
  Bash: verb('Running', 'Ran', 'Run'),
  Edit: EDIT,
  NotebookEdit: EDIT,
  Patch: EDIT,
  Write: verb('Writing', 'Wrote', 'Write'),
  Read: verb('Reading', 'Read|past', 'Read'),
  Grep: SEARCH,
  Glob: SEARCH,
  WebSearch: verb('Searching the web', 'Searched the web', 'Search the web'),
  WebFetch: verb('Opening', 'Opened', 'Open'),
  ExitPlanMode: verb('Proposing a plan', 'Proposed a plan', 'Propose a plan'),
  AskUserQuestion: verb('Asking', 'Asked', 'Ask')
}

const TOOL_MARK: Record<string, Mark> = {
  Bash: 'run',
  Edit: 'edit',
  NotebookEdit: 'edit',
  Write: 'edit',
  Patch: 'edit',
  Read: 'search',
  Grep: 'search',
  Glob: 'search',
  WebFetch: 'search',
  WebSearch: 'search',
  AskUserQuestion: 'ask'
}

export const markOf = (tool: string): Mark => TOOL_MARK[tool] ?? 'think'
