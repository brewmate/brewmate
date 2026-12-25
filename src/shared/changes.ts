export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed' | 'untracked'

export type FileChange = {
  /** Relativo à pasta da thread. */
  path: string
  oldPath?: string
  status: FileStatus
  /** Ausentes quando não dá para contar (binário, grande demais). */
  additions?: number
  deletions?: number
  binary: boolean
  /** Explica por que falta conteúdo ou contagem. */
  note?: string
}

export type Changes =
  | {
      state: 'ok'
      files: FileChange[]
      additions: number
      deletions: number
      /** Arquivos alterados que ficaram fora da lista. */
      omitted: number
      /** A comparação é com o último commit (ou com o nada, num repositório sem commits). */
      sinceHead: boolean
    }
  | { state: 'not-repo' }
  | { state: 'error'; message: string }

export type DiffLine = {
  type: 'add' | 'del' | 'context' | 'meta'
  old?: number
  new?: number
  text: string
}

export type FileDiff = { hunks: { header: string; lines: DiffLine[] }[]; note?: string }

/** O que falta commitar e enviar. */
export type GitState = {
  uncommitted: number
  /** Ausente com o HEAD destacado. */
  branch?: string
  remote?: string
  /** Commits que o remoto ainda não tem. */
  ahead: number
  canOpenPullRequest?: boolean
}
