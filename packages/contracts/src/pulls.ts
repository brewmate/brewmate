import type { ImageAttachment, Mention, Mode, Provider } from './types'

export type Checks = 'passing' | 'failing' | 'running'

/** Um pull request na lista. */
export type Pull = {
  /** `dono/repositório`. */
  repo: string
  number: number
  title: string
  url: string
  author: string
  branch: string
  base: string
  state: 'open' | 'merged' | 'closed'
  draft: boolean
  updatedAt: number
  additions: number
  deletions: number
  checks?: Checks
  review?: 'approved' | 'changes' | 'required'
  conflict: boolean
  /** Conversas em linhas do código ainda sem solução. */
  unresolved: number
  /** Alguém pediu a revisão da pessoa. */
  asked: boolean
  /** Projeto do app que é uma cópia deste repositório. */
  cwd?: string
}

export type PullComment = { author: string; text: string; at: number }

/** Uma conversa do PR: numa linha do código, numa revisão ou solta. */
export type PullThread = {
  id: string
  url: string
  path?: string
  line?: number
  resolved: boolean
  /** O veredito, quando é uma revisão. */
  verdict?: 'approved' | 'changes'
  comments: PullComment[]
}

export type PullDetail = {
  body: string
  threads: PullThread[]
  failing: { name: string; url?: string }[]
}

export type PullRef = { repo: string; number: number }

/** Uma thread nova na branch de um PR. */
export type PullPrompt = PullRef & {
  text: string
  /** Conversas que vão junto da mensagem. */
  threads: string[]
  provider: Provider
  mode: Mode
  model?: string
  botId?: string
  images?: ImageAttachment[]
  mentions?: Mention[]
}
