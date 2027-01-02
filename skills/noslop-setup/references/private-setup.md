# Set up only on this computer

The project folder is [locked for the agent](where.md#the-lock-from-the-first-answer) from the first answer until the copy is ready. The user runs every command that is not a step of `flow.mjs` or a script of this skill. Explain that this creates a separate local working copy of the committed files on local `main`. Ask before copying. The original checkout, its remotes and its hooks stay separate. Do not copy credentials, ignored files or uncommitted changes. A new repository needs a first commit by the user. Check that the selected local main is current.

1. Run `node <skill>/scripts/flow.mjs where --use <personal, copy or both> --answer "<words>"` in the project, on local `main`. Files that are not committed stop it, except the folder of this skill, which may stay as it was downloaded. Use the printed private folder for every later command, including status and work. Keep the skill path absolute. The draft already has a setup branch. No remote is required.
2. Follow the project questions and get the consent. Run `done branch`. Nothing is installed in the folder yet. Keep the default base setting `origin/main`. The private folder has a local main for comparison. Never add an origin to it.
3. Obtain the user's choice of an isolated reviewer. In the printed private folder create the separate reviewer with `flow.mjs do reviewer --reviewer <sandbox> --agents <claude or codex>`. It gets a copy of the folder and no connection to GitHub. Never mount the original project for this review. Offer [a reserve](gatekeeper.md#a-reserve-when-the-reviewer-cannot-answer), made in the same way. Then run `done reviewer --reviewer <sandbox> [--reserve <sandbox>] --answer "<words>"`. Until the next step is done, the same command names another one.
4. Obtain permission for the [live agent trials](protected-launcher.md), let the user sign in, and run `done sandboxes --live --agent-test`. It proves the sandbox of every agent, the reviewers and the program for the tests. `add-checks.mjs` and `update-checks.mjs` stop until this is done.
5. Install or update the checks in the private folder and run `done checks`, which also writes the proven reviewers in the settings. Never put credentials there. Follow the printed steps for the test sandbox and the hooks. Do not launch a coding task.
6. Show the user the diff, including the reviewer name, hook files and project rules. Commit it with `flow.mjs do commit --text "<message>"`, which the user runs when the hook `review` is chosen, run `flow.mjs do check` and prove the green result. `done agent-sandbox` binds the proven sandboxes to that commit without using a model. Follow the prompts through the tool trials. If any check fails, stop and correct it before proceeding.

The setup stays on this computer. Nothing of it is sent, and no branch is made in the project.

## A draft without a chosen place

`flow.mjs draft` in a project that never chose a place starts a copy with the older order: the reviewer is named after the checks, the live trial comes after the green check, and the step `placement` asks for the destination. Use `done placement --keep <choice> --answer "<words>"`.

| Choice       | Effect                                                                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `private`    | Keep everything in the private folder. No branch is created in the original project.                                                                              |
| `local-main` | Prepare the local branch `setup/noslop` in the original project. Wait for the user to fast-forward local main to the exact reviewed commit. Only the user merges. |
| `share`      | Prepare the same branch for the user's later review and publication. Leave main untouched. Run checks in the original project before any later push.              |

With `local-main` and `share`, the hook files are part of the commit. With an agent they stop the agents of everyone who trusts the hooks of the project, also those who have not set up a sandbox. Say this before the user chooses, and recommend `private` when others work in the project.

## When it is ready

The setup never pushes itself, opens a pull request for it or merges. Never replace an existing branch. Run `done report --text "<summary>"` in the private folder and verify `status`. Activation binds this folder, commit and choices. When main moves, the copy [follows it by itself](where.md#in-a-copy). The user can [change a hook or a lint rule](where.md#change-the-rules-of-a-copy) with a command in an own terminal. For another reviewer, sandbox or agent, make a fresh draft from the original project. `flow.mjs draft --from <the old copy>` keeps the answers and does every proof again.

With `copy`, work only in the printed private folder. Its protections do not cover the original checkout. With `personal` and `both`, [the project folder is connected](where.md#only-on-this-computer) and guarded too. Other clients are never covered. With the gatekeeper, the tool `build` [hands over the approved code](where.md#from-a-copy-to-a-pull-request) as a pull request with only the files of the project. Never push a private branch or its setup history yourself. The private environment stays local even if the user shares the settings.
