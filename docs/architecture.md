# Architecture

Brewmate is an Electron app with a React interface, built with electron-vite.

```text
src/main       Node process: agents, Git, files, storage
src/preload    The only bridge between the two sides
src/renderer   React interface
src/shared     Types and rules used by both sides
```

The renderer is sandboxed and has no access to Node. It calls `window.ade`, whose type is `AdeApi` in
`src/shared/types.ts`. A new call needs three edits: the type, `src/preload/index.ts` and a handler in `src/main/index.ts`.

## Agents

`AgentSession` (`src/main/agent/agent-session.ts`) holds what every thread has: items, pending prompts and turn status. Each
agent has its own subclass:

| Class | How it talks to the agent |
| --- | --- |
| `ClaudeSession` | Claude Agent SDK |
| `CodexSession` | The Codex app server, over standard input and output |
| `GrokSession` | The Grok CLI in agent mode, over standard input and output |

OpenRouter and OpenCode are gateways: they run on `ClaudeSession` with another endpoint and key (`gateway.ts`).

`Conversations` (`conversations.ts`) owns all threads. It creates and resumes sessions, saves them, and forwards their events
to the window.

## Around the agents

| File in `src/main` | Responsibility |
| --- | --- |
| `agent/worktrees.ts` | Creates, inspects and removes the worktree of a thread |
| `agent/review.ts` | The request to a reviewer and the feedback to the author |
| `changes.ts`, `publish.ts` | Diffs, commits and pushes |
| `pulls.ts` | Pull requests, read through the GitHub CLI |
| `bots.ts`, `scheduler.ts` | Bots, their memory and their schedules |
| `gateways.ts` | Encrypted API keys |
| `terminals.ts` | One shell per thread |

## Interface

`App.tsx` puts the screens together, and `state.ts` holds the reducer that applies events from the main process. In a thread,
`Timeline.tsx` lists the items, `Item.tsx` draws each one, `PromptCard.tsx` asks for approvals and answers, and `Composer.tsx`
is the message box. Styles are in `styles.css`.

## Languages

Text is written in English in the code and goes through `t()` from `src/shared/i18n.ts`. `src/shared/pt.ts` maps each text to
Brazilian Portuguese. Both processes keep the current language: the main process sets it in `applySettings`, and `App.tsx`
sets it before it renders. A component wrapped in `memo` calls `useLanguage()` so it renders again when the language changes.

Requests that Brewmate writes to the agents, such as reviews, use the same language.

## Storage

Everything is in Electron's `userData` folder:

| Path | Content |
| --- | --- |
| `projects.json` | Trusted folders |
| `settings.json` | Preferences |
| `gateways.json` | Encrypted API keys |
| `conversations/` | One JSON file per thread |
| `bots/` | One folder per bot, with `bot.json` and `MEMORY.md` |
| `worktrees/` | Worktrees created for threads |
