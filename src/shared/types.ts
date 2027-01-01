import type { BoardColumn, ColumnInput } from './columns'
import type { Avatar } from './avatar'
import type { Changes, FileDiff, GitState } from './changes'
import type { Pull, PullDetail, PullPrompt, PullRef } from './pulls'
import type { Task, TaskInput, TaskLabel } from './tasks'

/** Serviço com chave própria, usado pelo Claude Code no lugar da conta da Anthropic. */
export type Gateway = 'vercel' | 'openrouter' | 'opencode'
/** Os programas que trabalham na pasta. */
export type Engine = 'claude' | 'codex' | 'grok' | 'devin'
export type Provider = Engine | Gateway

/** Um serviço roda no Claude Code. */
export const engineOf = (provider: Provider): Engine =>
  provider === 'vercel' || provider === 'openrouter' || provider === 'opencode' ? 'claude' : provider

/** Nome curto, usado nas frases. */
export const PROVIDER_NAME: Record<Provider, string> = {
  claude: 'Claude',
  codex: 'Codex',
  grok: 'Grok',
  devin: 'Devin',
  vercel: 'Vercel',
  openrouter: 'OpenRouter',
  opencode: 'OpenCode'
}

export type GatewayPlan = 'credits' | 'go' | 'pass'
/** O que a tela sabe de um serviço conectado; a chave nunca sai do processo principal. */
export type GatewayInfo = {
  /** O fim da chave, para reconhecê-la. */
  hint: string
  plan?: GatewayPlan
}
export type ConnectedGateways = Partial<Record<Gateway, GatewayInfo>>

/**
 * Quanto o agente faz sem perguntar: `ask` pede tudo, `edits` libera edições no projeto,
 * `plan` só lê até o plano ser aprovado e `auto` deixa um classificador do agente decidir.
 */
export type Mode = 'ask' | 'edits' | 'plan' | 'auto'

export const MODES: Record<Provider, Mode[]> = {
  claude: ['ask', 'edits', 'plan', 'auto'],
  codex: ['ask', 'edits'],
  grok: ['ask', 'edits'],
  // Sem o `ask`: o Devin não tem um modo que pergunte antes de cada edição.
  devin: ['edits', 'auto'],
  // Sem o automático: o classificador dele depende da conta da Anthropic.
  vercel: ['ask', 'edits', 'plan'],
  openrouter: ['ask', 'edits', 'plan'],
  opencode: ['ask', 'edits', 'plan']
}

/** O modo pedido ou, num agente que não o tem, o mais cuidadoso dele. */
export const fitMode = (provider: Provider, mode: Mode): Mode => (MODES[provider].includes(mode) ? mode : MODES[provider][0]!)

export const PROVIDERS = Object.keys(MODES) as Provider[]
export const isProvider = (value: unknown): value is Provider => PROVIDERS.includes(value as Provider)

export type ImageType = 'image/png' | 'image/jpeg'

export type ImageAttachment = {
  type: ImageType
  /** Conteúdo em base64, enviado só ao agente. */
  data: string
  /** Miniatura em `data:` URL, guardada na thread. */
  thumb: string
}

export type SessionStatus = 'idle' | 'running' | 'waiting'

export type ChatItem =
  | { kind: 'user'; id: string; text: string; thumbs?: string[] }
  | { kind: 'assistant'; id: string; text: string }
  | {
      kind: 'tool'
      id: string
      name: string
      input: Record<string, unknown>
      status: 'running' | 'done' | 'error'
      result?: string
      /** Preenchido quando a ferramenta foi chamada por um subagente. */
      parentId?: string
    }
  | { kind: 'notice'; id: string; level: 'info' | 'error'; text: string }
  /** Um bot chamado com `@` nesta thread: ele trabalha na thread dele e responde aqui. */
  | {
      kind: 'bot'
      id: string
      /** A thread em que o bot trabalha. */
      threadId: string
      botId: string
      name: string
      status: 'running' | 'done' | 'error'
      text?: string
      /** O agente desta thread já recebeu a resposta. */
      told?: true
    }
  /** Marca o fim de um turno. */
  | { kind: 'worked'; id: string; ms: number }

export type Question = {
  question: string
  header: string
  multiSelect: boolean
  options: { label: string; description: string }[]
}

export type Prompt =
  | {
      kind: 'approval'
      id: string
      toolName: string
      input: Record<string, unknown>
      title?: string
      description?: string
      reason?: string
      /** O que "Permitir nesta sessão" libera; ausente quando não pode ser oferecido. */
      sessionGrant?: string
    }
  | { kind: 'question'; id: string; questions: Question[] }

export type PromptAnswer =
  | { type: 'allow' }
  | { type: 'allowSession' }
  | { type: 'deny'; feedback?: string }
  | { type: 'answers'; answers: Record<string, string> }

/** Cópia de trabalho própria de uma thread. */
export type Worktree = {
  /** Raiz da worktree; o agente roda na subpasta equivalente à do projeto. */
  path: string
  branch: string
  /** Commit de onde ela partiu. */
  base: string
  /** A branch já existia antes da thread: remover a worktree nunca a apaga. */
  existing?: true
  /** Preenchido depois de removida, com as branches que ficaram. */
  removed?: { kept: string[] }
  /** A pasta sumiu do disco por fora do app. */
  missing?: boolean
}

/** Se o projeto aceita worktree própria, e quantos arquivos ainda não têm commit. */
export type Isolation =
  | {
      available: true
      changes: number
      /** A branch da pasta do projeto; ausente com o HEAD destacado. */
      branch?: string
      /** As outras branches locais, da mexida mais recentemente à mais antiga. */
      branches: { name: string; inUse: boolean }[]
    }
  /** `noGit`: uma pasta comum, em que não há nada a resolver. */
  | { available: false; reason: string; noGit?: true }

/** `hour` usa só os minutos do horário; `week` usa também o dia da semana. */
export type Frequency = 'hour' | 'day' | 'weekday' | 'week'

export type Schedule = {
  id: string
  prompt: string
  every: Frequency
  /** `HH:MM`, no fuso do computador. */
  time: string
  /** 0 é domingo. */
  day: number
  /** Projeto em que a tarefa roda; vazio, ela roda na pasta do próprio bot. */
  cwd: string
  enabled: boolean
  /** O horário mais recente já tratado; o que veio antes não roda mais. */
  since?: number
  /** Thread da última execução. */
  lastId?: string
  /** Por que a última execução não começou. */
  error?: string
}

/** Uma tarefa agendada sem bot, com as próprias escolhas de agente. */
export type Routine = Schedule & { provider: Provider; model?: string; mode: Mode }

export type RoutineInput = Omit<Routine, 'id' | 'since' | 'lastId' | 'error'> & { id?: string }

/** Um agente fixo, com função e memória próprias. */
export type Bot = {
  id: string
  name: string
  /** Ausente nos bots criados antes de haver desenhos. */
  avatar?: Avatar
  /** Quem é e o que faz. */
  role: string
  /** Ausente num bot global. */
  cwd?: string
  provider: Provider
  model?: string
  mode: Mode
  schedules: Schedule[]
  /** A posição que a pessoa deu a ele; ausente, vem depois dos que têm uma. */
  order?: number
}

export type BotInput = Omit<Bot, 'id'> & { id?: string }

/** O que a barra lateral mostra de cada thread. */
export type Summary = {
  id: string
  cwd: string
  /** Onde o agente roda: `cwd` ou a pasta equivalente na worktree. */
  workdir: string
  provider: Provider
  title: string
  updatedAt: number
  /** Fica no topo do grupo dela na barra lateral. */
  pinned?: boolean
  /** Fora da vista até este momento, ou até o agente precisar da pessoa. */
  snoozedUntil?: number
  archived: boolean
  status: SessionStatus
  /** O último turno terminou com erro. */
  failed: boolean
  branch?: string
  worktree?: Worktree
  /** O comando, arquivo ou pergunta que espera a pessoa. */
  waitingFor?: string
  /** O começo da última resposta do agente. */
  preview?: string
  /** Numa revisão, a thread revisada. */
  reviewOf?: string
  /** Na thread de um bot chamado com `@`, a thread que o chamou. */
  askedBy?: string
  /** Um bot está trabalhando a pedido desta thread ou esperando a pessoa. */
  asking?: 'running' | 'waiting'
  botId?: string
  /** A tarefa do quadro que virou esta thread, e a etiqueta dela. */
  taskId?: string
  label?: TaskLabel
  /** A coluna criada pela pessoa em que ela está; pode já ter sido apagada. */
  columnId?: string
}

/** O que o agente informou de uso; o que ele não diz fica ausente. Percentuais de 0 a 100. */
export type Usage = {
  context?: number
  session?: Limit
  week?: Limit
}
/** `resetsAt` em milissegundos. */
export type Limit = { used: number; resetsAt?: number }

export type Conversation = {
  id: string
  /** O modelo que o agente informa estar usando. */
  model?: string
  /** O modelo escolhido pela pessoa; ausente usa o padrão dela. */
  chosenModel?: string
  mode: Mode
  usage: Usage
  items: ChatItem[]
  prompts: Prompt[]
}

export type ConversationEvent =
  | { type: 'item'; item: ChatItem }
  | { type: 'textDelta'; id: string; delta: string }
  | { type: 'model'; model: string }
  | { type: 'chosenModel'; model?: string }
  | { type: 'prompts'; prompts: Prompt[] }
  | { type: 'usage'; usage: Usage }
  | { type: 'mode'; mode: Mode }

/** Algo citado com `@` além de arquivos. */
export type Mention =
  | { kind: 'bot'; id: string }
  | { kind: 'thread'; id: string }
  | { kind: 'project'; cwd: string }

export type CreateOptions = {
  /** Vazio numa thread com um bot e sem projeto: ele trabalha na pasta dele. */
  cwd: string
  provider: Provider
  text: string
  isolate: boolean
  /** Com worktree: abre esta branch existente ou cria uma com este nome. Sem ela, o nome é automático. */
  branch?: { name: string; create: boolean }
  mode: Mode
  /** Trabalha na mesma pasta desta thread, em vez de criar uma worktree. */
  worktreeOf?: string
  botId?: string
  model?: string
  images?: ImageAttachment[]
  /** Threads e projetos citados; o bot vem em `botId`. */
  mentions?: Mention[]
}

/** O que o ditado avisa. Um `partial` troca o anterior; um `final` não muda mais. */
export type VoiceEvent =
  | { type: 'download'; progress: number }
  | { type: 'ready' }
  | { type: 'partial' | 'final'; text: string }
  | { type: 'end'; error?: string }

export type SlashCommand = { name: string; description: string; hint: string }

/** Uma thread ou, antes de ela existir, um projeto ou a pasta de um bot. */
export type Place = { id: string } | { cwd: string } | { botId: string }

export type ModelOption = {
  value: string
  label: string
  description: string
  /** Id completo a que o valor corresponde. */
  resolved?: string
  /** Usá-lo gasta créditos, fora do plano. */
  credits?: boolean
  /** Versão antiga: fica atrás de "Mais modelos". */
  older?: boolean
}

export type AppEvent =
  | { type: 'summary'; summary: Summary }
  | { type: 'conversation'; id: string; event: ConversationEvent }
  /** A pessoa clicou num aviso do sistema. */
  | { type: 'focus'; id: string }
  | { type: 'removed'; id: string }
  | { type: 'bots'; bots: Bot[] }
  | { type: 'tasks'; tasks: Task[] }
  | { type: 'routines'; routines: Routine[] }
  | { type: 'columns'; columns: BoardColumn[] }
  | { type: 'settings'; settings: Settings }
  | { type: 'gateways'; gateways: ConnectedGateways }
  | { type: 'update'; update: Update }

/** Uma versão do app mais nova que a instalada, e a página dela no GitHub. */
export type Update = { version: string; url: string }

export type AppState = {
  projects: string[]
  conversations: Summary[]
  tasks: Task[]
  routines: Routine[]
  /** As colunas criadas pela pessoa, na ordem dos quadros. */
  columns: BoardColumn[]
  bots: Bot[]
  settings: Settings
  gateways: ConnectedGateways
  /** O idioma do computador, para quem não escolheu outro. */
  systemLanguage: Language
  version: string
  update?: Update
}

export type Theme = 'system' | 'light' | 'dark'
export type Language = 'en' | 'pt'

export const ZOOMS = [0.9, 1, 1.1, 1.25]

/** Os ajustes da pessoa para um agente; o que falta segue o normal. */
export type AgentConfig = {
  /** Fora das escolhas de agente. */
  off?: true
  /** Nome ou caminho completo do programa. */
  command?: string
  args?: string
  /** Uma variável `NOME=valor` por linha. */
  env?: string
}
export type FoundAgent = { path: string; version?: string }
export type FoundAgents = Partial<Record<Engine, FoundAgent>>

export type Settings = {
  theme: Theme
  /** `system` segue o idioma do computador. */
  language: 'system' | Language
  /** Escala da interface inteira. */
  zoom: number
  notifications: boolean
  badge: boolean
  /** Como uma thread nova começa. Um bot usa as escolhas dele. */
  provider: Provider
  model?: string
  mode: Mode
  agents: Partial<Record<Engine, AgentConfig>>
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  language: 'system',
  zoom: 1,
  notifications: true,
  badge: true,
  provider: 'claude',
  mode: 'ask',
  agents: {}
}

/** Paths relative to the folder. `partial`: there are more than the app lists. */
export type FileList = { files: string[]; partial: boolean }

/** O que já saiu no terminal e a posição do próximo pedaço, para não repetir nada. */
export type TerminalSnapshot = { buffer: string; next: number; exited?: number }

export type TerminalEvent =
  | { id: string; data: string; seq: number }
  | { id: string; exited: number }

/** Uma confirmação pedida pelo processo principal. */
export type Confirmation = {
  id: string
  message: string
  detail: string
  /** O texto do botão que aceita. */
  confirm: string
  /** Aceitar apaga algo. */
  danger?: boolean
}

export type AdeApi = {
  onQuestion(listener: (question: Confirmation) => void): () => void
  answerQuestion(id: string, yes: boolean): void
  /** Abre o terminal da conversa, ou retoma o que já está rodando. */
  openTerminal(id: string, cols: number, rows: number): Promise<TerminalSnapshot>
  writeTerminal(id: string, data: string): void
  resizeTerminal(id: string, cols: number, rows: number): void
  /** Runs code in the terminal of the thread, opening a shell if needed; fails if another program is running there. */
  runInTerminal(id: string, code: string): Promise<void>
  /** Encerra o shell e o que estiver rodando nele. */
  closeTerminal(id: string): Promise<void>
  onTerminal(listener: (event: TerminalEvent) => void): () => void
  getState(): Promise<AppState>
  /** Abre o seletor de pastas; devolve `null` se a pessoa desistir. */
  addProject(): Promise<string | null>
  /** Cria a thread já com a primeira mensagem e devolve o id. */
  create(options: CreateOptions): Promise<string>
  load(id: string): Promise<Conversation | null>
  /** Os PRs da pessoa e os que esperam a revisão dela, pelo GitHub CLI. */
  listPulls(): Promise<Pull[]>
  readPull(ref: PullRef): Promise<PullDetail>
  /** Abre uma thread na branch do PR e devolve o id. */
  promptPull(prompt: PullPrompt): Promise<string>
  /** Abre o endereço no navegador, só se for do GitHub. */
  openOnGitHub(url: string): Promise<void>
  /** Com um bot citado, quem responde é ele. */
  send(id: string, text: string, images?: ImageAttachment[], mentions?: Mention[]): Promise<void>
  interrupt(id: string): Promise<void>
  answer(id: string, promptId: string, answer: PromptAnswer): Promise<void>
  /** Na tela, arquivar é concluir. */
  setArchived(id: string, archived: boolean): Promise<void>
  rename(id: string, title: string): Promise<void>
  setPinned(id: string, pinned: boolean): Promise<void>
  /** Sem horário, volta agora. */
  snooze(id: string, until?: number): Promise<void>
  /** Quem revisaria esta thread: o outro agente ou, sem ele instalado, o mesmo. */
  reviewer(id: string): Promise<Provider>
  /** Abre a revisão, ou devolve a que já está aberta. */
  review(id: string): Promise<string>
  /** Manda a revisão à thread revisada, conclui a revisão e devolve o id da revisada. */
  applyReview(id: string): Promise<string>
  /** Só para concluídas; pede confirmação e devolve `false` se a pessoa desistir. */
  remove(id: string): Promise<boolean>
  isolation(cwd: string): Promise<Isolation>
  /** Pede confirmação se houver algo a perder; devolve `false` se a pessoa desistir. */
  removeWorktree(id: string): Promise<boolean>
  saveSettings(settings: Settings): Promise<void>
  /** Procura de novo os agentes instalados. */
  detectAgents(): Promise<FoundAgents>
  /** Confere a chave no serviço e a guarda cifrada; também serve para trocá-la. */
  connectGateway(id: Gateway, key: string, plan?: GatewayPlan): Promise<void>
  /** Apaga a chave guardada. */
  disconnectGateway(id: Gateway): Promise<void>
  saveBot(input: BotInput): Promise<string>
  /** Pede confirmação; devolve `false` se a pessoa desistir. */
  removeBot(id: string): Promise<boolean>
  /** Guarda a ordem em que os bots aparecem. */
  reorderBots(ids: string[]): Promise<void>
  /** Cria uma tarefa no quadro ou grava a mudança de uma. */
  saveTask(input: TaskInput): Promise<string>
  /** Pede confirmação; devolve `false` se a pessoa desistir. */
  removeTask(id: string): Promise<boolean>
  /** Guarda a ordem destas tarefas entre si. */
  reorderTasks(ids: string[]): Promise<void>
  /** Abre a thread que faz a tarefa, tira a tarefa do quadro e devolve o id da thread. Numa coluna criada, quem faz é o bot dela. */
  startTask(id: string, columnId?: string): Promise<string>
  /** Cria uma coluna no quadro de um projeto ou grava a mudança de uma. */
  saveColumn(input: ColumnInput): Promise<string>
  /** Pede confirmação; devolve `false` se a pessoa desistir. */
  removeColumn(id: string): Promise<boolean>
  /** Põe a thread numa coluna criada, o que pode chamar o bot dela; sem coluna, ela volta a seguir o próprio estado. */
  moveThread(id: string, columnId?: string): Promise<void>
  /** Cria uma tarefa agendada ou grava a mudança de uma. */
  saveRoutine(input: RoutineInput): Promise<string>
  /** Pede confirmação; devolve `false` se a pessoa desistir. */
  removeRoutine(id: string): Promise<boolean>
  /** Roda agora, fora do horário, e devolve o id da thread. */
  runRoutine(id: string): Promise<string>
  /** Abre o arquivo de memória no editor padrão. */
  openMemory(id: string): Promise<void>
  /** Os idiomas do ditado e o mais provável; nenhum quando este computador não transcreve. */
  voiceLocales(): Promise<{ locales: string[]; preferred: string }>
  /** Começa a transcrever; o áudio vai por `sendVoice` e o texto chega por `onVoice`. */
  startVoice(locale: string): Promise<void>
  /** PCM de 16 bits, mono, 16 kHz. */
  sendVoice(chunk: ArrayBuffer): void
  /** Acabou a fala: o resto do texto chega antes do `end`. */
  finishVoice(): void
  cancelVoice(): void
  onVoice(listener: (event: VoiceEvent) => void): () => void
  /** O Ditado do macOS, com a janela dele, onde o do app não funciona. */
  dictate(): void
  listModels(provider: Provider): Promise<ModelOption[]>
  setModel(id: string, model: string | undefined): Promise<void>
  setMode(id: string, mode: Mode): Promise<void>
  /** Troca o agente de uma thread parada; o novo recebe o histórico com a próxima mensagem. */
  setProvider(id: string, provider: Provider): Promise<void>
  /** Arquivos da pasta, para citar com `@` ou abrir ao lado. */
  listFiles(place: Place): Promise<FileList>
  /** Comandos `/` do agente; vazio quando ele não os informa. */
  listCommands(place: Place, provider: Provider): Promise<SlashCommand[]>
  /** Caminho no disco de um arquivo solto ou escolhido na janela. */
  pathOf(file: File): string
  /** Mudanças do Git na pasta da thread. */
  getChanges(id: string): Promise<Changes>
  getFileDiff(id: string, path: string): Promise<FileDiff>
  /** O texto de um arquivo da pasta da thread. */
  readDocument(id: string, path: string): Promise<string>
  getGitState(id: string): Promise<GitState>
  commit(id: string, message: string): Promise<void>
  push(id: string): Promise<void>
  /** Abre no navegador a página que cria o pull request. */
  openPullRequest(id: string): Promise<void>
  /** Abre no gerenciador de arquivos a pasta em que a thread trabalha. */
  openFolder(id: string): Promise<void>
  onEvent(listener: (event: AppEvent) => void): () => void
}
