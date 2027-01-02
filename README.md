![NoSlop-setup](assets/NoSlop-setup.svg)

# NoSlop-setup

**Describe a task in chat. Get a pull request that is tested, checked and reviewed. You merge.**

[What it does](#what-it-does) · [What it solves](#what-it-solves) · [Compatibility](#compatibility) · [What you need](#what-you-need) · [Get started](#get-started) · [Daily use](#daily-use) · [Hooks](#hooks) · [Commands](#commands) · [Update](#update)

NoSlop-setup is a skill for Claude Code and Codex. It sets up an environment where an agent writes code in a closed sandbox, and where the code leaves the sandbox only after it has passed every step.

## What it does

```mermaid
flowchart LR
  A[You describe<br>the task] --> B[The agent retells it<br>and you approve]
  B --> C[Tests are written<br>and locked]
  C --> D[Code is written<br>in a sandbox]
  D --> E[Checks and tests]
  E --> F[Independent<br>review]
  F --> G[Pull request]
  G --> H[You merge]
  E -- fix --> D
  F -- fix --> D
```

1. **You agree on the task.** The agent retells it in its own words: what, why, what is not included and when it is done. Nothing is built before your yes.
2. **Tests come first.** An agent writes the tests in a sandbox. They are then locked, so the code has to follow the tests.
3. **The code is written in a sandbox.** The agent works in its own copy of the project, away from your files and your GitHub account.
4. **The gatekeeper judges the result.** It runs on your computer, outside the agent's reach. It stops changed tests, checks and settings, and runs the lint, the types, the build and the tests in a container.
5. **Another agent reviews it.** The reviewer has a sandbox of its own, and compares the change with the task you approved.
6. **You get a pull request.** Minor remarks that remain are listed in it. Only you merge.

A change that is stopped goes back with the reason. After three attempts the work is saved, and you decide what happens next.

## What it solves

| Problem                                                  | How it is solved                                                                                                             |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| The agent builds something other than you meant          | You approve its own description first, and the reviewer compares the result with it.                                         |
| Tests are skipped, or changed until they pass            | Tests are written first and locked. New tests also run against the old code, to prove that they test the change.             |
| The agent says that it is done when it is not            | Only a green result for exactly that commit counts.                                                                          |
| The agent weakens the checks                             | A change of a protected file waits for your approval, and is judged by the checks that you already had.                      |
| The agent reads secrets or changes files on the computer | Code is written and run in sandboxes, without your files and without a key to GitHub.                                        |
| One pull request does too many things                    | A large task is divided into parts that each do one thing and can be reverted alone.                                         |
| You have to sit and watch                                | Approved tasks wait in a queue and run one at a time. You get one report, with the pull requests in the order to merge them. |

## Compatibility

| Area       | Works with                                   |
| ---------- | -------------------------------------------- |
| Agents     | Claude Code, Codex, or both                  |
| Systems    | Windows and Linux                            |
| Languages  | JavaScript, TypeScript, CSS, HTML and Python |
| Projects   | New and existing ones                        |
| Containers | Docker or Podman for the tests               |
| Hosting    | GitHub                                       |

Tools that your project already uses, such as its own linter and test runner, are kept. Another tool can be added as a command.

## What you need

- [Git](https://git-scm.com) and [Node.js](https://nodejs.org) 22 or newer
- Claude Code or Codex, with a plan or an API key. Reviews use it too.
- A project on GitHub, and the [GitHub CLI](https://cli.github.com) to open pull requests by itself
- Docker or Podman, where the tests run
- [Docker Sandboxes](https://docs.docker.com/ai/sandboxes/), where the agents work, with a free Docker account

You should know git, pull requests and the terminal. The setup looks at your computer, shows what is missing, and installs it after your yes.

You can also set up only the checks and the git hooks, without a sandbox for an agent. Then you need git, Node.js, and Claude Code or Codex to run the setup.

## Get started

### 1. Add the skill

Run the command for your agent in the top folder of your project.

```bash
npx github:alfredobx7/NoSlop-setup --agents claude
```

```bash
npx github:alfredobx7/NoSlop-setup --agents codex
```

This only adds the skill, in `.claude/skills/noslop-setup` or `.agents/skills/noslop-setup`. Add `--list` to see the files first without writing anything.

### 2. Start the setup

Open your agent in the same folder and write `/noslop-setup` in Claude Code, or `$noslop-setup` in Codex.

### 3. Choose what you want

The agent looks at your project and shows one list of tools and hooks, with the reason for each and the risk of leaving it out. Remove what you do not want. Nothing is installed before you approve the list. You also choose where the setup is kept: shared in the project, only on your computer, or in a separate copy. In the project, you merge the checks to the main branch before the agents start. In a copy, a finished task becomes a local branch instead of a pull request.

### 4. See it work

The setup makes deliberate mistakes in a temporary copy of your project, and is finished only when each tool you chose has stopped them.

In Codex, run `/hooks`, read and trust the hooks of the project, and start a new session.

### 5. Protect the main branch

Turn on branch protection on GitHub. If you chose the checks on GitHub, make them required, and require branches to be up to date before merging. Then nothing reaches the main branch without them.

## Daily use

| You want to                           | Write in chat, for example                                     |
| ------------------------------------- | -------------------------------------------------------------- |
| Build something                       | "Add a search field to the list of customers."                 |
| Build several things during the night | "Divide this into parts and build them. You have eight hours." |
| Know how it goes                      | "Show the report."                                             |
| Go on with a stopped task             | "Give it a new round."                                         |
| Take a task out of the queue          | "Cancel the search field."                                     |
| Be sure after a merge                 | "Check the open pull requests again."                          |

A local dashboard shows every check, every failure, every decision, and the tasks that are ready, stopped or waiting. It runs on your computer only. Read more about [the path from chat to pull request](skills/noslop-setup/references/protected-launcher.md) and [the gatekeeper](skills/noslop-setup/references/gatekeeper.md).

## Hooks

The gatekeeper runs every step also without hooks. The hooks help with work that you do yourself in the project, and each one is optional. To change one later, run this in your terminal, with `--off` or `--on`:

```bash
node .claude/skills/noslop-setup/scripts/flow.mjs hooks --off dashboard --answer "Turn it off"
```

<details>
<summary>All 11 hooks</summary>

| Git hook       | What it does                                                      |
| -------------- | ----------------------------------------------------------------- |
| `protect-main` | Stops commits and pushes straight to the main branch.             |
| `check-commit` | Runs the fast checks before each commit.                          |
| `check-push`   | Stops a push without a green check for that exact commit.         |
| `review`       | Stops a commit from an agent until another agent has reviewed it. |
| `ai-names`     | Stops commits, branches and pull requests that name an AI tool.   |

| Agent hook      | What it does                                                                       |
| --------------- | ---------------------------------------------------------------------------------- |
| `tests-first`   | Stops code edits on a branch until a test has been added or changed.               |
| `no-bypass`     | Stops commands that skip the git hooks.                                            |
| `finish-green`  | Stops the agent from finishing while new commits have no green check.              |
| `pull-requests` | Makes the agent use the project's pull request command, and stops it from merging. |
| `dashboard`     | Starts the dashboard with each session.                                            |
| `pstack`        | Makes the agent read the poteto-mode workflow, if pstack is installed.             |

</details>

## Commands

Run these in your project after the setup.

| Command                               | What it does                                             |
| ------------------------------------- | -------------------------------------------------------- |
| `node checks/check.mjs --fast`        | Runs the fast checks on your working files.              |
| `node checks/check.mjs`               | Runs the full checks on the latest commit.               |
| `node checks/format.mjs`              | Formats the code.                                        |
| `node checks/review.mjs`              | Shows if the staged change has been reviewed.            |
| `node checks/pr.mjs`                  | Pushes the branch and opens or updates its pull request. |
| `node checks/dashboard.mjs --address` | Shows the address of the dashboard.                      |
| `node checks/hooks/turn-on.mjs`       | Turns on the git hooks. Run it once in each new clone.   |

## Update

1. Run the installation command again. It lists what is new, and asks before it overwrites or removes anything.
2. The files in `checks/` are copies, so they are updated separately. Make a branch, and run this in your terminal. It shows a list and changes nothing.

   ```bash
   node .claude/skills/noslop-setup/scripts/update-checks.mjs
   ```

3. Run it again with `--keep` to keep the files that you have changed, or with `--replace` to get ours. A replaced file is saved in `.checks/updates`.

With Codex, the skill is in `.agents/skills/noslop-setup`. The [guide](skills/noslop-setup/references/update.md) has every step.

## Remove

The [guide](skills/noslop-setup/references/update.md#remove) has the steps. You first take away the protection yourself, because an agent cannot do that. Then the agent can do the rest, and shows you the list of files first.

## Contributing

Read the [contribution guide](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## License

Apache 2.0. See [LICENSE](LICENSE).
