# A sandbox for the agent

A closed place where a coding agent writes code in its own copy of the project. It is not the [sandbox for the tests](choices.md#sandbox): that one runs the tests, this one is where the agent works.

## Offer it

Offer it with the other choices, or when the user wants an agent to work alone. Nothing is installed or made before a yes.

- **Every agent:** offer and recommend it in the same way for Claude Code and Codex. `--prove` shows on this computer that the sandbox is closed. When the proof fails, say what failed and do not use the sandbox.
- **"You decide"** means our recommendation: make one. Afterwards, list what was done.
- **A no** is written to `docs/project.md`, and the setup is still ready. Choose `--agents none`. Say once that the checks then do not separate an agent from the computer.

## What is needed

- Docker Sandboxes, the program `sbx`. The [installation page](https://docs.docker.com/ai/sandboxes/) has the command for each system.
- A free Docker account.
- About 4 GB of memory for each sandbox.
- On Windows, virtualization turned on.

The user runs `sbx login` for Docker. Before consent, explain [agent sign-in and account scope](protected-launcher.md#sign-in-before-setup). New sandboxes can require a separate login. The agent never handles credentials.

The sandbox of a coding task is made by [the protected launcher](protected-launcher.md), never by hand. Use the commands below for the sandbox of the reviewer. The launcher creates a fresh private source and checks isolation before each coding task.

## Make one

1. Run this in the project's main folder, with `codex` instead of `claude` for Codex:

   ```
   sbx create --clone --memory 4g --name <project>-builder claude .
   ```

   With `--clone`, the project is read-only and the agent works in a copy. Never make one without it.

2. The user starts the agent once in the sandbox, with `sbx run <project>-builder`, and logs in there.
3. Prove that it is closed. Go on only when it shows two sentences and no error:

   ```
   node checks/agents/run-agent.mjs --sandbox <project>-builder --prove
   ```

4. Install what the project needs inside, such as `sbx exec <project>-builder npm ci`.

## Give a task

Write the task to a text file outside the project's git. Then:

```
node checks/agents/run-agent.mjs --sandbox <project>-builder --task <file> --limit 2 --minutes 30
```

- **`--limit`** is the most that Claude Code may use, up to 10. Ask what plan the user has. With a subscription, the number is how the program counts, not a bill. Start low, such as 1 or 2.
- **`--minutes`** is the most time, up to 240. Codex has no `--limit`, so leave that out and use only this.
- On a small plan, run one agent at a time.

## Get the work

The git remote is there only while the sandbox is awake, so wake it first.

```
sbx exec <project>-builder true
git fetch sandbox-<project>-builder <branch>
```

Read the work first. Never run it directly on the computer. Run the checks with the [Docker sandbox for the tests](choices.md#sandbox).

## Stop and remove

- `sbx stop <project>-builder` stops it and frees the memory. The work stays.
- `sbx rm <project>-builder` removes it. Ask first: work that was not fetched is lost.

## What the wall does not stop

- The agent in this chat still works on the computer. Only the agent in the sandbox is closed in.
- The sandbox reaches the internet addresses in `sbx policy ls`, so what is in it can be sent there.
- Never put a GitHub key in the sandbox. The work is fetched from the computer, so none is needed.
