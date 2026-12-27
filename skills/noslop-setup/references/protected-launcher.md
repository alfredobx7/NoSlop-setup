# Choose where the coding agent runs

Ask once during consent. Keep the existing hooks and test commands the user chose. The test sandbox uses `--sandbox`. The coding agent uses `--agent-mode`.

| Choice       | What happens                                                                                                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `local`      | Keep the local workflow. A coding agent can use the computer's permissions.                                                                                                      |
| `sandbox`    | Use a separate Docker Sandbox and a private clone for each task. The operator decides what to bring back.                                                                        |
| `gatekeeper` | Recommended when an independent reviewer is available. Require isolated tests, a separate reviewer and approval before local handoff or publication. Reviews consume plan usage. |

Explain the boundary before asking. Only the trusted operator runs the launcher. Keep the installed skill, original checkout, host state and publication credentials out of the coding agent's reach. A desktop agent with host write access could act outside this workflow. If the user needs system-wide enforcement and the host cannot provide these restrictions, stop. Do not offer a guarantee based on hooks alone.

The launcher asks Docker to block direct GitHub connections. It still needs access to the chosen model provider. A network check for GitHub cannot rule out every other destination. Use an administrator-managed network allowlist and remove credential forwarding for unrelated services. Never put secrets in tracked files.

## Setup

Install Docker Sandboxes with the user's consent. Use a committed base. A Gatekeeper project also needs a reviewer and the selected test sandbox on origin/main. Follow [the Gatekeeper guide](gatekeeper.md). The host trial runs once for each selected agent and uses a fresh source copy. Run from the project root with the installed skill's path.

```sh
node <skill>/scripts/flow.mjs done agent-sandbox --live
```

Record the printed sandbox names and source paths. Stop and remove only disposable trial sandboxes after checking their identity. A failed trial stops setup. Keep the user's existing tools and run the failed step again after correcting the cause. Users who want different agents or isolation must run setup again.

## Work

Give the task in a separate text file. Run one of these commands with an approved agent. The second command illustrates how to continue a task using the name printed by the first command.

```sh
node <skill>/scripts/work.mjs --agent codex --task task.txt --minutes 30
node <skill>/scripts/work.mjs --agent codex --resume <name> --task follow-up.txt --minutes 30
```

For Claude Code use `--agent claude` and the agreed `--limit`. The launcher starts a new private clone unless the operator chooses to resume. The install command from the committed test sandbox settings runs inside the clone on every launch and resume. Choose a repeatable command. Ensure the sandbox has the required tools and supported agent authentication. If a launch fails, keep the task name for recovery.

The builder uses the project's committed files. Local changes, untracked secrets and host Git configuration are excluded from the builder. The separate reviewer mounts the original checkout read-only. Keep sensitive local files outside that checkout. The host stores task registrations in `~/.noslop/private-tasks`. Only the operator should have write access. Keep the source directory while the task is active.

Use the test-first and review procedure in [the Gatekeeper guide](gatekeeper.md). With a locked task, `node checks/gatekeeper/judge.mjs <task> --local` requests a local branch after approval. Use `--publish` only with authorization. Only the user merges. A plain judgement leaves the branch inside the sandbox.

## Update or remove

Preserve existing choices on update. Before changing modes, check for unfinished tasks and keep their registrations and private clones until the operator has recovered the work. On removal, follow [the removal guide](update.md). Delete only confirmed disposable task directories and matching registrations after the user's approval.
