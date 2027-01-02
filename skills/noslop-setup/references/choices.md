# The choices

The user builds the development environment. We recommend what fits our workflow and say why. The user decides, and nothing is added without a yes to that part.

What matters is that each area is covered, not that our tool covers it. A tool that the user already has, or prefers, is as good as ours when it does the job.

## The areas

| Area               | We recommend                                                     | Why, in plain words                                                                                      | Other choices                                                    | Name in `--tools`                                      |
| ------------------ | ---------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------ |
| Lint               | Biome for JavaScript, TypeScript, CSS and HTML. Ruff for Python. | Finds mistakes before they reach a user. Ours also stops timers, and `useEffect` in React.               | ESLint, Oxlint, Stylelint, Flake8, Pylint                        | `biome`, `ruff`                                        |
| Formatting         | The same tool: Biome or Ruff                                     | Everyone's code looks the same, so changes are easier to read.                                           | Prettier, Black                                                  | `biome-format`, `ruff-format`                          |
| Types              | TypeScript for TypeScript. Pyright for Python.                   | Finds code that uses a value in the wrong way.                                                           | mypy                                                             | `typescript`, `pyright`                                |
| Tests              | The runner that fits the stack, such as Vitest or pytest         | Shows that the code still works. Our checks also prove that new tests test the change.                   | Any runner. The checks need one, so this area cannot be skipped. | none                                                   |
| No comments        | Our own rules, run by ast-grep                                   | The code has to explain itself. Works next to any lint tool. `WHY:` with a reason and a link is allowed. | Skip it                                                          | `ast-grep`                                             |
| Leaked secrets     | gitleaks                                                         | Stops passwords and keys before they are saved in git.                                                   | detect-secrets, or skip it                                       | `gitleaks`                                             |
| Hooks              | All of ours, for git and for the agent                           | Stop mistakes when they happen: pushes to `main`, commits with errors, and an agent that skips a step.   | Any of them, hooks of their own, or none                         | none, see [Hooks](#hooks)                              |
| Sandbox            | Docker                                                           | Lint, types, the build and the tests run closed off, so no program of the project harms the computer.    | Podman, or none                                                  | none, `--sandbox`, see [Sandbox](#sandbox)             |
| Sandbox for agents | Docker Sandboxes                                                 | The agent writes the code in a closed copy, so a mistake cannot change your project or your computer.    | None                                                             | none, see [agent-sandbox.md](agent-sandbox.md)         |
| Gatekeeper         | Ours, together with the sandbox for agents                       | Only a commit with unchanged tests, green checks and a yes from a second agent leaves the computer.      | None                                                             | none, see [gatekeeper.md](gatekeeper.md)               |
| Checks on GitHub   | Our workflow, and Dependabot alerts                              | The same checks on GitHub's computers. Only for a project on GitHub.                                     | Skip it                                                          | none, `--github`, see [On GitHub](checks.md#on-github) |

Leave out an area that the project has no code for.

## How to ask

1. Show one list with everything that you recommend: each area in the table with the tool, what it does and why, in one sentence. Then every hook from `flow.mjs hooks`, with what it does and the risk without it, and the [sandbox](#sandbox). Nothing is installed yet, so say that too.
2. Say that one yes takes the whole list, and that the user can leave out or change any part, such as "everything except the dashboard".
3. If the user names another tool, use it. Say once what is lost, if anything, and do not argue.
4. If the user leaves something out, say in one sentence what will not be stopped. Then go on. The environment is still ready without it.
5. Show the final list: each choice, what will be installed, and the files that change. `add-checks.mjs --list` and `check-computer.mjs` print them and change nothing. Include what always comes with the checks: the folder `checks/` with the check command and the dashboard, our rules in `AGENTS.md`, and extra lines in `.gitignore` and `.gitattributes`. If the user already said yes to exactly this list, do not ask again. Save the yes with `done consent`, and with the names of the hooks, the agents and the sandbox.
6. Write the choices to `docs/project.md`, also what was skipped, so nobody asks again.

## From choices to the command

- Give `--tools` with the names of what the user chose, such as `--tools biome,biome-format,ast-grep,gitleaks`. Always write it out. Without it, every tool is added.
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

The checks look at the formatting at every commit and before every push. `node checks/format.mjs` formats the code. An older `biome.json` may have the formatter off. Then set `"formatter": { "enabled": true, "includes": ["**", "!checks"] }`. In a project with old code, only files that become unformatted stop.

Prettier or another formatter that the project already has stays. Add its command that only checks as an own check, such as `Format=pnpm exec prettier --check .`, and [keep our folders out](#keep-our-folders-out-of-the-users-tools).

The project needs `* text=auto eol=lf` in `.gitattributes`. Without it, Windows changes the line endings, and the formatter reports every file.

Biome also formats HTML, and the markup in Vue, Svelte and Astro files. An older `biome.json` may have that off. Then set `"html": { "formatter": { "enabled": true }, "linter": { "enabled": true }, "experimentalFullSupportEnabled": true }`.

Ask once about the style: tabs or spaces, and single or double quotes. In a project with code, keep the style that the code already has. In Biome, that is `formatter.indentStyle` and `javascript.formatter.quoteStyle`.

Use the project's own package manager in the command.

Formatting all the old code at once changes almost every file. Do it in a pull request of its own, never together with the checks.

## Sandbox

An agent writes its code in [a sandbox of its own](protected-launcher.md), behind the gatekeeper. That needs Docker or Podman here. The user says no to both, or to none of them: without them, choose `--agents none`.

This sandbox is where the checks run; the one where the agent writes the code is described in [agent-sandbox.md](agent-sandbox.md).

Ask where everything of the project should run: lint, formatting, types, the build, the own checks and the tests. A lint tool is a program from the packages of the project, so it can do harm too. Recommend Docker, and say why in plain words: they run in a closed Linux container that has no files from the computer, no internet and no secrets. Only the packages are installed with the internet, when the image is made, before the code is there. The files in `alsoCopy` go in too. Then take the answer as it is.

- **Docker, or Podman:** save it with `--sandbox docker` in the step `consent`. If it is missing, follow [How the agent installs programs](../SKILL.md#how-the-agent-installs-programs). The user accepts the terms of Docker Desktop. The step `sandbox` proves that it is closed.
- **Something else:** say that the checks only know Docker and Podman. Write the choice to `docs/project.md`, help the user to set it up, and save `--sandbox none`.
- **None:** say the risk once. Everything then runs on the computer, in a copy with its own packages. Then go on.
- **Docker or Podman must be running for each commit,** because the commit check uses it too. When it is off, the check stops and says so. It never runs anything on the computer instead.
- **Tools that the project does not list** are in `checks/tools.json`, and are installed in the image with that exact version, also when the image has no Node.js. A tool that is missing stops the check.
- **What stays on the computer:** git and gitleaks, which are not from the project, and `node checks/format.mjs`, which a person starts to write files. A tool that is a file in the commit is never started there.
- **What the image needs:** `add-checks.mjs` picks an image and an install command from the lock file of npm, pnpm, Yarn or uv, or from `requirements.txt`. For anything else, give them yourself. Only the lists of packages are there when they are installed, so a script after the install that needs other files stops it: use `npm ci --ignore-scripts` or the same for the tool. Change them with `--sandbox-image`, `--sandbox-setup` (runs as root) and `--sandbox-install`. The small images have no git, so tests that need it use `--sandbox-setup "apt-get update && apt-get install -y git"`. A test that needs the internet or a database does not work there.
- **Private packages** that need a token cannot be installed in the sandbox. Say so before the user chooses. Never write a token in an `.npmrc` in the project: the file becomes a part of the image on the computer.
- **Podman:** the step `sandbox` proves it in the same way. When the proof fails, say what failed and do not use it.
- **It is Linux.** Shell scripts need `eol=lf` in `.gitattributes` when someone works on Windows. Say so when the project is only for Windows or macOS. The search for secrets runs on the computer.
- **Disk space:** a new image is made when the lists of packages change, and the old ones stay. The user removes them with `docker image prune --all --filter label=noslop-sandbox`.
- **Change it later:** `flow.mjs sandbox --use docker --answer "<words>"`, or `podman` or `none`.

## Hooks

`flow.mjs hooks` shows every hook, what it does and the risk without it. The names go in `--hooks`, such as `--hooks protect-main,check-push,dashboard`, or `all`, or `none`.

- **Git hooks** work for everyone and for every agent. `node checks/hooks/turn-on.mjs` turns them on.
- **Agent hooks** work in Claude Code and Codex. Give the ones that the user works with in `--agents`: `claude`, `codex`, `all` or `none`. That a folder such as `.claude/` exists is not a yes.
- **In Codex,** the user trusts the hooks with `/hooks`. Before that, Codex skips them, so tell the user.
- **Hooks of their own next to ours:** see the table in [existing.md](existing.md#3-what-the-project-already-has).
- **A no to `protect-main`:** say once that a direct push to `main` is then not stopped on this computer. Offer branch protection on GitHub instead. Then go on.
- **`review`** stops only commits from Claude Code and Codex. The user's own commits go through, and so does a merge without conflicts. It adds our hook file for the agent, so the one that wrote the change cannot approve it.
- **`tests-first`** lets a change without new behavior through after `node checks/same-behavior.mjs "<reason>"`.
- **Change it later:** `flow.mjs hooks --off dashboard --answer "<words>"`, or `--on`. Then run `node checks/hooks/turn-on.mjs`, commit on a branch, and run the check.
