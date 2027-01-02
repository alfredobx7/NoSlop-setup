# The checks

The checks run the tools that the user chose in [choices.md](choices.md), the build and the tests. A push needs a green result for that exact commit.

With `check-commit` enabled, a commit is judged by exactly what is in it. The code, `checks/settings.json`, `checks/own-hooks.json` and the rules of every tool are read from the index, in a temporary copy. The working folder is never changed. A commit is not stopped only because the folder differs from it, so `git add -p` works. When a file with rules in the folder is not used, a note names it and says how to add it. The commit stops when `checks/settings.json` or a chosen `gitleaks.toml` is missing from it, so add the rule files together with the first commit. The copy links to the installed packages. Two things still come from the folder: the programs that git runs, in `checks/` and the folder with your own hooks, and code that an installed package points to, such as a Python editable install. The push check runs the same programs, so review changes to them. A manual `node checks/check.mjs --fast` checks the working files, also new ones, and grants no push receipt.

## Add them

While the setup is going on, [the agent is locked](where.md#the-lock-from-the-first-answer). Where this guide says to install, write or run something, use the steps of `flow.mjs`, and give the user the other commands to run in an own terminal.

1. Add the files, with the project's own commands:

   ```bash
   node <this skill's folder>/scripts/add-checks.mjs --for web --tools biome,biome-format,ast-grep,gitleaks --tests "node --test" --test-file "node --test"
   ```

   - `--for` is `web` (JavaScript, CSS, HTML), `typescript`, `python`, or several with commas.
   - `--tools` is what the user said yes to: `biome`, `typescript`, `ruff`, `pyright`, `ast-grep`, `gitleaks`, `biome-format`, `ruff-format`, or `none`. Always write it out, because every tool is added without it.
   - `--test-file` must start without a shell. For Vitest: `"node node_modules/vitest/vitest.mjs run"`.
   - `--tests` can be any command, such as `"pnpm vitest run"`.
   - It stops until the step `consent` in `flow.mjs` is done. The hooks and the agents come from that yes, so they are not options here.
   - Add `--build "<command>"` when there is a build, and `--base main` when there is no GitHub repository.
   - A project without `package.json` does not get one. The tools are then installed inside `.git`, so the project's own tools never see them.
   - It never changes a file that has other content. It lists those files, so show them to the user.
   - It never writes through a link that leads out of the project, such as a `.gitignore` that several projects share. It then stops and changes nothing. Show the user the links, and never change what they point to.
   - Add `--github` when the user says yes to checks on GitHub. See [On GitHub](#on-github).
   - Add `--own-check "<name>=<command>"` for a tool that the project already has, or that the user chose instead of ours. It can be repeated. The page `/environment` also shows the checks and hook commands that the project already has.
   - Add `--own-hooks <folder>` when the project keeps git hooks in a folder.
   - Add `--list` to see what would happen without writing anything.
2. Run the commands it prints: install the packages, turn on the git hooks, format the code, and try a screenshot. Skip the screenshot when the user said no to screenshots.
3. If the user wants screenshots, the screenshot works and the project has pages, set `"screenshots": true` in `checks/settings.json`. If it fails, leave it off and tell the user the reason.
4. [Keep our folders out of the user's tools](choices.md#keep-our-folders-out-of-the-users-tools): the test runner, and every lint tool or formatter that is not ours.
5. Adjust what the project needs:
   - `types` in `tsconfig.json`, such as `["node"]`, only when that package is installed. When Node.js runs the TypeScript files itself, imports end in `.ts`, and `allowImportingTsExtensions` with `noEmit` is needed too.
   - `javascript.globals` in `biome.json` for plain scripts that share functions.
   - `alsoCopy` in `checks/settings.json` for files outside git that the checks or tests need, such as generated code. The commit check and the push check bring them along. Never name a file with real secrets.
   - Import boundaries, when the project has separate processes or layers (rule 6).

## Pull requests

`node checks/pr.mjs` pushes the branch and opens the pull request. The text has `## What's new` and `## Why`, in under 200 words. The program fills in `## Tests run` from the green check, and the images.

- The text is in English. If the user wants another language, set `"pullRequestLanguage": "any"` in `checks/settings.json`.
- No name of an AI tool passes, in the title, the text, a commit or the branch. A file name such as `.claude/settings.json` is fine.
- Images are only for a change of the design, such as a dashboard that looks different. Then `--screenshot` is needed, or `--video` for something that moves. New logic in the same file needs none.
- An image can also prove a result. Add it only when it shows something that the tests cannot.

## On GitHub

Only for a project on GitHub. Ask the user: **Should GitHub check every pull request too?** Explain in plain words:

- A pull request that changes more than 400 lines of code gets a warning, and is not stopped. Added and removed lines count. Tests, documentation, lint and lock files do not.
- Lint, types, secrets, the build and the tests run on GitHub's computers, where `--no-verify` does not help.
- The title, the text, the branch name and the commits are read too. The text needs its headings, English and no names of AI tools. Pull requests from Dependabot do not have the headings, so do not require this check if the project uses them.
- It is free for public repositories. Private ones use the minutes in the user's GitHub plan.

On a yes, add `--github`. It writes `.github/workflows/pull-request.yml` and `pull-request-text.yml`. Without a yes, leave it out.

1. Read the install commands in the file and correct them if the project needs something else, such as another Node.js version, Python packages or a database.
2. Change the limit with `"mostCodeLines"` in `checks/settings.json`, only when the user asks. The limit and the script on the main branch are used, so a pull request cannot take away its own warning by changing `checks/`. It can still change the workflow file, so read every change to `.github/workflows/` before you merge. Folders that should not count go in `"notCountedFiles"`.
3. Try the limit: `node checks/pr-size.mjs`.
4. A red check does not stop a merge until it is required. After the first pull request has run, the user opens **Settings**, **Rules**, **Rulesets**, the ruleset for the main branch, turns on **Require status checks to pass**, and adds **Code lines**, **Lint and tests** and **Title, text and commits**.

## Prove them

Do this where the user can see it. `flow.mjs` does most of it, in the steps `git-hooks`, `agent-hooks`, `green` and `trial`. A step for hooks that the user said no to is left out by itself.

1. The step `git-hooks` pushes to the main branch of an empty folder on this computer. Our hook must stop it. Without `protect-main`, it only sees that the other git hooks are on.
2. If the user chose the dashboard, run `node checks/hooks/start-dashboard.mjs`, as the agent does at every new session. It must print an address.
3. Commit the setup and run `node checks/check.mjs`. It must be green. Show the user the dashboard. Then finish the step `green`.
4. The step `trial` writes one error for each tool, and sees that the tool stops it. It works in a copy of the last commit, so nothing in the project changes. The copy has its own copy of the installed packages, never links to them. That takes longer in a project with many packages. Without a [sandbox](choices.md#sandbox), a command can still reach other folders by their full path, and some Python programs, such as `.venv/bin/pytest` and `.venv\Scripts\pytest.exe`, start the original Python. `python -m pytest` does not. An own check needs an error from you: `done trial --error "Project lint|src/noslop-trial.js|<text that the lint tool stops>"`. Do the same for a tool of ours that only reads some folders, such as `--error "biome|src/noslop-trial.js|debugger;"`. The dashboard page `/environment` shows every sandbox and container on the computer, first those of this project, and reads them again when you come back to the tab.

With the hook `pstack`, that check needs proof that `poteto-mode/SKILL.md` was read in the same session. The new hooks save the proof, so read the file once more after they are in place. If the check still says that pstack has not been read, the session does not use the new hooks yet. Ask the user to run `node checks/check.mjs` in their own terminal, or to start a new session in the project. Never write the proof yourself.

If an error is not stopped, the setup is not done. Find out why.

## Tell the user

Leave out what the user did not choose.

- The dashboard: it starts with every new session in Claude Code and Codex, and opens in the browser unless it is already running. There is one for each project, also when several agents and worktrees share it, and its name is at the top. A check never opens a page of its own: it prints the address of the page. `"openLog": false` in `checks/settings.json` turns the opening off. It shows every branch, what was checked, the files and the tests. The page "Development environment" (`/environment`) shows every hook, linter, type check, dependency and program, with its settings and version, read by the computer without AI. A git hook that starts the checks through another script counts as connected once they have started through it. `node checks/dashboard.mjs --address` says where it is, and `--stop` stops it. When Claude Code started it, it runs until the computer is turned off. With only Codex, it runs as long as a Codex session is open. With another agent, start it with `node checks/dashboard.mjs`.
- Only one full check runs at a time on a computer, also across projects. The others say which project they wait for, and start by themselves. `--fast` never waits. If another program uses port 4746, a check says so and starts anyway, usually within 10 seconds. Set `NOSLOP_CHECK_PORT` to another port, the same for every project.
- In Codex, the user approves the hooks once. Tell them how: open a terminal in the project, run `codex`, say yes if it asks to trust the folder, type `/hooks`, read the hooks from this project, and trust them. Then start a new session. A hook that changes in an update needs a new yes. The agent may need a yes to run the commands in `checks/` outside the Codex sandbox, because the sandbox can stop them from starting git.
- What is stopped, from the hooks that the user chose, and the risk of each hook that they said no to. Say each risk once.
- With the gatekeeper: the user writes what they want in chat, and gets a pull request. They start nothing by hand. Both agents need a new session first.
- How to change it: "Take away the dashboard" in chat is enough.
- No comments in code, except `WHY:` with a reason and a link, a shebang line and license text.
- Everyone who clones the project installs its packages and runs `node checks/hooks/turn-on.mjs` once. If `checks/tools.json` exists, they also run `node checks/install-tools.mjs`. Write that in the README.
- Hooks only protect this computer. On GitHub, the user turns on branch protection: **Settings**, **Rules**, **Rulesets**, **New branch ruleset**, set it to **Active**, choose the default branch, and turn on **Require a pull request before merging** and **Block force pushes**. Private repositories may need a paid plan.
- If the project is on GitHub, offer Dependabot alerts. The user turns them on under **Settings**, **Advanced Security**.
