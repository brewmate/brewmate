# Contributing

Bug reports, ideas and pull requests are welcome. For anything larger than a fix, open an issue first so we can agree on the
direction before you spend time on it.

## Set up

Follow [Run it](README.md#run-it) in the README. These are the commands you will use:

| Command | What it does |
| --- | --- |
| `pnpm dev` | Runs the app and reloads the interface as you edit |
| `pnpm typecheck` | Checks types |
| `pnpm build` | Checks types and builds to `apps/desktop/out/` |
| `pnpm start` | Runs the last build |

The app works on real folders with real agents. Use a throwaway repository while you develop.

## Code

- Read [the architecture](docs/internals/architecture.md) first.
- Write interface text in English inside `t('…')`, and add the Brazilian Portuguese version to
  `packages/shared/src/pt.ts`. The type check fails if a translation is missing or uses different values.
- Code comments are in Brazilian Portuguese. Commits, issues and documentation are in English.
- Comments explain why, not what.
- Use the existing `Select`, `Menu` and `Picker` components instead of native controls.
- Colors come from the variables at the top of `apps/web/src/styles.css`. Check the light and dark themes.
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
2. Run `pnpm build`.
3. Try the change in the app. There are no automated tests yet, so say what you tried.
4. Include before and after screenshots for interface changes.

By contributing, you agree that your work is released under the [MIT License](LICENSE).
