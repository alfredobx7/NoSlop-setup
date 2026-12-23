![NoSlop-setup](assets/NoSlop-setup.svg)

# NoSlop-setup

NoSlop helps you choose which checks a coding agent must pass before it commits or pushes code. It works in new and existing projects and keeps the tools you already use.

## From code to merge

This example shows the recommended workflow with independent review and GitHub checks enabled. You choose which steps to enforce.

![The agent writes a failing test, implements the change and requests a review. Local checks run before commit and push. GitHub checks the pull request before you merge. Failed checks send the change back for a fix.](assets/workflow.png)

**Before a commit**, the agent runs the relevant tests. With review enabled, a second agent reviews the staged files. Git runs fast checks for lint errors, formatting problems and exposed secrets. Changing the staged files requires another review.

**Before a push**, NoSlop runs the full suite on a clean, temporary copy of the commit on your computer. For behavior changes, it also runs the changed test files against the old code to check that they catch the difference.

A successful run saves a **green receipt** for the exact file contents. The push hook verifies that receipt and scans the commit history for secrets. Change the code and you need a new green check.

**On GitHub**, Actions can run the checks again on the pull request. Make those checks required in your branch rules to block merges when they fail. You decide when to merge.

## Get started

1. Install [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22 or newer.
2. Open a terminal in the top folder of your project and run:

   ```bash
   npx github:alfredobx7/NoSlop-setup
   ```

3. Choose your agent. Then open it in the same folder and write the command.

| Agent       | The skill is saved in         | Command         |
| ----------- | ----------------------------- | --------------- |
| Claude Code | `.claude/skills/noslop-setup` | `/noslop-setup` |
| Codex       | `.agents/skills/noslop-setup` | `$noslop-setup` |

The agent asks what you're building, checks what's already installed and recommends tools and hooks. Review the list and leave out anything you don't want. Installation starts after your approval. NoSlop then introduces deliberate errors in a temporary copy to verify that the tools catch them.

**Codex users** should open `/hooks`, review and trust the project hooks, then start a new session.

## Update

Run the same command again. It shows what is new, and overwrites or removes nothing before you have chosen:

| Your choice                              | What happens                                                                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Keep my files and update everything else | The files that you changed stay as they are. When our version has something new, it is saved in `.checks/updates` so you can compare. |
| Replace my files too                     | You get our version of every file. A copy of yours is saved in `.checks/updates`.                                                     |
| Stop                                     | Nothing changes.                                                                                                                      |

NoSlop saves a fingerprint of every file that it installs in `noslop-files.txt`. That is how it knows which files you have changed. Files that you added yourself are never touched.

The command updates the skill. The checks in your project's `checks/` folder are updated by your agent, with the same list and the same choices. Write `/noslop-setup` in Claude Code or `$noslop-setup` in Codex, and ask it to update the checks.

Without a terminal that can ask, add `--agents claude`, `--keep` or `--replace`. `--list` only shows the list, and `--help` shows every option.

## Choose your hooks

Hooks run automatically when Git or your agent performs an action.

| Git hook       | What it does                                                             |
| -------------- | ------------------------------------------------------------------------ |
| `protect-main` | Blocks direct commits and pushes to the main branch.                     |
| `check-commit` | Runs fast checks before each commit.                                     |
| `check-push`   | Blocks new code without a green receipt.                                 |
| `review`       | Requires a review record for the staged changes before an agent commits. |
| `ai-names`     | Checks branch names, commit messages and authors for AI attribution.     |

| Agent hook      | What it does                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------ |
| `dashboard`     | Starts the local dashboard when a session begins.                                                      |
| `tests-first`   | Requires a test change before implementation unless behavior stays the same and the agent records why. |
| `no-bypass`     | Blocks commands that try to skip Git hooks.                                                            |
| `finish-green`  | Checks for unverified new commits when the agent finishes.                                             |
| `pull-requests` | Requires the project's pull request command and blocks agent merges.                                   |
| `pstack`        | Requires the agent to read the poteto-mode workflow when installed.                                    |

## Explore the dashboard

Use the check history to follow a run, inspect a failure or compare branches. Each run shows the files, tests and decisions behind the result.

Open **Environment** to see how your project is configured. For example, if a check runs for one developer but not another, compare the active hooks and installed versions.

| Section                     | What you can inspect                                                                                                                                                                                                                                  |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hooks                       | The hooks Git actually runs, including Husky, and whether each of the 11 NoSlop hooks is on, off or broken. Inspect agent hooks for Claude Code, Codex, Cursor and Gemini CLI, including the event, command, timeout and source file where available. |
| Code checks                 | Linters, formatters, type checkers, test runners, custom rules and their configuration files, including `checks/settings.json`.                                                                                                                       |
| Dependencies                | Requested and installed versions across tracked `package.json` files, Python requirements and virtual environments, the lockfile and package manager.                                                                                                 |
| Programs and versions       | Git, Node.js, the package manager, Gitleaks, GitHub CLI, Claude Code and Codex. Python projects also show Python and uv.                                                                                                                              |
| Security, agents and GitHub | Secret scanners, Dependabot, Renovate, GitHub Actions and other CI workflows, agent instructions and skills. For `.env` files, the dashboard shows only filenames and whether Git ignores them.                                                       |

<details>
<summary>Which tools and files does Environment check?</summary>

- **Agent hooks** include project and user settings for Claude Code and Codex, Claude Code's local settings and enabled plugins, `.cursor/hooks.json` and `.gemini/settings.json`.
- **Linting** covers Biome, ESLint, Oxlint, Stylelint, HTMLHint, Ruff, Flake8 and Pylint. Custom rules can flag comments or timers.
- **Formatting** covers Biome, Prettier, dprint, Black and Ruff.
- **Type checking** covers TypeScript, Pyright and mypy.
- **Tests** include Vitest, Jest, Playwright, Cypress, Mocha, Node's test runner, pytest and unittest.
- **Python dependencies** come from `pyproject.toml`, `requirements*.txt` and the virtual environment.
- **Secret scanners** include Gitleaks, detect-secrets and TruffleHog.
- **Agent instructions** include `AGENTS.md`, `CLAUDE.md` and `GEMINI.md`.

</details>

## Useful commands

Run these from the project folder after setup.

| Command                               | Purpose                                              |
| ------------------------------------- | ---------------------------------------------------- |
| `node checks/dashboard.mjs --address` | Find the running dashboard.                          |
| `node checks/dashboard.mjs`           | Start the dashboard manually.                        |
| `node checks/check.mjs --fast`        | Check your working files before committing.          |
| `node checks/format.mjs`              | Format the code.                                     |
| `node checks/review.mjs`              | Check review status for the staged files.            |
| `node checks/check.mjs`               | Run the full checks on the latest commit.            |
| `node checks/pr.mjs`                  | Push the branch and open or update its pull request. |

## Tips

- Keep changes small so reviewers can follow them and failures are easier to trace.
- After cloning a project, install its dependencies and run `node checks/hooks/turn-on.mjs` to activate Git hooks on that computer.
- Ask your agent to change a hook in plain language. For example, “Turn off automatic dashboard startup.”
- If several people can push to the repository, protect the main branch on GitHub as well.

## Contributing

Want to report a bug, improve the docs or send a fix? Read the [contribution guide](CONTRIBUTING.md) to set up a fork, run the checks and open a pull request.

## Work on this repository

```bash
pnpm install
node checks/hooks/turn-on.mjs
node checks/check.mjs
```

The first command installs the tools. The second is your choice. It turns on the git hooks, which stop commits and pushes to `main` and pushes without a green check. The third runs lint, formatting, the search for secrets and the tests on the last commit.

Install `gitleaks` first. `node skills/noslop-setup/scripts/check-computer.mjs` shows the command for your computer.

`checks/` is a copy of `skills/noslop-setup/templates/shared/checks`. Change the template, and then run `pnpm copy-checks`. GitHub runs these checks on every pull request.

## License

Apache 2.0. See [LICENSE](LICENSE).
