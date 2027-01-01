import { GitBranch, X } from 'lucide-react'
import { lazy, Suspense, useContext, useEffect, useMemo, useRef, type RefObject } from 'react'
import { isBotFolder } from '../../../../shared/bot-files'
import type { Changes } from '../../../../shared/changes'
import { editedFiles } from '../../../../shared/edits'
import { t } from '../../../../shared/i18n'
import type { Conversation, Summary } from '../../../../shared/types'
import { ProviderContext } from '../../lib/agents'
import { allTargets } from '../../lib/targets'
import { Workspace } from '../../state/workspace'
import { ProjectBadge } from '../ProjectBadge'
import { AgentPicker } from './AgentPicker'
import { Composer } from './Composer'
import { Details } from './Details'
import { ModelPicker } from './ModelPicker'
import { ModePicker } from './ModePicker'
import { PromptCard } from './PromptCard'
import { ThreadBar } from './ThreadBar'
import { Timeline } from './Timeline'
import { WorktreeBar } from './Worktree'
import { IconButton } from '../ui/Button'

// O xterm é um quarto do código da tela; só é lido quando alguém abre o terminal.
const TerminalPanel = lazy(() => import('../terminal/TerminalPanel').then((module) => ({ default: module.TerminalPanel })))

type Props = {
  summary: Summary
  /** O conteúdo, que chega depois do resumo. */
  open: Conversation | null
  changes?: Changes
  /** O painel que os atalhos, as mudanças e a barra lateral seguem. */
  active: boolean
  /** Há outra thread ao lado. */
  split: boolean
  details: 'auto' | 'open' | 'closed'
  detailsArea: RefObject<HTMLDivElement | null>
  conversations: Summary[]
  projects: string[]
  hasNext: boolean
  /** Ausente, o terminal está fechado. */
  terminal?: { height: number; onHeight: (height: number) => void; onClose: () => void }
  /** Opens the terminal and runs code there. */
  onRun: (code: string) => void
  /** A pessoa clicou ou entrou com o teclado num painel que não era o ativo. */
  onFocus: () => void
  onClose: () => void
  onOpen: (id: string) => void
  onConclude: () => void
  onReopen: () => void
  onNext: () => void
}

/** Uma thread inteira: a conversa, a caixa de mensagem e o terminal. */
export function ThreadPane(props: Props) {
  const { summary, open, changes, active, split, details, detailsArea, conversations, projects, hasNext, terminal } = props
  const { onRun, onFocus, onClose, onOpen, onConclude, onReopen, onNext } = props
  const app = useContext(Workspace)
  const { bots, showChanges } = app
  const { id, cwd, workdir } = summary
  const botWaiting = summary.asking === 'waiting'
  const latestRun = useRef(onRun)
  latestRun.current = onRun
  const runnable = !summary.archived && !summary.worktree?.removed
  const last = open?.items.at(-1)
  const arrivingId = summary.status !== 'idle' && last?.kind === 'assistant' ? last.id : undefined
  const workspace = useMemo(
    () => ({
      ...app,
      cwd: workdir,
      botWaiting,
      showDocument: (document: string) => app.showDocument(document, id),
      showFile: (path: string, line?: number) => app.showFile(path, line, id),
      runCode: runnable ? (code: string) => latestRun.current(code) : undefined,
      arrivingId
    }),
    [app, id, workdir, botWaiting, runnable, arrivingId]
  )
  // Uma revisão e a thread de um bot chamado dependem do agente com que começaram.
  const canSwitch = !summary.reviewOf && !summary.askedBy && !summary.worktree?.removed
  const guest = summary.askedBy !== undefined || summary.reviewOf !== undefined
  const targets = useMemo(
    () =>
      allTargets(
        // Nas threads auxiliares, quem responde já está escolhido.
        guest ? [] : bots.filter((bot) => !bot.cwd || bot.cwd === cwd),
        conversations.filter((other) => other.id !== id),
        projects
      ),
    [bots, conversations, projects, cwd, guest, id]
  )

  const pane = useRef<HTMLElement>(null)
  useEffect(() => {
    // Ativado pela barra lateral, o cursor vai para a caixa de mensagem deste lado.
    if (active && split && !pane.current?.contains(document.activeElement)) {
      pane.current?.querySelector<HTMLElement>('.composer textarea')?.focus()
    }
  }, [active, split])
  const activate = active ? undefined : onFocus

  return (
    <Workspace.Provider value={workspace}>
      <section
        ref={pane}
        className={`pane ${active ? 'active' : ''}`}
        aria-label={summary.title}
        onPointerDownCapture={activate}
        onFocusCapture={activate}
      >
        {split && (
          <header>
            {!isBotFolder(cwd) && <ProjectBadge cwd={cwd} />}
            <span className="truncate">{summary.title}</span>
            <IconButton className="push" label={t('Close this side')} onClick={onClose}>
              <X />
            </IconButton>
          </header>
        )}
        <div className={`thread details-${details}`}>
          {open ? (
              <Timeline
                key={`timeline-${open.id}`}
                conversation={open}
                dock={`${summary.status} ${open.prompts[0]?.id}`}
              />
          ) : (
            <div className="timeline" />
          )}
          {details !== 'closed' && (
            <div ref={detailsArea} className="details-area">
              <Details
                key={summary.id}
                summary={summary}
                changes={changes}
                usage={open?.usage}
                onShowChanges={showChanges}
              />
            </div>
          )}
          {open?.prompts[0] && (
            <ProviderContext value={summary.provider}>
              <PromptCard
                key={open.prompts[0].id}
                conversationId={summary.id}
                prompt={open.prompts[0]}
                total={open.prompts.length}
              />
            </ProviderContext>
          )}
          <ThreadBar
            key={`bar-${summary.id}`}
            summary={summary}
            reviewable={
              (changes?.state === 'ok' && changes.files.length > 0) ||
              editedFiles(open?.items ?? []).length > 0
            }
            review={conversations.find(({ reviewOf, archived }) => reviewOf === summary.id && !archived)}
            reviewed={conversations.find(({ id }) => id === summary.reviewOf)}
            onOpen={onOpen}
            hasNext={hasNext}
            tool={open?.items.flatMap((item) => (item.kind === 'tool' && item.status === 'running' && !item.parentId ? [item.name] : [])).at(-1)}
            onConclude={onConclude}
            onReopen={onReopen}
            onNext={onNext}
          />
          {summary.worktree && <WorktreeBar key={`worktree-${summary.id}`} summary={summary} />}
          <Composer
            key={`composer-${summary.id}`}
            draftKey={summary.id}
            autoFocus={active}
            disabledReason={
              summary.worktree?.removed ? t('Worktree removed: this thread is only history') : undefined
            }
            status={summary.status}
            provider={summary.provider}
            place={{ id: summary.id }}
            targets={targets}
            footer={
              <>
                {summary.branch && (
                  <>
                    <GitBranch /> <span className="truncate">{summary.branch}</span>
                  </>
                )}
                {open && !summary.reviewOf && (
                  <ModePicker
                    provider={summary.provider}
                    mode={open.mode}
                    onChange={(mode) => void window.ade.setMode(summary.id, mode)}
                  />
                )}
              </>
            }
            picker={
              // O modelo de um bot é parte de quem ele é.
              !bots.some(({ id }) => id === summary.botId) && (
                <span className="composer-pickers">
                  {canSwitch && (
                    <AgentPicker
                      value={summary.provider}
                      locked={
                        summary.status !== 'idle' || summary.asking
                          ? t('Wait for the agent to finish before changing it.')
                          : undefined
                      }
                      onChange={(provider) => void window.ade.setProvider(summary.id, provider)}
                    />
                  )}
                  <ModelPicker
                    key={summary.provider}
                    provider={summary.provider}
                    chosen={open?.chosenModel}
                    reported={open?.model}
                    bare={canSwitch}
                    onChange={(model) => void window.ade.setModel(summary.id, model)}
                  />
                </span>
              )
            }
            prompt={open?.prompts[0]}
            onStop={() => void window.ade.interrupt(summary.id)}
            onEmptyEnter={
              open && summary.status === 'idle' && !summary.archived && !summary.asking
                ? onConclude
                : undefined
            }
            onSend={(text, images, mentions) => {
              const prompt = open?.prompts[0]
              return prompt
                ? window.ade.answer(summary.id, prompt.id, { type: 'deny', feedback: text })
                : window.ade.send(summary.id, text, images, mentions)
            }}
          />
        </div>
        {terminal && (
          <Suspense>
            <TerminalPanel id={id} cwd={workdir} branch={summary.branch} {...terminal} />
          </Suspense>
        )}
      </section>
    </Workspace.Provider>
  )
}
