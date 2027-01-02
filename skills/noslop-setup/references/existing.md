# A project that already has code

The project's own files, rules and hooks stay. Old errors stop nothing. Only new ones do.

While the setup is going on, [the agent is locked](where.md#the-lock-from-the-first-answer). Where this guide says to install, write or run something, use the steps of `flow.mjs`, and give the user the other commands to run in an own terminal.

## 1. Read it

1. Run `node <this skill's folder>/scripts/look-at-project.mjs`. It changes nothing. It lists what the project has, area by area, and what it did not find.
2. Read the README and the instructions for agents. Find the commands for tests, lint and build that people really use.
3. If the script names uncommitted files, stop and ask the user to commit or save them first. It leaves out the folder of this skill. Never ask the user to commit or move that one.
4. Run each command for lint, types, build and tests once, if it only reads. A tool that is listed may still not work. If the packages are not installed, ask before you install them. Errors in `.claude/` or another agent folder come from NoSlop, not from the project. Count them apart.
5. Check that the tests pass today. If they do not, tell the user before anything is added, because a red test stops every push.

The script knows the common tools, not all of them. Before you call something missing, look in the project for another tool that does the same job. Ask only about what you cannot read from the project.

## 2. Show what the project already has

Tell the user in your own words what the project is about, and ask if that is right. These are the steps `retell` and `confirm`. Then run the tests, in the step `tests-today`.

The list comes next, on its own, before any suggestion. The user should recognise the project and be sure that nothing was missed.

1. Show one table with every area in [choices.md](choices.md#the-areas) that fits the project, and add the build, the package manager and the instructions for agents:

   | Area           | What you have              | Does it work?              |
   | -------------- | -------------------------- | -------------------------- |
   | Lint           | ESLint, `eslint.config.js` | Yes, no errors             |
   | Tests          | Vitest, 42 test files      | Yes, all pass              |
   | Git hooks      | `.githooks/pre-commit`     | No, they are not turned on |
   | Leaked secrets | Nothing found              |                            |

   Say what you ran and what you saw. If you did not run it, write "Not tried" and why. If a tool only fails on the agent folders, write that the project's own code is fine and that NoSlop has to be kept out of that tool.
2. Ask whether the list is right, and whether something is missing. Suggest nothing yet. Wait for the answer.

## 3. What the project already has

Whatever covers an area and works stays. Never suggest replacing it with ours.

| The project has                                                                                                           | Do this                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A lint tool that is not ours, such as ESLint                                                                              | Keep it. Leave `biome` or `ruff` out of `--tools`, and add its command as `--own-check "Project lint=<command>"`. Offer [our lint rules](choices.md#our-lint-rules-in-another-lint-tool) in it.                                                               |
| Prettier, Black or another formatter                                                                                      | Keep it. If it has a command that only checks, offer it as an own check.                                                                                                                                                                                      |
| mypy or another type checker                                                                                              | Keep it. Leave ours out of `--tools`, and add its command as an own check.                                                                                                                                                                                    |
| Biome, Ruff, TypeScript or Pyright, with its own settings, also as `biome.jsonc`, `.ruff.toml` or inside `pyproject.toml` | Keep the settings and put the tool in `--tools`. Then only new errors stop. Ask whether our rules may be added: no timers, and no `useEffect`. Show them. Never remove a rule. If `add-checks.mjs` says to compare a file with the template, keep the user's. |
| A tool that also reads the agent folders or `checks/`                                                                     | [Keep our folders out](choices.md#keep-our-folders-out-of-the-users-tools). Tell the user which file changes.                                                                                                                                                 |
| Hooks in a folder such as `.githooks`                                                                                     | Add `--own-hooks .githooks`, and they run first. If `core.hooksPath` is set, ask before you unset it.                                                                                                                                                         |
| Hooks in `.git/hooks`                                                                                                     | Ask whether they may be copied to `.githooks`, so the whole team gets them. Then do as above, and use `turn-on.mjs --replace`.                                                                                                                                |
| Husky                                                                                                                     | `npm install` points git back to Husky. Keep it, and add one line to each file: `node checks/hooks/git-hook.mjs pre-commit "$@"` in `.husky/pre-commit`, and the same for `pre-merge-commit`, `commit-msg` and `pre-push`.                                    |
| Something that is there but does not work                                                                                 | Say what is wrong and suggest a repair. Ask before you repair or replace it.                                                                                                                                                                                  |

## 4. Suggest what is missing

1. Name the areas that are covered in one line, so the user sees that they stay as they are.
2. Put only the areas that are missing or do not work in the list, as in [How to ask](choices.md#how-to-ask). The rule against comments is our own, so offer it also when the project has a lint tool.
3. Run `add-checks.mjs` as in [checks.md](checks.md), with the user's choices and `--list` added. It writes nothing.
4. Show one list, in plain words, and wait for one yes. Change nothing that is not on it.
   - **Stays as it is:** what the project already has.
   - **Repaired:** what does not work today, and the settings that keep our folders out of the project's tools.
   - **Added:** the tools the user chose, and the new files.
   - **Gets more lines:** for example `package.json` and `.gitignore`.
   - **Left alone:** files that already have other content.
   - **Hooks:** which exist, whether they are turned on, and what happens to them. Then each of ours, what it does and the risk without it.
   - **To install:** from `check-computer.mjs`.

If the user wants nothing of ours, decline the step `choices` with their answer, and give the report. The list of what the project has is still useful.

## 5. Do it

1. Make a branch from the latest main branch, such as `add-checks`.
2. Install the project's own packages first. Missing packages look like type errors.
3. Follow [checks.md](checks.md), including the proof. In the first full check, every own check must be OK. If it says LOOK, run the command in the project: if it works there, it needs git or a file that is not in the commit, so tell the user. It also says LOOK when the command fails on the main branch, for example because of the agent folders. Say that the command then stops new errors only after this pull request is merged.
4. Run `git status` and compare it with the list. Undo anything that is not on it.
5. Show the user how many old errors each of our tools found. Offer to clean them up in a separate pull request, never in this one.
