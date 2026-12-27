![NoSlop-setup](assets/NoSlop-setup.svg)

# NoSlop-setup

**Checks that a coding agent has to pass before its code reaches your main branch.**

[Installation](#installation) · [How it works](#how-it-works) · [Gatekeeper](#gatekeeper) · [Hooks](#hooks) · [Commands](#commands) · [Update](#update) · [Limits](#limits) · [Contributing](#contributing)

NoSlop-setup is a skill for Claude Code and Codex. It sets up linting, tests, git hooks, independent review and sandboxes in your repository. You choose each part, and you are the one who merges.

## Why

Coding agents write code faster than anyone can review it. They also skip tests, weaken a test until it passes, and say that work is done when it is not. Written instructions do not prevent that, because an agent can ignore them.

NoSlop-setup moves the rules out of the prompt and into programs that stop the work:

- **Tests that prove something.** Changed tests also run against the old code, to show that they catch the difference.
- **A result tied to the code.** A push needs a green check for exactly that content. Change one line and you need a new check.
- **A second opinion.** Another agent reviews what an agent has written before it is committed.
- **Isolation.** Tests can run in a container without internet access or your files. The agent itself can work in a separate sandbox.
- **A record.** A local dashboard shows every run, failure and decision.

## Who it is for

Developers and teams who let agents write production code and want to control what gets in.

You should be comfortable with git, branches, pull requests and the terminal, and know how your project is built and tested. NoSlop-setup explains its recommendations, but it does not teach these basics. The sandboxes also require some knowledge of Docker.

It is probably not for you if you are new to programming, or want a tool that builds the app for you.

## Support

| Area                              | Support                                                                        |
| --------------------------------- | ------------------------------------------------------------------------------ |
| Agents                            | Claude Code and Codex                                                          |
| Systems                           | Windows and Linux. macOS is not supported yet.                                 |
| Languages                         | JavaScript, TypeScript, CSS and Python. Other tools can be added as a command. |
| Sandbox for the agent, gatekeeper | Experimental. Read the result yourself before you rely on it.                  |

## Choose where the agent works

The [protected launcher](skills/noslop-setup/references/protected-launcher.md) separates coding in Docker Sandboxes from running tests in containers. A trusted operator launches each task. Existing desktop sessions keep their own operating system permissions.

## Installation

### Requirements

- [Git](https://git-scm.com)
- [Node.js](https://nodejs.org) 22 or newer
- Claude Code or Codex
- Optional: Docker or Podman to run the tests in a container
- Optional: [Docker Sandboxes](https://docs.docker.com/ai/sandboxes/) for the agent sandbox and the gatekeeper. It needs a free Docker account.

### 1. Add the skill

Run the command for your agent in the top folder of your project.

Claude Code:

```bash
npx github:alfredobx7/NoSlop-setup --agents claude
```

Codex:

```bash
npx github:alfredobx7/NoSlop-setup --agents codex
```

This only adds the skill, in `.claude/skills/noslop-setup` or `.agents/skills/noslop-setup`. No hooks, tools or settings are changed. Add `--list` to see the files first without writing anything.

### 2. Start the setup

Open your agent in the same folder and write:

| Agent       | Command         |
| ----------- | --------------- |
| Claude Code | `/noslop-setup` |
| Codex       | `$noslop-setup` |

### 3. Choose what you want

The agent looks at your project and shows one list of recommended tools and hooks, with the reason for each and the risk of leaving it out. Remove what you do not want. Tools that you already use and that work are kept. Nothing is installed before you approve the list.

### 4. See that it works

The setup makes deliberate mistakes in a temporary copy of your project and confirms that each tool you chose stops them. It is not finished until they do.

**Codex:** run `/hooks`, read and trust the hooks of the project, and start a new session. The agent hooks do not run before that.

## How it works

![The agent writes a failing test, implements the change and requests a review. Local checks run before commit and push. GitHub checks the pull request before you merge. Failed checks send the change back for a fix.](assets/workflow.png)

This is the recommended workflow. Each step only applies if you turned it on.

| When            | What happens                                                                                                                                                                |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Before a commit | Fast checks for lint, formatting, types and secrets. A commit from an agent also needs a review of exactly that change by another agent.                                    |
| Before a push   | The full checks run on a clean copy of the commit. Without a green result, the push is stopped.                                                                             |
| On GitHub       | Lint, types, secrets, build and tests run again. Very large pull requests are stopped. Make the checks required in your branch rules, or a red check will not stop a merge. |
| Merge           | You decide.                                                                                                                                                                 |

### Gatekeeper

Optional, for longer tasks without supervision. One agent writes the tests and they are locked. Another agent writes the code in a sandbox. The gatekeeper runs on your computer, outside the agent's reach:

1. It fetches the commit and stops it if the tests, the checks or the settings were changed.
2. It runs the checks, with the tests in a container.
3. It asks a reviewer agent in a separate sandbox.
4. If everything is approved, it pushes the commit and opens the pull request. Without the GitHub CLI, `gh`, you get a link to open it yourself.

It needs a project on GitHub, Docker or Podman for the tests, and Docker Sandboxes for the agents. A task has three attempts by default. The gatekeeper never merges. Read the [guide](skills/noslop-setup/references/gatekeeper.md).

## Limits

- Local git hooks can be bypassed by anyone with access to the computer. Protect your main branch on GitHub as well.
- A reviewer agent can miss mistakes. Read the change before you merge it.
- Green checks show that the tests pass, not that the tests cover everything.
- Reviews and extra agents use your Claude or Codex plan.
- The full checks take time, and more in a large project.

## Hooks

<details>
<summary>All 11 hooks</summary>

| Git hook       | What it does                                                      |
| -------------- | ----------------------------------------------------------------- |
| `protect-main` | Stops commits and pushes straight to the main branch.             |
| `check-commit` | Runs the fast checks before each commit.                          |
| `check-push`   | Stops a push without a green check for that exact commit.         |
| `review`       | Stops a commit from an agent until another agent has reviewed it. |
| `ai-names`     | Stops commits, branches and pull requests that name an AI tool.   |

| Agent hook      | What it does                                                                      |
| --------------- | --------------------------------------------------------------------------------- |
| `tests-first`   | Stops code edits on a branch until a test has been added or changed.              |
| `no-bypass`     | Stops commands that skip the git hooks.                                           |
| `finish-green`  | Stops the agent from finishing while new commits have no green check.             |
| `pull-requests` | Makes the agent use the project's pull request command, and stops it from merging. |
| `dashboard`     | Starts the dashboard with each session.                                           |
| `pstack`        | Makes the agent read the poteto-mode workflow, if pstack is installed.            |

</details>

To change a hook later, ask your agent, for example: "Turn off the dashboard at startup."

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
2. Start the skill and ask it to update the checks. The files in `checks/` are copies, so they are updated separately.

If you changed our files, you can keep your versions or replace them. A replaced file is saved in `.checks/updates`.

## Remove

Start the skill and ask it to remove the checks. It shows the list of files first.

## Contributing

Read the [contribution guide](CONTRIBUTING.md). Report security problems as described in [SECURITY.md](SECURITY.md).

## License

Apache 2.0. See [LICENSE](LICENSE).
