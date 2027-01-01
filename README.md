<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="resources/logo-github-branco.png" />
    <img src="resources/logo-github-preto.png" alt="Brewmate" width="96" />
  </picture>
</p>

<h1 align="center">Brewmate</h1>

<p align="center">
  A desktop app for running coding agents side by side.<br />
  It calls you when one of them needs a decision.
</p>

![A thread in Brewmate asking for approval before running git push](docs/screenshot.png)

Brewmate runs the agents already installed on your computer, with the login you already use. Vercel, OpenRouter and
OpenCode run on Claude Code, so they need it installed too. There is no Brewmate account and no Brewmate server.

> [!NOTE]
> Brewmate is at version 0.0.1. There is no installer yet, so you run it from source. It is developed on macOS; Windows
> and Linux are untested.

## What it does

- **Threads side by side.** Each thread has its own agent, model and permission mode, and can work in its own Git worktree.
  Drag one from the sidebar to either half of the window to keep two in view.
- **Threads as context.** Drop a thread on the message box, or type `@`, and the agent gets its history with your message.
- **Switch agents mid-thread.** Pick another agent in the message box: it gets the history of the thread with your next message.
- **Approvals in one place.** See the command or the diff before you allow it. An inbox gathers the threads waiting for you.
- **Boards.** Write down tasks and start each one when you want. Every project has a board, and another one shows them all. Give each project its own columns: a card dropped in one calls a bot, with the mission you gave that column.
- **Files and plans.** Browse the folder where the agent works and read its code in a panel beside the thread. Plans open
  there too, and you answer them from it.
- **Review.** Read the changes of a thread, comment on lines, and ask a second agent for a review.
- **Pull requests.** Commit, push and open a pull request, and follow the ones that involve you.
- **Bots.** Give an agent a role and a memory, call it with `@` in any thread, or put it on a schedule. Schedules run
  while the app is open.
- **Scheduled tasks.** Ask an agent for something every hour, day or week, in the project you choose, while the app is open.
- **Dictation.** Speak and watch the message take shape, with the microphone in use on screen. The transcription runs on
  your Mac (macOS 26 or later).
- **English and Portuguese.** The interface follows your system language, or the one you choose in Settings.
- **Your agents, your way.** Settings shows which agents are installed and how to install the others. Hide the ones you do
  not use, or set the command, arguments and environment variables of each.
- **Terminal.** A shell for each thread, in the folder where the agent is working. Run a code block of an answer there with
  one click.

## Agents

| Agent | What you need | Permission modes |
| --- | --- | --- |
| Claude Code | `claude auth login`. Without the CLI, Brewmate uses the version bundled with the Agent SDK | Ask, accept edits, plan, automatic |
| Codex | The Codex CLI and `codex login` | Ask, accept edits |
| Grok | The Grok CLI and `grok login` | Ask, accept edits |
| Devin | The Devin CLI, or the Devin app for Mac, and `devin auth login` | Accept edits, automatic |
| Vercel | An AI Gateway key, with Token Pass or credits. Runs on Claude Code | Ask, accept edits, plan |
| OpenRouter | An API key. Runs on Claude Code | Ask, accept edits, plan |
| OpenCode | An API key. Runs on Claude Code | Ask, accept edits, plan |

## Run it

You need [Node.js](https://nodejs.org) 22.12 or later, [pnpm](https://pnpm.io) and Git. The pull request list also needs the
[GitHub CLI](https://cli.github.com), signed in. Dictation inside the app needs Xcode 26 or later to compile; without it, the
microphone button opens the macOS Dictation.

```bash
git clone https://github.com/brewmate/brewmate.git
cd brewmate
pnpm install
pnpm dev
```

See the [shortcuts](docs/user/shortcuts.md) once it is open.

### Build the Mac app

```bash
pnpm dist
```

The disk image goes to `dist/`, for the kind of Mac you build on. It has no Apple Developer ID signature, so macOS blocks
the first launch on other computers: open System Settings › Privacy & Security and choose Open Anyway.

## Your data

Threads, bots, settings and worktrees stay on your computer. On macOS they are in
`~/Library/Application Support/Brewmate`. API keys are encrypted with the system keychain through Electron's `safeStorage`.

Dictation is transcribed on the Mac and the audio is not saved. macOS downloads each language from Apple the first time you
use it.

Agents still talk to their own providers, as they do in a terminal. Brewmate also contacts Vercel, OpenRouter or
OpenCode when you connect them, and GitHub through your own `gh` and `git`. The installed app asks GitHub for new versions when it opens and
every six hours; it only tells you about them, and you download them yourself.

## Contributing

Read [CONTRIBUTING.md](CONTRIBUTING.md) to get started and [the architecture](docs/internals/architecture.md) to find your way
around the code. Report security problems privately, as described in [SECURITY.md](SECURITY.md).

## License

Brewmate is released under the [MIT License](LICENSE). Code adapted from other projects is credited in
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

Dependencies keep their own licenses. In particular, `@anthropic-ai/claude-agent-sdk` is not open source and follows
Anthropic's terms. Agent names and logos belong to their owners and only indicate compatibility. Brewmate is not affiliated
with them.
