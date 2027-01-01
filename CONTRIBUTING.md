# Contributing

Bug reports, ideas and pull requests are welcome. For anything larger than a fix, open an issue first so we can agree on the
direction before you spend time on it.

## Set up

Follow [Run it](README.md#run-it) in the README. These are the commands you will use:

| Command | What it does |
| --- | --- |
| `pnpm dev` | Runs the app and reloads the interface as you edit |
| `pnpm typecheck` | Checks types |
| `pnpm build` | Checks types and builds to `out/` |
| `pnpm start` | Runs the last build |
| `pnpm test` | Opens the last build and goes through [the main journeys](docs/internals/testing.md) with a fake agent |

The app works on real folders with real agents. Use a throwaway repository while you develop. Its data stays apart from the
installed app, in `~/Library/Application Support/Brewmate Dev`.

## Code

- Read [the architecture](docs/internals/architecture.md) first.
- Write interface text in English inside `t('…')`, and add the Brazilian Portuguese version to `src/shared/pt.ts`. The
  type check fails if a translation is missing or uses different values.
- Code comments are in Brazilian Portuguese. Commits, issues and documentation are in English.
- Comments explain why, not what.
- Use the components in `src/renderer/src/components/ui` instead of native controls: `Button`, `IconButton`, `Dialog`,
  `FormDialog`, `TextInput`, `TextArea`, `Switch`, `Select`, `Menu`, `Picker` and `Tag`. A clickable row that exists in a
  single place can keep its own `<button>`.
- A component goes to `ui` when it is a basic control or has two real uses. It takes the native props of its element, its
  styles go in `ui.css`, and it knows nothing about threads, bots, `window.ade` or the state of the app.
- Colors come from the variables at the top of `src/renderer/src/styles.css`. Check the light and dark themes.
- Never build a shell command from text. Pass arguments as a list, as `worktrees.ts` does.
- If you adapt code from another project, check its license and credit it in `THIRD_PARTY_NOTICES.md`.

## Commits

Keep each commit to one idea, and name the area it touches:

```text
feat(composer): attach images by pasting
fix(worktrees): keep the branch when removal fails
```

## Pull requests

1. Create a branch from `main`.
2. Run `pnpm build` and `pnpm test`.
3. Try the change in the app and say what you tried. The tests only cover the main journeys.
4. Include before and after screenshots for interface changes.

By contributing, you agree that your work is released under the [MIT License](LICENSE).
