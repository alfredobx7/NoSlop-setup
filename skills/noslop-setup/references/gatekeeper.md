# The gatekeeper

A program on the user's computer that stands between the agent and GitHub. It fetches one commit from the [sandbox of the agent](agent-sandbox.md), sees that the tests are unchanged, runs the checks, and asks another agent to review it. The reviewer stops a commit only for errors that matter in practice, and reports all of them at once. Rare cases that do not harm security or data are minor remarks. They are sent back once to be corrected, and do not stop the commit after that. What remains is listed in the pull request. When the user also wants it in one issue per pull request on GitHub, set `"findingsIssue": true` in `checks/settings.json`. It is off by default, and anyone who can see the project can read the issue. Only an approved commit leaves the computer, exactly as it was judged. Only a person merges.

## Offer it

Offer it together with the sandbox for agents. We recommend both. Never turn it on without a yes.

- **Say first:** the reviewer is an agent and can be wrong. Each review uses some of the user's plan.
- **Every agent:** offer and recommend it in the same way for Claude Code and Codex. `--prove` shows on this computer that each sandbox is closed. When the proof fails, say what failed and do not use the gatekeeper.
- **A no** is written to `docs/project.md`. The user then reviews and pushes the work of the agent without this help.

## Private installations

For [private setup](private-setup.md) use the printed folder and the [verified launcher](protected-launcher.md). Skip the in-place setup below. The private folder has no origin, and the gatekeeper only judges there. Use the locking and review steps with `--local` only. The tool `build` then [hands over the code](where.md#from-a-copy-to-a-pull-request).

## Choices that stay on this computer

In a public project the reviewer and the sandbox are often personal. Put them in `noslop/settings.json` in the git folder (`git rev-parse --git-common-dir`). Git never sends that file.

```json
{
  "sandbox": { "program": "docker", "image": "node:22-slim", "install": "npm ci" },
  "gatekeeper": { "reviewer": { "sandbox": "<name of the reviewer>" } }
}
```

It may have `sandbox`, `hooks` and, in `gatekeeper`, only `reviewer`. The choices are added to `checks/settings.json`. Hooks and the sandbox of the project always stay. Your reviewer replaces the reviewer of the project as a whole, also its `model`, `limit` and `reserve`. A green check counts only with the choices it was made with.

The setup writes this file itself with `done consent --choices personal --reviewer <sandbox> --reserve <sandbox>`. Leave out `--reserve` for no reserve. The hooks for Claude Code then go to `.claude/settings.local.json`, and those for Codex to `.codex/hooks.json`. Git ignores both on this computer, and the git hook before a push stops them if they are committed anyway. These hooks work in this folder only, not in another worktree. The git hooks work in all of them.

## A reserve when the reviewer cannot answer

Without a reserve, a review waits when the plan of the reviewer has no usage left. Offer a reserve, best with the other agent, and say that it uses the plan of that agent:

```json
"reviewer": { "sandbox": "<reviewer>", "reserve": { "sandbox": "<another sandbox>", "limit": 2 } }
```

- It is asked only when the agent of the reviewer fails or runs out of time. It starts from the beginning, in its own sandbox, with the same rules.
- It is never asked after a no or an unclear answer, so nobody can look for a second opinion.
- The result says when the reserve did the review.

## What is needed for in-place setup

- The [sandbox for the tests](choices.md#sandbox), with Docker or Podman. Without it, nothing is judged.
- Two [sandboxes for agents](agent-sandbox.md#make-one): `<project>-builder` writes the code, and `<project>-reviewer` reviews it. Nobody reviews their own work.
- A project on GitHub, as the remote `origin`. With the program `gh`, the pull request is opened for you. Without it, you get a link.

## Set it up in place after a yes

1. Make both sandboxes, and prove that each one is closed, as in [agent-sandbox.md](agent-sandbox.md#make-one).
2. On a new branch, add this to `checks/settings.json`:

   ```json
   "gatekeeper": { "attempts": 3, "reviewer": { "sandbox": "<project>-reviewer", "limit": 2, "minutes": 15 } }
   ```

   `limit` is the most that Claude Code may use for one review. Leave it out for Codex.

3. Open a pull request. The settings count only when a person has merged them into the main branch.
4. Help the user to [protect main on GitHub](#protect-main-on-github).

## How a task goes

With the tool `build`, [all of this happens by itself](protected-launcher.md#from-chat-to-pull-request). By hand, the trusted operator starts the builder through [the protected launcher](protected-launcher.md). Use its printed sandbox name in the lock command. Choose `--local` for an approved local branch without a push. Never combine it with `--publish`.

1. One agent writes only the tests, on a branch in the builder's sandbox, and commits them.
2. Lock the tests. After this, nobody can change them for this task:

   ```
   node checks/gatekeeper/lock.mjs <task> --from <project>-builder/<branch> --tests <file or folder>
   ```

3. Another agent writes the code on the same branch. The tests and the code become exactly one commit on the newest main. Its message has a title, `## What's new` and `## Why`.
4. Judge it, and open the pull request when it is approved:

   ```
   node checks/gatekeeper/judge.mjs <task> --publish
   ```

   Add `--asked <file>` with the description that the user approved, and the reviewer compares the change with it. The tool `build` does that by itself.

   Without `--publish`, it only judges, and nothing is pushed. Leave it out when the project has another `pre-push` hook than the one that `checks/hooks/turn-on.mjs` writes, or a `core.hooksPath` that is not a full path.

5. After a no, give the reason to the agent that builds, and judge again. There are at most 3 attempts, unless the settings say something else. Then the task is stopped, and [the user decides](#when-no-attempt-is-left).
6. The user reads the report and the pull request, and merges.

A branch that is already on this computer with another commit is never moved. A branch whose name cannot exist next to the new one, such as `work` next to `work/fix`, also stops it. A person removes or renames that branch first.

## When a task changes protected files

Settings of tools, lists of packages, instructions to agents and files for GitHub are protected. The first time, the agent is asked to leave them out. If the task needs them, it waits for the user, who reads the change and approves it in a terminal:

```
node checks/gatekeeper/approve-files.mjs <task>
```

An agent in a sandbox cannot give this answer. The terminal shows every character of the change, also passwords and characters that are normally invisible. The approval covers exactly that content of the named files, in that task. The checks then run twice: first with the protected files as they are on main, and then with the change. So code never passes only because a rule was changed.

Packages follow the same rule. When code needs a new package, the package is a task of its own. The user approves and merges it, and then the code can use it. A commit with only protected files and their locked tests has no other code to judge, so its checks run once, with the change.

With `toolsOnComputer`, an agent cannot change protected files at all.

The pull request has a warning that names the files.

## What the exit code means

| Code | Meaning                                                                                         | What to do                                                 |
| ---- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| 0    | Approved. With `--publish`, the branch is pushed too, and you see the address or the link.      | The user reads it and merges.                              |
| 1    | Stopped. The commit is not good enough, or no attempt is left.                                  | Correct the code, or ask the user when no attempt is left. |
| 2    | Not judged, or approved but not published, such as without internet. The attempt is given back. | Correct what the message says, and run it again.           |

Every run writes one line in `.git/noslop/gatekeeper/log.jsonl`. After 10 runs that started the checks or the reviewer without a judgement, the task stops, and the user decides. A run that was approved but not published does not count.

## When no attempt is left

The user can choose a clearer or smaller task with a new name, or a new round for the same task. Only when the user asks to go on, call `build` with the same name and `continue: true`. It runs `node checks/gatekeeper/new-round.mjs <task>`, which gives the number of attempts in the settings once more. An ordinary judgement never starts a new round.

The records of earlier attempts stay, and `log.jsonl` gets a line that says that a new round was started. A round is given only when the attempts of the last one are used up. While attempts are left, the command changes nothing and the task goes on with those. The line in the log is what gives the round, so a round that is not in the log does not exist. Keep the log: without its lines, the task is back in an earlier round that is used up.

## Protect main on GitHub

The gatekeeper only works on this computer. GitHub must also refuse what did not go through a pull request with green checks. The user needs admin rights on the repository:

1. Open the repository on GitHub, then **Settings**, **Rules**, **Rulesets**, **New ruleset**, **New branch ruleset**.
2. Set it to **Active**. Under **Target branches**, choose the default branch. Leave the bypass list empty.
3. Turn on **Require a pull request before merging** and **Block force pushes**.
4. Turn on **Require status checks to pass**, and add the checks that are named in [On GitHub](checks.md#on-github). They can be chosen after they have run once.

Private repositories may need a paid plan.

## What it does not do

- It does not prove that the code is right. The reviewer can miss a mistake, so a person still reads the change.
- It does not let an agent change `checks/`, installed packages or the programs that run the tests. A person makes those changes. Other protected files need [an approval](#when-a-task-changes-protected-files). The programs include a `Makefile`, `vitest.setup.ts` and similar files, and the files that the commands for the tests, the build and your own checks name on main, also through the scripts in `package.json`. A program in the folder of the locked tests must be the same as on main. A command like `esbuild src/index.ts` names ordinary code, so let the build read its settings from a file when an agent must change that code. A file that such a program loads itself is not included, so the reviewer reads it.
- It does not publish with a `pre-push` hook that differs from the one `checks/hooks/turn-on.mjs` writes, because that hook would not run. While it publishes, git starts only our own `pre-push`, from a new folder outside the code of the agent. It also refuses a `core.hooksPath` that is not a full path. After an update of the checks, run `node checks/hooks/turn-on.mjs` again. With a hook of the project, leave out `--publish`. A person pushes the commit after the approval.
- It does not check other programs that the user's own git settings start, such as a filter, `core.sshCommand` or a credential helper. When such a setting names a file in the project, git could run the agent's version of that file on the computer. Use full paths outside the project there.
- It never merges, never forces a push and never skips our own `pre-push` hook.
