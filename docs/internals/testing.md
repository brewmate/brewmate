# Testing

Brewmate has few tests on purpose. They cover the paths where a mistake costs someone their work, and they run in the real app.

```bash
pnpm build && pnpm test
```

This opens the build in `out/`, so build again after you change the code. Windows open and close for about half a minute.
To test the packaged app, as CI does:

```bash
pnpm pack:app && APP="$PWD/dist/mac-arm64/Brewmate.app" pnpm test
```

To run one journey, add `--test-name-pattern="Codex: stops"`.

## The journeys

| Journey | What it protects |
| --- | --- |
| Sends, receives and shows errors | Text arrives, errors are shown, and the thread continues after the agent crashes |
| Runs a command only after approval | A denied command never runs, and commands run in the worktree |
| Stops, and resumes after the app is closed | The agent continues the same session |
| Switches the agent | The new agent gets what it has not seen |
| Removes a worktree | Canceling deletes nothing, and commits stay in their branch |
| Keeps the tasks of a board | A task leaves the board only when its thread exists, and starting it twice opens one thread |
| Calls the bot of a column | A dropped thread calls the bot once, only on the way forward, and does not move if the bot cannot start |
| Keeps the columns of each project | Each board shows only its own columns, and a card, a bot or an edit does not cross to another project |
| Starts a task in a column | The bot of the column does the task, once, and a failure leaves the task on the board |
| Runs a scheduled task on time | The task survives a restart, and each time opens one thread |
| Opens data saved by an old version | Old threads open, and an unreadable file is left alone |

The first three run for Claude Code, Codex, Grok and Devin.

## The fake agent

| Runs a code block in the terminal | The code runs once, in the folder of the agent, and never goes to a program that is running there |
| Finds a file and shows its code | It reads the folder of the agent and nothing outside it, and an edit keeps the place |
| Runs a code block in the terminal | The code runs once, in the folder of the agent, and never goes to a program that is running there |
`tests/fake-agent.mjs` speaks the protocol of every agent without a model, an account or any cost. The first line of the
message tells it what to do: `run: <command>`, `wait`, `fail` or `crash`. Anything else is answered with the agent and the
number of the message. The tests choose it through the command in Settings › Agents, as a person would.

It only speaks the part of each protocol that Brewmate uses, so it does not notice when a real agent changes. Try a real
one before a release.

## Safety

Each test has its own temporary folder, with its own app data and Git repository. Nothing touches your threads, and the
folder is deleted at the end. When a test fails, the screen and the output of the app are kept in `test-results/`.

## Adding one

Add a journey when a regression would lose work, run something without approval, or stop the app from opening. Leave wording,
layout and colors out. Wait for something to appear with `sees` or `until` instead of sleeping. When the format of the saved
data changes, add a folder to `tests/fixtures/` with data from the version before, without personal details.
