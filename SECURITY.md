# Security

## Report a vulnerability

Do not open a public issue. Use
[private vulnerability reporting](https://github.com/brewmate/brewmate/security/advisories/new) and include the steps to
reproduce the problem and what an attacker could do with it.

If that page is not available, open an issue that only asks for a private contact, without any details.

Only the latest code on `main` receives fixes.

## What to keep in mind

Brewmate starts coding agents that read files, edit them and run commands with your user's permissions.

- Only add folders you trust. Agents load configuration from the folder, and it can run commands without asking.
- The permission mode of a thread decides what runs without your approval.
- The Run code button of an answer runs that code in your terminal, with your permissions. Read it first.
- A worktree separates changes. It is not a sandbox.

Reports we especially want to see:

- a command or edit that runs without the approval its mode requires
- content from an agent, a repository or a pull request that runs code in the interface
- an API key that leaks to disk, to logs or to another service
- access to files outside the folder of a thread through the app's own interface
