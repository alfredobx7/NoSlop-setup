# Choose where the coding agent runs

An agent writes code only in a Docker Sandbox, in a private clone for each task, and the gatekeeper judges the result. It needs isolated tests, `--sandbox docker` or `--sandbox podman`, and a separate reviewer. Reviews use the plan of the user. Keep the hooks and test commands that the user chose.

When the user does not want this, choose `--agents none` and name only git hooks in `--hooks`. The checks and the git hooks are then set up without an agent. Never let an agent write code directly on the computer instead.

Explain the boundary before asking. Only the trusted operator runs the launcher. Keep the installed skill, original checkout, host state and publication credentials out of the coding agent's reach. A desktop agent with host write access could act outside this workflow. If the user needs system-wide enforcement and the host cannot provide these restrictions, stop. Do not offer a guarantee based on hooks alone.

The launcher asks Docker to block direct GitHub connections. It still needs access to the chosen model provider. A network check for GitHub cannot rule out every other destination. Use an administrator-managed network allowlist and remove credential forwarding for unrelated services. Never put secrets in tracked files.

## Sign-in before setup

Explain this to the user before they choose an agent. Docker sign-in, a desktop agent session and model access inside a private sandbox are separate. A successful setup trial proves access in that instance only. Each new task uses a new private sandbox. A resumed task uses the same one. If you enable shared sign-in after creating a sandbox, an older task may still need separate sign-in. Test a new task before relying on shared sign-in. Keep unfinished tasks until you have recovered their work.

Ask which scope the user wants. Do not set or replace credentials for them. Shared access allows other sandboxes to make requests using the account and can consume quota or incur charges. Use separate sign-in for projects with different trust levels. Never ask for passwords, keys or device codes in chat.

| Agent       | One sandbox                                     | Shared across sandboxes         |
| ----------- | ----------------------------------------------- | ------------------------------- |
| Codex       | `sbx exec -it <name> codex login --device-auth` | `sbx secret set openai --oauth` |
| Claude Code | `sbx secret set anthropic --sandbox <name>`     | `sbx secret set anthropic`      |

The user runs the chosen command in their host terminal. Replace `<name>` with the printed name. The Anthropic commands prompt for an API key. Check `sbx secret set --help` for supported options. If the user already has access, verify it with the live trial. For Gatekeeper verify the reviewer separately, even if it uses the same provider. See [Docker credentials](https://docs.docker.com/sandboxes-cli/configuration/credentials/).

## Setup

Install Docker Sandboxes with the user's consent. Use a committed base. For a [private setup](private-setup.md), the sandboxes are proven before the checks are installed, with the first command below. Only the in-place Gatekeeper workflow, with the place `shared`, uses the second command and needs a reviewer and the selected test sandbox on origin/main. Follow [the Gatekeeper guide](gatekeeper.md). The host trial runs once for each selected agent and uses a fresh source copy. Run from the project root with the installed skill's path.

```sh
node <skill>/scripts/flow.mjs done sandboxes --live --agent-test
node <skill>/scripts/flow.mjs done agent-sandbox --live --agent-test
```

Ask before using the model. Each selected agent must write a random one-line module in its private clone after a stop and restart. Setup checks the contents without executing them. Gatekeeper also sends a read-only challenge to the configured reviewer and its reserve. Each call has a two-minute limit and each Claude call has a USD 0.25 budget. A shell-only trial from an earlier installation no longer counts. Run setup again to replace that proof.

For manual sign-in, add `--wait-for-login`. In another terminal, sign in inside the printed sandbox. For Codex use `sbx exec -it <name> codex login --device-auth`. Return to the trusted terminal and type `ready`. Never paste credentials into a task. Authenticate the separate reviewer before the trial. A later task has its own sandbox and may need a new sign-in. Use `--resume` after signing in there.

The setup installs a tool guard even when optional hooks are off. Enable and trust the hooks in every selected client. The guard blocks direct commands and edits in the host project. A client that ignores hooks or an account with independent host access is outside this protection. Use OS permissions and a separate trusted operator to enforce that boundary. Run the launcher from the trusted terminal outside the coding agent.

Record the printed sandbox names and source paths. Stop and remove only disposable trial sandboxes after checking their identity. A failed trial stops setup. Keep the user's existing tools and run the failed step again after correcting the cause. Users who want different agents or isolation must run setup again.

## From chat to pull request

With the gatekeeper, the step `agent-hooks` connects the tool `build` to Claude Code and Codex. The user says what they want in chat. The agent retells the task in its own words: what, why, what is not included and when it is done. It asks its questions in the same answer. After the user's yes it calls `build` with a name, the approved description and the exact words of the yes, and the tool does the rest. The agents in the sandbox run only the tests of their change. The gatekeeper always runs every test and check:

1. An agent writes only the tests in a new sandbox.
2. The tests are locked.
3. An agent writes the code in the same sandbox.
4. The gatekeeper runs the checks and asks the independent reviewer. The reasons of a no go back to the agent, within the attempts of the project.
5. The approved commit becomes a pull request. From a private copy, [only the files of the project](where.md#from-a-copy-to-a-pull-request) are in it. Only the user merges.

- A new task without the user's yes is refused. The agents that write tests and code get the approved description and nothing else of the chat.
- A large task is shown as a list of parts and approved once. Each part does one thing and can be reverted alone.
- Only one task runs at a time. Another one waits in a queue and starts by itself when the one before it is finished or stopped, also when the chat is closed. The tool `queue` saves a whole approved list in order and answers at once. It needs the number of hours in which new tasks may start, so the agent asks when the user has not said it. A task that runs is always finished. `cancel` removes a task that waits. `status` is the report after a long run: pull requests in the order to merge them, stopped tasks with the reason, and what waits for the user. After a merge, `status` with `recheck: true` tries every open pull request with the newest main in the sandbox for tests, and says which are still ready. It never changes a branch. A problem on the computer, such as no internet, pauses the queue and keeps every task in its place. Then, and after a restart, call `build` with the name of the task that was running.
- The tool starts Docker or Podman when it is off, and sees that Docker Sandboxes answers, before any agent starts. At the end it stops only what it started itself.
- The tool answers when it is finished. After an interruption, call it again with only the same name. After five starts the user decides.
- A task stops when all its tries are refused. The user decides what happens next. When the user asks to go on, call `build` with the same name and `continue: true`. The task gets one new round, with as many tries as the settings allow and five new starts. It goes on in the same sandbox with the same task, agent, locked tests and code, at the step that was refused, and the agent gets the last reason. After an interruption in the new round, call `build` with only the name. When the new round is used up, the task stops again.
- Older checks in the project cannot give a new round. `build` says so and starts nothing. [Update the checks](update.md) first.
- The commit has the name and email that `git config` gives in this project. The gatekeeper stops a commit with another author or committer, so no agent is seen in the history.
- The sandbox of a task is turned off when the work ends, and it starts again when the task goes on.
- Personal files are hidden between two marks in `.git/info/exclude`. When the choices move to the project, that block is taken away, and so is the line `/.codex/hooks.json`, which older versions wrote without marks.
- The tool `terminal` runs one command for the agent in chat in the closed sandbox for tests, with a new copy of the last commit. It has no network, and files with secrets are left out. Nothing it does reaches the project. A command may take 10 minutes.
- The tool `rules` prepares a change of the rules of a private copy. [Only the user approves it](where.md#change-the-rules-of-a-copy), in an own terminal.
- The tool `hand_in` gives unsaved files in the project folder to the gatekeeper, after the user's yes: a document that the agent in chat wrote, or code from a time when [the lock was open](where.md). A program makes the commit, and no agent in a sandbox takes part. What the files are decides what runs, never what the agent says:
  - **Only ordinary documents:** the lint tools, the search for secrets and your own checks. The tests and the reviewer are left out, because they cost much and have nothing to judge. An ordinary document is a `.md` file in the top folder or in `docs/`, with plain Markdown. An instruction to agents, a document that such an instruction may name, and a page with something that a site could run, such as `{{ }}`, `import` or settings at the top, take the full way.
  - **Anything else, also one file:** every test, every check and the reviewer. Protected files also wait for [the user's approval](gatekeeper.md#when-a-task-changes-protected-files).
  - A check that a person starts always runs the tests. Only the gatekeeper leaves them out.
  - A refused change stays in the project folder. Correct it and hand it in again with the same name, at most five times. The same change is not judged twice. Code can only be corrected while the user has the lock open.
  - It does not wait in the queue. While another task runs, it says so and does nothing.
- The tool `packages` makes and changes [the package list](#packages).
- The tool `status` shows where every task is. The records are in `noslop/builds` in the git folder.
- Each run of Claude Code in the sandbox may use USD 2, and every run at most 30 minutes. Tell the user before the first task.
- The guard opens reading, searching the web, skills, other agents under the same guard, documents (`.md` and `.rst`), the tools `build`, `queue`, `cancel`, `status`, `terminal`, `rules`, `hand_in` and `packages` of this setup, and a few fixed git commands such as `git status`. Code, files with secrets, and instructions to agents stay closed. A document that `AGENTS.md` or `CLAUDE.md` names is an instruction. The agent cannot change the locked tests, the reviewer, the limits or the guard.
- Claude Code and Codex read the connection when a session starts, so start a new one after the setup. Codex reads `.codex/config.toml` only in a folder that the user trusts.

The operator can still do each step by hand, as below.

### Packages

A package is a pull request of its own, before the code that uses it. In a project with pnpm or npm, or with no package list yet, call the tool `packages`.

1. Show the user every package and script, what each is for, and ask for a yes.
2. Call `packages` with a name, `add`, `dev`, `remove`, `scripts` and the text of the pull request. A program makes the lists in a closed container. It sees only the package lists of main, runs no scripts of the packages, and never chooses a version that is less than a day old, unless the settings of pnpm in the project make an exception. That needs pnpm 10.16 or newer. A project without a list also gets `.gitignore`, and pnpm.
3. The answer has a command. The user reads the files and approves them with it, in an own terminal.
4. Call `packages` again with the same name and the same values. The list is not made again, so it is exactly what the user approved. Every check, the tests and the reviewer judge it, and it becomes a pull request.
5. After the merge the next task can use the packages. To run the project in the project folder, the user gets main and runs `pnpm install` or `npm ci` there.

In a new project this is the first task, such as the test runner with the script `test`. Until the project has its first code or package list, the build and the tests are left out, and the report says so. Code without a package list is red when its commands need one. Give `test` a command that is also green without tests, such as `vitest run --passWithNoTests`. For other languages and package managers, give the package to `build` as a task of its own, and the user approves the files in the same way.

## Work

Keep the private setup checkout clean. Give the task in a separate text file outside the checkout. Use its absolute path. Run one of these commands with an approved agent. The second command illustrates how to continue a task using the name printed by the first command.

```sh
node <skill>/scripts/work.mjs --agent codex --task /path/outside/project/task.txt --minutes 30
node <skill>/scripts/work.mjs --agent codex --resume <name> --task /path/outside/project/follow-up.txt --minutes 30
```

For Claude Code use `--agent claude` and the agreed `--limit`. The launcher starts a new private clone unless the operator chooses to resume. A new task first gets the programs in `/usr/local` of the image for the tests, such as Node.js or Python, and then runs the `setup` command as administrator inside the sandbox. This takes about a minute, once for each task. The install command runs inside the clone on every launch and resume. Choose a repeatable command. When the tests run on the computer, the usual image for the lock file is used. The live trial in the setup goes the same way. Programs that the image keeps somewhere else have to come with `setup`. The closed network cannot fetch an image from `ghcr.io`, so choose one from Docker Hub. For uv this happens by itself. A failed installation shows the last lines of its output, so never print secrets in it. Ensure supported agent authentication. If a launch fails, keep the task name for recovery.

The builder uses the project's committed files. Local changes, untracked secrets and host Git configuration are excluded from the builder. Create the separate reviewer with a read-only source mount from the exact folder used for work. For a draft this is the printed private folder. Keep sensitive local files outside that checkout. The host stores task registrations in `~/.noslop/private-tasks`. Only the operator should have write access. Keep the source directory while the task is active.

Use the test-first and review procedure in [the Gatekeeper guide](gatekeeper.md). With a locked task, `node checks/gatekeeper/judge.mjs <task> --local` requests a branch in the same folder after approval. Private environments refuse `--publish`. For in-place setups use it only with authorization. Only the user merges. A plain judgement leaves the branch inside the sandbox.

### When the time runs out, or main moves

Keep the task name. The commits of an agent that was stopped can still be fetched and judged, and `--resume` goes on.

A task keeps the commit that it started from. When main has moved, run `git fetch origin` in the project and resume the task. The launcher brings the newest main into the sandbox and asks the agent to rebase.

## Update or remove

Preserve existing choices on update. Before changing modes, check for unfinished tasks and keep their registrations and private clones until the operator has recovered the work. On removal, follow [the removal guide](update.md). Delete only confirmed disposable task directories and matching registrations after the user's approval.
