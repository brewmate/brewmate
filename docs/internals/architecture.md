# Architecture

Brewmate is an Electron app with a React interface, built with electron-vite. It is a single app: there is no web version and
no separate server.

```text
src/main       Node process: window, agents, Git, terminals, storage
src/preload    The only bridge between the two sides
src/renderer   React interface shown in the window
src/shared     Types, rules and text used by both sides
native         The Swift program that transcribes dictation
resources      Logos
docs           Guides for people who use Brewmate and for people who change it
```

The renderer is sandboxed and has no access to Node; `tsconfig.web.json` checks its code without Node types. It calls
`window.ade`, whose type is `AdeApi` in `src/shared/types.ts`. A new call needs three edits: the type,
`src/preload/index.ts` and a handler in `src/main/index.ts`.

## Agents

`AgentSession` (`src/main/provider/agent-session.ts`) holds what every thread has: items, pending prompts and turn
status. Each agent has its own subclass:

| Class | How it talks to the agent |
| --- | --- |
| `ClaudeSession` | Claude Agent SDK |
| `CodexSession` | The Codex app server, over standard input and output |
| `GrokSession` | The Grok CLI in agent mode, over standard input and output |
| `DevinSession` | `devin acp`, over standard input and output |

Grok and Devin speak the Agent Client Protocol. `AcpSession` holds what they share, and each subclass only says where it
differs.

Vercel, OpenRouter and OpenCode are gateways: they run on `ClaudeSession` with another endpoint and key (`provider/gateway.ts`).

`Conversations` (`orchestration/conversations.ts`) owns all threads. It creates and resumes sessions, saves them, and
forwards their events to the window.

A thread can change agents (`setProvider`). The items stay and a new session takes over; the next message carries the
history that agent has not seen (`handoffContext`). The session id of the agent that left is kept, so it resumes its own
session if it comes back and only receives what it missed.

## Around the agents

| File in `src/main` | Responsibility |
| --- | --- |
| `git/worktrees.ts` | Creates, inspects and removes the worktree of a thread |
| `review/review.ts` | The request to a reviewer and the feedback to the author |
| `git/changes.ts`, `git/publish.ts` | Diffs, commits and pushes |
| `pullRequest/pulls.ts` | Pull requests, read through the GitHub CLI |
| `bots/bots.ts`, `scheduledTasks/scheduler.ts` | Bots, their memory and their schedules |
| `scheduledTasks/routines.ts` | Scheduled tasks that do not belong to a bot |
| `provider/gateways.ts` | Encrypted API keys |
| `terminal/terminals.ts` | One shell per thread, and the code blocks that run in it, only when its prompt is free |
| `voice/voice.ts` | Dictation: sends the microphone audio to `native/speech.swift`, which transcribes it with Apple's Speech framework |
| `workspace/` | Trusted projects, their files, and the tasks and columns of the boards |

## Interface

In `src/renderer/src`, `App.tsx` puts the screens together and `state/state.ts` holds the reducer that applies events
from the main process. Components are grouped by the part of the app they belong to:

| Folder in `components` | Content |
| --- | --- |
| `chat` | A thread: `Timeline.tsx` lists the items, `Item.tsx` draws each one, `PromptCard.tsx` asks for approvals and `Composer.tsx` is the message box |
| `diffs` | Changes, line comments, commit and push |
| `documents` | The files panel: `FilePicker.tsx` chooses, and plans, Markdown and code (`CodeView.tsx`) show in it |
| `board` | The board of a project, or of all of them |
| `pullRequest` | Pull request list and page |
| `routines` | Scheduled tasks |
| `sidebar`, `settings`, `bots`, `terminal` | The parts with those names |
| `ui` | Basic controls, such as `Button`, `Dialog` and `Select`, with their styles in `ui.css` |

`hooks` has React hooks, `lib` has helpers without interface, and styles are in `styles.css`.

## Boards

Only the tasks in "To do" are stored. Starting one creates its thread and removes the task, and from then on the column
comes from the state of the thread (`lib/board.ts`): working, stopped or finished. The thread keeps the id of the task, so a
crash between the two steps does not leave a duplicate, and its label.

The person can also create columns, between "To review" and "Done". Each one belongs to a project and has a bot and a
mission, so in the board of all projects each project shows its own titles.
Dropping a thread in it saves the column in the thread and calls the bot like a mention with `@` does
(`Conversations.move`), so the answer appears in the thread. The bot is called only when the thread moves forward
(`callsBot` in `src/shared/columns.ts`); if it cannot start, the thread does not move. The thread stays there until the
person moves it. A task dropped there starts with that bot and the mission (`createFromTask`).

## Languages

Text is written in English in the code and goes through `t()` from `src/shared/i18n.ts`. `src/shared/pt.ts` maps each
text to Brazilian Portuguese. Both processes keep the current language: the main process sets it in `applySettings`, and
`App.tsx` sets it before it renders. A component wrapped in `memo` calls `useLanguage()` so it renders again when the
language changes.

Requests that Brewmate writes to the agents, such as reviews, use the same language.

## Storage

Everything is in Electron's `userData` folder. Its name comes from `app.setName` in `src/main/index.ts`: `Brewmate` for the
installed app and `Brewmate Dev` when it runs from the code. With another name, the app would open without the existing
threads.

| Path | Content |
| --- | --- |
| `projects.json` | Trusted folders |
| `tasks.json` | Tasks that have not started, in the order of the boards |
| `columns.json` | Columns created by the person in each project, in the order of its board |
| `routines.json` | Scheduled tasks without a bot |
| `settings.json` | Preferences |
| `gateways.json` | Encrypted API keys |
| `conversations/` | One JSON file per thread |
| `bots/` | One folder per bot, with `bot.json` and `MEMORY.md` |
| `bot-files/` | Where each bot works in threads without a project. Kept when the bot is deleted |
| `worktrees/` | Worktrees created for threads |
