# Choose where the environment should be

This is the first question in a new setup. Nothing is written before the answer.

Run `node <skill>/scripts/flow.mjs where`. It prints four places. Show the user all of them, in the user's language, and wait. Then run `flow.mjs where --use <place> --answer "<words>"`.

| Place      | What git sends                                                                   | What stays on this computer             |
| ---------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| `shared`   | `checks/`, the rules in `AGENTS.md`, and the hooks, the sandbox and the reviewer | Nothing                                 |
| `personal` | `checks/` and the rules in `AGENTS.md`                                           | The hooks, the sandbox and the reviewer |
| `copy`     | Nothing, unless the user later asks for it in the step `placement`               | Everything, in a folder of its own      |
| `both`     | The same as `personal`                                                           | The same as `personal`, and a copy      |

The checks, the gatekeeper and the proofs are the same in every place. If nothing at all may be added to the project, the answer is `copy`.

## In the project

Follow the steps in the project folder. With `personal`:

- The step `consent` saves the hooks and the sandbox in `noslop/settings.json` in the git folder. With the gatekeeper, add `--reviewer <sandbox>`, and `--reserve <sandbox>` for [a reserve](gatekeeper.md#a-reserve-when-the-reviewer-cannot-answer).
- The step `agent-hooks` writes `.claude/settings.local.json` and `.codex/hooks.json`. With the gatekeeper it also writes `.mcp.json` and `.codex/config.toml`, which connect the tool `build`. Git ignores them all on this computer. If the project already shares one of them, the step stops and changes nothing. Ask the user what to do.
- With an agent, `agent-hooks` is the last step. From then on the agents can only read in this folder. They get code written with [the tool `build`](protected-launcher.md#from-chat-to-pull-request). Say this before the user chooses.
- The gatekeeper compares with main on GitHub. If main has no `checks/` yet, the user merges the setup before the step `agent-sandbox`. With `shared`, that order is not possible: choose `personal` or `copy`, or set up the checks without an agent first.

## In a copy

Follow [private setup](private-setup.md) in the folder that is printed. The copy belongs to one commit of main. When main has moved, run `flow.mjs draft --from <the old copy>` in the project. It makes a new copy with the same answers, and every proof is done again. Remove the old copy only after a yes, and only when no task in it is unfinished.

## In both

1. `where --use both` makes the copy first and then starts in the project. If the copy cannot be made, nothing is started.
2. Answer the questions in the project. After `consent` the same answers are in the copy. In a project that already has code, its tests are run once more there, in the step `tests-today`.
3. Finish the copy before the setup in the project is merged, because a copy belongs to one commit of main. Each place needs a reviewer of its own, because a reviewer reads one folder.
4. `flow.mjs status` in the project says ready only when both are.

## Change the place later

Ask, and run `where --use <place> --again --answer "<words>"` in the project. It goes through the steps again and removes nothing. When the choices move from this computer to the project, move `noslop/settings.json` in the git folder and the files that the step `agent-hooks` wrote away after a yes, or they stay in force.
