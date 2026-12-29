import { DEFAULT_SETTINGS } from '../../../shared/types'
import type { AppEvent, AppState, Conversation, ConversationEvent, Summary } from '../../../shared/types'

export type State = AppState & {
  /** Thread aberta; `null` mostra a caixa de entrada ou a tela de nova thread. */
  openId: string | null
  /** Sem thread aberta, mostra a caixa de entrada em vez da tela de nova thread. */
  inbox: boolean
  /** O mesmo, com a tela de pull requests. */
  pulls: boolean
  /** O mesmo, com o quadro de todos os projetos. */
  boards: boolean
  /** O mesmo, com as tarefas agendadas. */
  scheduled: boolean
  open: Conversation | null
  /** A thread ao lado, com a tela dividida. A ativa é sempre `openId`: focar a outra troca as duas de papel. */
  sideId: string | null
  side: Conversation | null
  /** A do lado está à esquerda da ativa. Muda junto com o foco, para nenhuma sair do lugar. */
  sideFirst: boolean
  /** Terminaram enquanto outra thread estava aberta. */
  unread: ReadonlySet<string>
}

export type Action =
  | { type: 'init'; state: AppState }
  | { type: 'project'; cwd: string }
  | { type: 'draft' }
  | { type: 'inbox' }
  | { type: 'pulls' }
  | { type: 'boards' }
  | { type: 'scheduled' }
  | { type: 'unread'; id: string }
  | { type: 'open'; id: string }
  /** Abre ao lado da ativa. */
  | { type: 'split'; id: string }
  /** Abre à esquerda ou à direita, no lugar da que estiver ali. */
  | { type: 'place'; id: string; side: 'left' | 'right' }
  | { type: 'focusSide' }
  | { type: 'closePane'; id: string }
  | { type: 'loaded'; conversation: Conversation }
  | { type: 'event'; event: AppEvent }

export const initialState: State = {
  projects: [],
  conversations: [],
  tasks: [],
  routines: [],
  columns: [],
  bots: [],
  settings: DEFAULT_SETTINGS,
  gateways: {},
  systemLanguage: 'en',
  version: '',
  openId: null,
  inbox: false,
  pulls: false,
  boards: false,
  scheduled: false,
  open: null,
  sideId: null,
  side: null,
  sideFirst: false,
  unread: new Set()
}

export function reduce(state: State, action: Action): State {
  switch (action.type) {
    case 'init':
      return { ...state, ...action.state }
    case 'project':
      return state.projects.includes(action.cwd)
        ? state
        : { ...state, projects: [...state.projects, action.cwd] }
    case 'draft':
      return { ...state, openId: null, inbox: false, pulls: false, boards: false, scheduled: false, open: null }
    case 'unread':
      return { ...state, unread: new Set([...state.unread, action.id]) }
    case 'inbox':
      return { ...state, openId: null, inbox: true, pulls: false, boards: false, scheduled: false, open: null }
    case 'pulls':
      return { ...state, openId: null, inbox: false, pulls: true, boards: false, scheduled: false, open: null }
    case 'boards':
      return { ...state, openId: null, inbox: false, pulls: false, boards: true, scheduled: false, open: null }
    case 'scheduled':
      return { ...state, openId: null, inbox: false, pulls: false, boards: false, scheduled: true, open: null }
    case 'open': {
      if (action.id === state.openId) return state
      if (action.id === state.sideId) return state.openId ? swap(state) : read(promote(state), action.id)
      return read({ ...state, openId: action.id, open: null }, action.id, state.sideId)
    }
    case 'split': {
      const { openId, open, sideId } = state
      if (!openId || action.id === openId || action.id === sideId) return reduce(state, { type: 'open', id: action.id })
      return read(
        // Já dividida, a nova entra no lugar da que não estava em foco.
        { ...state, openId: action.id, open: null, sideId: openId, side: open, sideFirst: sideId ? !state.sideFirst : true },
        action.id
      )
    }
    case 'place': {
      const { id } = action
      const { openId, open, sideId, sideFirst } = state
      if (!openId || (id === openId && !sideId)) return reduce(state, { type: 'open', id })
      const placed = { sideFirst: action.side === 'right' }
      // Já à vista, ela só troca de lado.
      if (id === openId) return { ...state, ...placed }
      if (id === sideId) return { ...swap(state), ...placed }
      const replacesActive = sideId !== null && sideFirst === placed.sideFirst
      const kept = replacesActive ? {} : { sideId: openId, side: open }
      return read({ ...state, ...kept, ...placed, openId: id, open: null }, id)
    }
    case 'focusSide':
      return state.openId && state.sideId ? swap(state) : state
    case 'closePane':
      return closePane(state, action.id)
    case 'loaded':
      if (action.conversation.id === state.openId) return { ...state, open: action.conversation }
      return action.conversation.id === state.sideId ? { ...state, side: action.conversation } : state
    case 'event': {
      const { event } = action
      if (event.type === 'focus') return state
      if (event.type === 'bots') return { ...state, bots: event.bots }
      if (event.type === 'tasks') return { ...state, tasks: event.tasks }
      if (event.type === 'columns') return { ...state, columns: event.columns }
      if (event.type === 'routines') return { ...state, routines: event.routines }
      if (event.type === 'settings') return { ...state, settings: event.settings }
      if (event.type === 'gateways') return { ...state, gateways: event.gateways }
      if (event.type === 'update') return { ...state, update: event.update }
      if (event.type === 'removed') {
        const conversations = state.conversations.filter(({ id }) => id !== event.id)
        return closePane({ ...state, conversations }, event.id)
      }
      if (event.type === 'summary') return applySummary(state, event.summary)
      if (state.open?.id === event.id) return { ...state, open: applyEvent(state.open, event.event) }
      return state.side?.id === event.id ? { ...state, side: applyEvent(state.side, event.event) } : state
    }
  }
}

const swap = (state: State): State => ({
  ...state,
  openId: state.sideId,
  open: state.side,
  sideId: state.openId,
  side: state.open,
  sideFirst: !state.sideFirst
})

/** A do lado fica sozinha na tela. */
const promote = (state: State): State => ({ ...state, openId: state.sideId, open: state.side, sideId: null, side: null })

function closePane(state: State, id: string): State {
  if (id === state.sideId) return { ...state, sideId: null, side: null }
  return id === state.openId ? promote(state) : state
}

/** Tira da lista de não lidas o que passou a estar à vista. */
function read(state: State, ...ids: (string | null)[]): State {
  const unread = new Set(state.unread)
  for (const id of ids) if (id) unread.delete(id)
  return { ...state, unread }
}

function applySummary(state: State, summary: Summary): State {
  const previous = state.conversations.find(({ id }) => id === summary.id)
  const finished =
    previous &&
    // A resposta de um bot chama atenção na thread que o chamou, não na dele.
    ((!summary.askedBy && previous.status !== 'idle' && summary.status === 'idle') || (previous.asking && !summary.asking) ||
      // Adiada, voltou na hora marcada.
      (previous.snoozedUntil && !summary.snoozedUntil && !summary.archived))
  return {
    ...state,
    conversations: [summary, ...state.conversations.filter(({ id }) => id !== summary.id)],
    unread:
      finished && summary.id !== state.openId && !(state.openId && summary.id === state.sideId) ? new Set([...state.unread, summary.id]) : state.unread
  }
}

function applyEvent(conversation: Conversation, event: ConversationEvent): Conversation {
  const { items } = conversation
  switch (event.type) {
    case 'item': {
      const known = items.some(({ id }) => id === event.item.id)
      return {
        ...conversation,
        items: known
          ? items.map((item) => (item.id === event.item.id ? event.item : item))
          : [...items, event.item]
      }
    }
    case 'textDelta':
      return {
        ...conversation,
        items: items.map((item) =>
          item.id === event.id && item.kind === 'assistant'
            ? { ...item, text: item.text + event.delta }
            : item
        )
      }
    case 'model':
      return { ...conversation, model: event.model }
    case 'chosenModel':
      return { ...conversation, model: undefined, chosenModel: event.model }
    case 'mode':
      return { ...conversation, mode: event.mode }
    case 'usage':
      return { ...conversation, usage: event.usage }
    case 'prompts':
      return { ...conversation, prompts: event.prompts }
  }
}
