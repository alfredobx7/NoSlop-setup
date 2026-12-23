# The choices

The user builds the development environment. We recommend what fits our workflow and say why. The user decides, and nothing is added without a yes to that part.

What matters is that each area is covered, not that our tool covers it. A tool that the user already has, or prefers, is as good as ours when it does the job.

## The areas

| Area             | We recommend                                               | Why, in plain words                                                                                      | Other choices                                                    | Name in `--tools`                                      |
| ---------------- | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| Lint             | Biome for JavaScript, TypeScript and CSS. Ruff for Python. | Finds mistakes before they reach a user. Ours also stops timers, and `useEffect` in React.               | ESLint, Oxlint, Stylelint, Flake8, Pylint                        | `biome`, `ruff`                                        |
| Formatting       | The same tool: Biome or Ruff                               | Everyone's code looks the same, so changes are easier to read.                                           | Prettier, Black                                                  | none, see [Formatting](#formatting)                    |
| Types            | TypeScript for TypeScript. Pyright for Python.             | Finds code that uses a value in the wrong way.                                                           | mypy                                                             | `typescript`, `pyright`                                |
| Tests            | The runner that fits the stack, such as Vitest or pytest   | Shows that the code still works. Our checks also prove that new tests test the change.                   | Any runner. The checks need one, so this area cannot be skipped. | none                                                   |
| No comments      | Our own rules, run by ast-grep                             | The code has to explain itself. Works next to any lint tool. `WHY:` with a reason and a link is allowed. | Skip it                                                          | `ast-grep`                                             |
| Leaked secrets   | gitleaks                                                   | Stops passwords and keys before they are saved in git.                                                   | detect-secrets, or skip it                                       | `gitleaks`                                             |
| Git hooks        | Ours                                                       | Stop commits and pushes to `main`, and pushes that have not been checked.                                | Keep Husky or hooks of their own, next to ours or instead        | none, see [Git hooks](#git-hooks)                      |
| Checks on GitHub | Our workflow, and Dependabot alerts                        | The same checks on GitHub's computers. Only for a project on GitHub.                                     | Skip it                                                          | none, `--github`, see [On GitHub](checks.md#on-github) |

Leave out an area that the project has no code for.

## How to ask

1. Take one area at a time, in the order of the table. Say what it does, what we recommend and why, in one or two sentences. Then ask: our recommendation, something else, or skip it?
2. Before the first question, say how many areas there are, and that the user can answer "take all your recommendations" at any time.
3. If the user names another tool, use it. Say once what is lost, if anything, and do not argue.
4. If the user skips an area, say in one sentence what will not be stopped. Then go on.
5. Show one summary: each area, the choice, and what will be installed. Include what always comes with the checks: the folder `checks/` with the check command and the dashboard, our rules in `AGENTS.md`, extra lines in `.gitignore` and `.gitattributes`, and the hooks for Claude Code or Codex. In Claude Code they also stop code edits until poteto-mode has been read, and stop the agent from opening or merging a pull request with `gh`. Wait for one yes.
6. Write the choices to `docs/project.md`, also what was skipped, so nobody asks again.

## From choices to the command

- Give `--tools` with the names of what the user chose, such as `--tools biome,ast-grep,gitleaks`. Always write it out. Without it, every tool is added.
- Use the same `--tools` for `check-computer.mjs`, so it only asks for programs that are needed.
- A tool of the user's own is added as `--own-check "<name>=<command>"`. Install and configure it first, with a command that only reads, never `--fix` or `--write`.
- To add or remove a tool later, run `add-checks.mjs` again with the same options and the whole new list in `--tools`. It changes only what you give in `checks/settings.json`, and keeps the rest. It writes our block in `AGENTS.md` again, so delete the line about git hooks once more if the user chose none. If the project has `.github/workflows/pull-request.yml` and gitleaks is new, copy the step **Install gitleaks** from the template. Remove the files and the package of a tool that is no longer used, after a yes. Write the new choice to `docs/project.md`.
- If the user chose none of our tools, write `--tools none`. At least one `--own-check` is then needed.

Tell the user what is different for a tool of their own:

- It runs in the check before a push, not at every commit.
- If it already finds errors today, it cannot tell new errors from old ones. It then only says LOOK and does not stop anything. Offer to clean up the old errors in a separate pull request.

## Keep our folders out of the user's tools

The agent folders, such as `.claude/`, hold code and tests of the skills. `checks/` holds our scripts. A lint tool, formatter or test runner of the user's own finds them and reports errors that are not the user's. Make each such tool skip them, before the first check:

| Tool         | What to add                                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ESLint       | First in the exported list: `{ ignores: ['checks/**', '.claude/**', '.agents/**', '.cursor/**', '.grok/**', '.opencode/**'] }`                             |
| Vitest       | In its config: `test: { exclude: [...configDefaults.exclude, '**/.{claude,agents,cursor,grok,opencode}/**'] }`, with `configDefaults` from `vitest/config` |
| Prettier     | In `.prettierignore`: `checks/`, the agent folders and the lock file                                                                                       |
| Another tool | Its own way to skip folders. Biome, Ruff and Pyright skip them already with our settings.                                                                  |

Name only the agent folders that exist. Then run the tool, and see that only the project's own files are left. In a project that already has code, this changes a file of the user's, so put it on the list for the yes.

## Our lint rules in another lint tool

Without Biome, nothing stops timers and `useEffect`. Offer to add the same rules to the lint tool that the user has. For ESLint, in `eslint.config.js`:

```js
const noTimers =
  'Timers are banned: a timer hides a race condition instead of fixing it. Await the promise or listen for the real event instead.';
const timers = ['setTimeout', 'setInterval', 'setImmediate'];
const globalObjects = ['window', 'globalThis', 'self', 'global'];

const noslopRules = {
  rules: {
    'no-restricted-globals': ['error', ...timers.map((name) => ({ name, message: noTimers }))],
    'no-restricted-properties': [
      'error',
      ...globalObjects.flatMap((object) => timers.map((property) => ({ object, property, message: noTimers }))),
    ],
    'no-restricted-imports': [
      'error',
      {
        paths: ['timers', 'node:timers', 'timers/promises', 'node:timers/promises'].map((name) => ({
          name,
          message: noTimers,
        })),
      },
    ],
    'no-restricted-syntax': [
      'error',
      {
        selector:
          'CallExpression[callee.name=/^use(Layout|Insertion)?Effect$/], CallExpression[callee.property.name=/^use(Layout|Insertion)?Effect$/]',
        message:
          'useEffect is banned: it hides where a change comes from. Derive the value during render, or handle the action in the event handler.',
      },
    ],
  },
};
```

Add `noslopRules` last in the exported list.

If the project already uses one of these rules, add to its list. A second entry replaces the first one. Leave out `useEffect` when the project does not use React.

## Formatting

Our checks do not format code by themselves. On a yes, set it up like this, with a command that only checks as an own check:

| Tool     | Set up                                                                             | Own check                             |
| -------- | ---------------------------------------------------------------------------------- | ------------------------------------- |
| Biome    | In `biome.json`: `"formatter": { "enabled": true, "includes": ["**", "!checks"] }` | `Format=pnpm exec biome format .`     |
| Ruff     | Nothing more                                                                       | `Format=uv run ruff format --check .` |
| Prettier | Install it, and [keep our folders out](#keep-our-folders-out-of-the-users-tools)   | `Format=pnpm exec prettier --check .` |

The project needs `* text=auto eol=lf` in `.gitattributes`. Without it, Windows changes the line endings, and the formatter reports every file.

Biome does not format HTML with these settings. Say so if the project has HTML.

Ask once about the style: tabs or spaces, and single or double quotes. In a project with code, keep the style that the code already has. In Biome, that is `formatter.indentStyle` and `javascript.formatter.quoteStyle`.

Use the project's own package manager in the command. Then format the code once, with `biome format --write .`, `ruff format .` or `prettier --write .`.

In a project that already has code, this changes almost every file. Do it in a pull request of its own, never together with the checks.

## Git hooks

- **Ours:** run `node checks/hooks/turn-on.mjs`.
- **Theirs next to ours:** see the table in [existing.md](existing.md#3-what-the-project-already-has).
- **No hooks:** the setup cannot be done without them, because nothing then stops a direct push to `main`. Explain that to the user. If they still say no, stop at the step `main-protected`, and say that the environment is not ready.
