# Choose where the environment should be

This is the first question in a new setup. Nothing is written before the answer.

Run `node <skill>/scripts/flow.mjs where`. It prints four places. Show the user all of them, in the user's language, and wait. Then run `flow.mjs where --use <place> --answer "<words>"`.

| Place      | What git sends                                                                   | What stays on this computer | Where the user works with the agent |
| ---------- | -------------------------------------------------------------------------------- | --------------------------- | ----------------------------------- |
| `shared`   | `checks/`, the rules in `AGENTS.md`, and the hooks, the sandbox and the reviewer | Nothing                     | In the project folder               |
| `personal` | Only the code of the project                                                     | The whole environment       | In the project folder               |
| `copy`     | Only the code of the project                                                     | The whole environment       | In a folder of its own              |
| `both`     | Only the code of the project                                                     | The whole environment       | In either folder                    |

The checks, the gatekeeper and the proofs are the same in every place. `personal`, `copy` and `both` keep the environment as one set of locked rules in a folder outside the project, which no sandbox can change. They need nothing on GitHub.

## The lock from the first answer

As soon as the place is chosen, `flow.mjs` locks the agent in chat in the project folder, for Claude Code and Codex. The hooks are hidden from git. From then on the agent can talk, read, search the web and write documents, but no code. In the terminal it can only run the steps of this skill, written exactly like this, from the top folder of the project:

```sh
node "<skill>/scripts/flow.mjs" done confirm --answer "<words>"
```

- One command at a time, with nothing before or after it. Only `flow.mjs`, `look-at-project.mjs`, `check-computer.mjs`, `add-checks.mjs` and `update-checks.mjs` can run. Write words with spaces in double quotes, and leave out `"`, `\`, `$`, `%` and backticks inside them.
- For a copy, write `cd "<the copy>" && ` before the command, or `cd "<the copy>"; ` in PowerShell.
- First run the `try-lock` command that is printed. It must be refused. If it is not, the chat does not use the lock yet: ask the user to start a new chat in the same folder. In Codex the user trusts the hooks with `/hooks` first. No step goes on before that.
- `flow.mjs do branch`, `do hooks`, `do commit --text "<message>"`, `do check` and `do reviewer --reviewer <name> --agents <claude or codex>` do what the guides otherwise ask the agent to do with git, `checks/hooks/turn-on.mjs`, `checks/check.mjs` and `sbx create`. They run only after the consent, and only when the tests run in the sandbox that the user chose. In a copy, `do commit` replaces the setup commit, so there is always one. With the hook `review`, `do commit` answers with a command for the user instead, because an agent cannot approve its own setup.
- Everything else that installs, writes code or runs a free command is for the user: show the exact command, and let the user run it in an own terminal. That goes for programs, packages, `done tests-today --command`, `git init`, `--project` and the files that the checks need.
- Never look for a way around the lock. If a step cannot be done, say so.

The lock ends by itself when the setup is ready. The guard that the user chose for the agents then takes over, and with `copy` nothing is left in the project folder except [its git hooks](#the-git-hooks-from-the-first-answer). When the user chooses `--agents none`, the code of the project runs directly on the computer, so the setup stops after the consent until the user has taken the lock away in an own terminal with `flow.mjs remove-lock`. The same command is for a user who wants to stop a setup halfway. Never run it for the user, and never suggest it to get work done: a step that cannot be done is a fault in the setup, so say so and stop.

If the folder of this skill was moved or removed during a setup, put it back in the same place and go on. Otherwise the user deletes the entry with the text `The agent is locked while NoSlop is being set up` in `.claude/settings.local.json` and `.codex/hooks.json`, and the file `noslop/lock.json` in the git folder.

A file with hooks that the project already shares in git is never changed. That agent is then not locked, and the program says so. Tell the user. The setup goes on with the other agent, or when the user has taken the lock away with `flow.mjs remove-lock`.

### When the user wants the agent to write in the project

The user runs `flow.mjs unlock` in an own terminal. For 30 minutes the agents can write code files in the project folder. It works in a project folder where an agent is locked, when the setup is ready or runs in a locked folder of its own. While a setup with `shared` is under way it is refused, because its steps could run what the agent wrote. For the same reason, after an opening only the user can choose `shared` and run steps in the project folder itself, also when the lock is closed again. Nothing else opens:

- The agents still cannot run commands, commit, push, change a hook or write in `.git`, `checks/`, folders that start with a dot, the folder of the project's own git hooks, files with secrets or instructions, or files that Windows starts as programs.
- The code is not approved by this. It stays in the project folder, and a push of it is stopped.
- After 30 minutes the lock closes by itself, and `flow.mjs lock` closes it at once. What was written stays. The user can open it again. The agent then gives the files to the gatekeeper with [the tool `hand_in`](protected-launcher.md#from-chat-to-pull-request), and every test, every check and the reviewer must pass.

### The git hooks from the first answer

The project folder gets its git hooks together with the lock, before anything else. They stay when the lock is opened or taken away.

- `pre-push` stops every commit that the gatekeeper has not approved for exactly that branch, also for the user. Commits that are on GitHub already can be pushed again, but not to main. A person can send the first commits to an empty project on GitHub.
- With `personal`, `copy` and `both`, `pre-commit` stops agents from committing in the project folder.
- When the setup is ready, `personal`, `copy` and `both` keep them when the user chose `check-push` and `check-commit`. With only `protect-main`, only a push to main is stopped. With `shared`, the hooks of the checks replace them.
- Hooks that an earlier setup left behind are replaced. A hook of the project itself, or `core.hooksPath`, is never changed. The program then says that the project is not guarded, and the setup is not ready until the user has chosen: take the own hooks away, or go on without the guard with `flow.mjs without-hooks --answer "<words>"`. With such hooks, the user runs `do branch` and `do commit`, because the hooks run code of the project.
- When the user stops using NoSlop, `flow.mjs remove-lock` names the files of the guard, and the user deletes them.
- Never rename, remove or go around these hooks, and never ask the user to do it to get further.

## Shared

Follow the steps in the project folder. The gatekeeper compares with main on GitHub, which must already have `checks/`. Otherwise choose another place, or set up the checks without an agent first and merge them.

## Only on this computer

With `personal`, `copy` and `both`, follow [private setup](private-setup.md) in the folder that is printed. The setup is done once, and a merge needs no new setup.

With `personal` and `both` the project folder is connected when the setup is ready:

- The guard is written in `.claude/settings.local.json` and `.codex/hooks.json`, and the connection to the tool `build` in `.mcp.json` and `.codex/config.toml`. Git ignores them on this computer. If the project already shares one of them in git, the step `consent` stops and changes nothing. Ask the user to take it out of git, or to choose `copy`.
- From then on the agents can only read in the project folder. They get code written with [the tool `build`](protected-launcher.md#from-chat-to-pull-request). Say this before the user chooses.
- The user starts a new chat in the project folder, because the connection is read when a session starts.
- The git hooks that the user chose work in the locked folder. The project folder has [its own two](#the-git-hooks-from-the-first-answer).
- These places need an agent. Without one, choose `copy` or `shared`.

## In a copy

This holds for the locked folder of all three places. The copy follows main: when a new task starts, the tool `build` fetches the newest main and lays the same approved rules on top, without new proofs. A task that is under way gets the new code when it goes on. Without main on GitHub the copy follows main on this computer. It stops and changes nothing when main has another version of a file that is a rule of the copy or that decides how code is judged, such as `checks/` or the settings of a lint tool, and when the history of main was changed. The same holds for the files of this skill. Settings inside files such as `package.json`, `pyproject.toml` and `.npmrc` follow main, as everywhere else, unless the setup changed those files itself. Then every later change of them on main stops the copy, and so it is for `.gitignore`. When the copy has stopped like this, run `flow.mjs draft --from <the old copy>` in the project. It makes a new copy with the same answers, and every proof is done again. Remove the old copy only after a yes, and only when no task in it is unfinished. Never edit files in the copy by hand, because an interrupted move replaces them.

### Change the rules of a copy

Only the user changes the rules, and nobody edits them by hand. When the user asks for another hook or lint rule, the agent in chat prepares it with the tool `rules`. That changes nothing. It answers with a command, and the user runs it in an own terminal. The command shows the whole change and waits for `yes`. Then it runs the checks with the new rules. If they are not green, or if the command is interrupted, the old rules are in force again. Nothing is sent to GitHub.

- Never run the command for the user. It refuses to start outside a terminal.
- It waits until no task is running. A task that goes on later is judged by the new rules, also when its code was approved but has not become a pull request yet.
- Another reviewer, sandbox or agent has to be proven with the agents. Use `flow.mjs draft --from <the old copy>` for that, and for a newer version of this skill.
- A proposal can change the settings of lint tools, and in `checks/` only `settings.json`, `own-hooks.json` and your own lint rules in `rules/`. The programs that judge and the other rules come with the skill.
- A proposal cannot change the files that lock the agent, such as `.claude/settings.json` and `.mcp.json`. Only a hook that is turned on or off changes them.
- Lists of packages, such as `package.json`, belong to the project and cannot be changed here. They get [a pull request of their own](protected-launcher.md#packages).

### From a copy to a pull request

The gatekeeper judges in the copy. After the approval, the tool `build` makes one new commit of the newest main that the task was built on and the files that the task changed. It has the same author and text, and nothing of the environment. The branch is pushed from the project, and the pull request is opened with `gh`. Without `gh` the user gets a link.

- A task cannot change a file of the environment. It is sent back before the user is asked. `tsconfig.json` and the settings of the lint tools are such files when the setup made them. The package list and `.gitignore` belong to the project: the setup keeps its own tools in `checks/tools.json` and never changes them. In a copy from an earlier version of this skill the setup did change them, and there a task cannot add a package. Make a new copy with `flow.mjs draft --from <the old copy>` for that.
- The approved code becomes a branch in the project, and nothing is pushed, when the project has no address on GitHub, when main is not there yet, when main on this computer has commits that are not there, when git pushes to another address than it fetches from, or when the project has a `pre-push` hook. The answer says which one it is.
- A branch that has other work is never overwritten, here or on GitHub.
- GitHub does not have the checks, so it cannot run them. The gatekeeper on this computer is the only one that judges. Merge open pull requests one at a time.

## A setup from an earlier version

Earlier, `personal` kept `checks/` in the project, and `both` was set up twice. Such a setup keeps working and is not changed by itself. Go on with `flow.mjs start` and `status` in the project, as before. To change to the locked rules, ask the user and run `where --use <place> --again`. The old setup stays in force until the new one is ready, and its `setup.json` is then moved aside. When main already has `checks/`, the new setup updates them in the locked folder, and main keeps its own files until the user removes them.

## Change the place later

Ask, and run `where --use <place> --again --answer "<words>"` in the project. It goes through the steps again and removes nothing. When the choices move from this computer to the project, move `noslop/settings.json` and `noslop/place.json` in the git folder, and the four files of the guard and the connection, away after a yes, or they stay in force. The same four files stay after a change from `personal` or `both` to `copy`.
