# Architecture

Brewmate is an Electron app with a React interface, built with electron-vite. The repository is a pnpm workspace:

```text
apps/desktop         Electron: window, dialogs, notifications and the bridge to the interface
apps/server          Agents, Git, terminals, bots and pull requests
apps/web             React interface
packages/contracts   Types the apps exchange
packages/shared      Rules and text used by more than one app
assets               Logos
docs                 Guides for people who use Brewmate and for people who change it
```

`apps/server` does not import Electron, but it is not a separate program: `apps/desktop` bundles it and runs it in the main
process. `apps/web` has no access to Node. Both only meet in `apps/desktop`, which also builds and serves the interface.

The interface calls `window.ade`, whose type is `AdeApi` in `packages/contracts/src/types.ts`. A new call needs three edits:
the type, `apps/desktop/src/preload.ts` and a handler in `apps/desktop/src/main.ts`.

Packages are imported by name, as in `@brewmate/shared/i18n`, and run from their TypeScript source. The Agent SDK and
`node-pty` cannot be bundled, so they are dependencies of both `apps/server` and `apps/desktop`, with one version in the
catalog of `pnpm-workspace.yaml`.

## Agents

`AgentSession` (`apps/server/src/provider/agent-session.ts`) holds what every thread has: items, pending prompts and
turn status. Each agent has its own subclass:

| Class | How it talks to the agent |
| --- | --- |
| `ClaudeSession` | Claude Agent SDK |
| `CodexSession` | The Codex app server, over standard input and output |
| `GrokSession` | The Grok CLI in agent mode, over standard input and output |

OpenRouter and OpenCode are gateways: they run on `ClaudeSession` with another endpoint and key (`provider/gateway.ts`).

`Conversations` (`orchestration/conversations.ts`) owns all threads. It creates and resumes sessions, saves them, and
forwards their events to the window.

## Around the agents

| File in `apps/server/src` | Responsibility |
| --- | --- |
| `git/worktrees.ts` | Creates, inspects and removes the worktree of a thread |
| `review/review.ts` | The request to a reviewer and the feedback to the author |
| `git/changes.ts`, `git/publish.ts` | Diffs, commits and pushes |
| `pullRequest/pulls.ts` | Pull requests, read through the GitHub CLI |
| `bots/bots.ts`, `scheduledTasks/scheduler.ts` | Bots, their memory and their schedules |
| `provider/gateways.ts` | Encrypted API keys |
| `terminal/terminals.ts` | One shell per thread |
| `workspace/` | Trusted projects and their files |

## Interface

In `apps/web/src`, `App.tsx` puts the screens together and `state/state.ts` holds the reducer that applies events from the
main process. Components are grouped by the part of the app they belong to:

| Folder in `components` | Content |
| --- | --- |
| `chat` | A thread: `Timeline.tsx` lists the items, `Item.tsx` draws each one, `PromptCard.tsx` asks for approvals and `Composer.tsx` is the message box |
| `diffs` | Changes, line comments, commit and push |
| `pullRequest` | Pull request list and page |
| `sidebar`, `settings`, `bots`, `terminal` | The parts with those names |
| `ui` | Basic controls, such as `Select` and `Menu` |

`hooks` has React hooks, `lib` has helpers without interface, and styles are in `styles.css`.

## Languages

Text is written in English in the code and goes through `t()` from `packages/shared/src/i18n.ts`.
`packages/shared/src/pt.ts` maps each text to Brazilian Portuguese. Both processes keep the current language: the main
process sets it in `applySettings`, and `App.tsx` sets it before it renders. A component wrapped in `memo` calls
`useLanguage()` so it renders again when the language changes.

Requests that Brewmate writes to the agents, such as reviews, use the same language.

## Storage

Everything is in Electron's `userData` folder. Its name comes from `productName` in `apps/desktop/package.json`; with another
name, the app would open without the existing threads.

| Path | Content |
| --- | --- |
| `projects.json` | Trusted folders |
| `settings.json` | Preferences |
| `gateways.json` | Encrypted API keys |
| `conversations/` | One JSON file per thread |
| `bots/` | One folder per bot, with `bot.json` and `MEMORY.md` |
| `worktrees/` | Worktrees created for threads |
