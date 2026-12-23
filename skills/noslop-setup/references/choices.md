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
| Hooks            | All of ours, for git and for the agent                     | Stop mistakes when they happen: pushes to `main`, commits with errors, and an agent that skips a step.   | Any of them, hooks of their own, or none                         | none, see [Hooks](#hooks)                              |
| Checks on GitHub | Our workflow, and Dependabot alerts                        | The same checks on GitHub's computers. Only for a project on GitHub.                                     | Skip it                                                          | none, `--github`, see [On GitHub](checks.md#on-github) |

Leave out an area that the project has no code for.

## How to ask

1. Show one list with everything that you recommend: each area in the table with the tool, what it does and why, in one sentence. Then every hook from `flow.mjs hooks`, with what it does and the risk without it. Nothing is installed yet, so say that too.
2. Say that one yes takes the whole list, and that the user can leave out or change any part, such as "everything except the dashboard".
3. If the user names another tool, use it. Say once what is lost, if anything, and do not argue.
4. If the user leaves something out, say in one sentence what will not be stopped. Then go on. The environment is still ready without it.
5. Show the final list: each choice, what will be installed, and the files that change. `add-checks.mjs --list` and `check-computer.mjs` print them and change nothing. Include what always comes with the checks: the folder `checks/` with the check command and the dashboard, our rules in `AGENTS.md`, and extra lines in `.gitignore` and `.gitattributes`. If the user already said yes to exactly this list, do not ask again. Save the yes with `done consent`, and with the names of the hooks and the agents.
6. Write the choices to `docs/project.md`, also what was skipped, so nobody asks again.

## From choices to the command

- Give `--tools` with the names of what the user chose, such as `--tools biome,ast-grep,gitleaks`. Always write it out. Without it, every tool is added.
- Use the same `--tools` for `check-computer.mjs`, so it only asks for programs that are needed.
- A tool of the user's own is added as `--own-check "<name>=<command>"`. Install and configure it first, with a command that only reads, never `--fix` or `--write`.
- To add or remove a tool later, run `add-checks.mjs` again with the same options and the whole new list in `--tools`. It changes only what you give in `checks/settings.json`, and keeps the rest. If the project has `.github/workflows/pull-request.yml` and gitleaks is new, copy the step **Install gitleaks** from the template. Remove the files and the package of a tool that is no longer used, after a yes. Write the new choice to `docs/project.md`.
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

## Hooks

`flow.mjs hooks` shows every hook, what it does and the risk without it. The names go in `--hooks`, such as `--hooks protect-main,check-push,dashboard`, or `all`, or `none`.

- **Git hooks** work for everyone and for every agent. `node checks/hooks/turn-on.mjs` turns them on.
- **Agent hooks** work in Claude Code and Codex. Give the ones that the user works with in `--agents`: `claude`, `codex`, `all` or `none`. That a folder such as `.claude/` exists is not a yes.
- **In Codex,** the user trusts the hooks with `/hooks`. Before that, Codex skips them, so tell the user.
- **Hooks of their own next to ours:** see the table in [existing.md](existing.md#3-what-the-project-already-has).
- **A no to `protect-main`:** say once that a direct push to `main` is then not stopped on this computer. Offer branch protection on GitHub instead. Then go on.
- **Change it later:** `flow.mjs hooks --off dashboard --answer "<words>"`, or `--on`. Then run `node checks/hooks/turn-on.mjs`, commit on a branch, and run the check.
