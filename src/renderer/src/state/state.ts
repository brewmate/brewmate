import { DEFAULT_SETTINGS } from '../../../shared/types'
import type { AppEvent, AppState, Conversation, ConversationEvent, Summary } from '../../../shared/types'

export type State = AppState & {
  /** Thread aberta; `null` mostra a caixa de entrada ou a tela de nova thread. */
  openId: string | null
  /** Sem thread aberta, mostra a caixa de entrada em vez da tela de nova thread. */
  inbox: boolean
  /** O mesmo, com a tela de pull requests. */
  pulls: boolean
  open: Conversation | null
  /** Terminaram enquanto outra thread estava aberta. */
  unread: ReadonlySet<string>
}

export type Action =
  | { type: 'init'; state: AppState }
  | { type: 'project'; cwd: string }
  | { type: 'draft' }
  | { type: 'inbox' }
  | { type: 'pulls' }
  | { type: 'unread'; id: string }
  | { type: 'open'; id: string }
  | { type: 'loaded'; conversation: Conversation }
  | { type: 'event'; event: AppEvent }

export const initialState: State = {
  projects: [],
  conversations: [],
  bots: [],
  settings: DEFAULT_SETTINGS,
  gateways: {},
  systemLanguage: 'en',
  version: '',
  openId: null,
  inbox: false,
  pulls: false,
  open: null,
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
      return { ...state, openId: null, inbox: false, pulls: false, open: null }
    case 'unread':
      return { ...state, unread: new Set([...state.unread, action.id]) }
    case 'inbox':
      return { ...state, openId: null, inbox: true, pulls: false, open: null }
    case 'pulls':
      return { ...state, openId: null, inbox: false, pulls: true, open: null }
    case 'open': {
      if (action.id === state.openId) return state
      const unread = new Set(state.unread)
      unread.delete(action.id)
      return { ...state, openId: action.id, open: null, unread }
    }
    case 'loaded':
      return action.conversation.id === state.openId
        ? { ...state, open: action.conversation }
        : state
    case 'event': {
      const { event } = action
      if (event.type === 'focus') return state
      if (event.type === 'bots') return { ...state, bots: event.bots }
      if (event.type === 'settings') return { ...state, settings: event.settings }
      if (event.type === 'gateways') return { ...state, gateways: event.gateways }
      if (event.type === 'update') return { ...state, update: event.update }
      if (event.type === 'removed') {
        const conversations = state.conversations.filter(({ id }) => id !== event.id)
        const closed = state.openId === event.id
        return { ...state, conversations, ...(closed && { openId: null, open: null }) }
      }
      if (event.type === 'summary') return applySummary(state, event.summary)
      return state.open?.id === event.id
        ? { ...state, open: applyEvent(state.open, event.event) }
        : state
    }
  }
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
      finished && summary.id !== state.openId ? new Set([...state.unread, summary.id]) : state.unread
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
