# Install privately, then choose where to keep the setup

Use the trusted operator's terminal. Explain that this creates a separate local working copy of the committed files on local `main`. Ask before copying. The original checkout, its remotes and its hooks stay separate. Do not copy credentials, ignored files or uncommitted changes. A new repository needs a first commit by the user. Check that the selected local main is current.

1. Run `node <skill>/scripts/flow.mjs draft` in the project, on local `main`. Files that are not committed stop it, except the folder of this skill, which may stay as it was downloaded. Use the printed private folder for every later command, including status and work. Keep the skill path absolute. The draft already has a setup branch. No remote is required.
2. Follow the project questions and get installation consent. Run `done branch`, install or update checks in the private folder and run `done checks`. Keep the default base setting `origin/main`. The private folder has a local main for comparison. Never add an origin to it.
3. For Gatekeeper, obtain the user's choice of an isolated reviewer. From the printed private folder create the separate reviewer with `sbx create --clone --deny-network "github.com,**.github.com,**.githubusercontent.com" --name <sandbox> codex .` or the selected agent. Never mount the original project for this review. Then run `done reviewer --reviewer <sandbox> --answer "<words>"`. The installer records its name in the draft settings. Never put credentials there. Follow the printed steps for isolation and hooks. Only the trusted installer works here before verification. Do not launch a coding task.
4. Commit the reviewed setup as one commit, run `node checks/check.mjs` and prove the green result. Obtain permission for the [live agent trials](protected-launcher.md). Follow the prompts through the tool trials. If any check fails, stop and correct it before proceeding.
5. Show the user the diff, including the reviewer name, hook files and project rules. Ask for the destination now. Use `done placement --keep <choice> --answer "<words>"`.

| Choice       | Effect                                                                                                                                                            |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `private`    | Keep everything in the private folder. No branch is created in the original project.                                                                              |
| `local-main` | Prepare the local branch `setup/noslop` in the original project. Wait for the user to fast-forward local main to the exact reviewed commit. Only the user merges. |
| `share`      | Prepare the same branch for the user's later review and publication. Leave main untouched. Run checks in the original project before any later push.              |

With `local-main` and `share`, the hook files are part of the commit. In the modes `sandbox` and `gatekeeper` they stop the agents of everyone who trusts the hooks of the project, also those who have not set up a sandbox. Say this before the user chooses, and recommend `private` when others work in the project.

No choice pushes, opens a pull request or merges. Never replace an existing branch. Run `done report --text "<summary>"` in the private folder and verify `status`. Activation binds this folder, commit and choices. For a changed configuration or a new main, make a fresh draft from the original project.

Work only in the printed private folder. Its protections do not cover the original checkout or other clients. With Gatekeeper use `judge.mjs <task> --local`. Never push a private branch or its setup history. To share just the approved work, export only the approved commit as a patch and review and retest it on a separate project branch. A patch applied to another base needs a new review. The private environment stays local even if the user shares the settings.
