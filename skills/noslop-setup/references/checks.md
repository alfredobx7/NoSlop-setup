# The checks

The checks run the tools that the user chose in [choices.md](choices.md), the build and the tests. A push needs a green result for that exact commit.

## Add them

1. Add the files, with the project's own commands:

   ```bash
   node <this skill's folder>/scripts/add-checks.mjs --for web --tools biome,ast-grep,gitleaks --tests "node --test" --test-file "node --test"
   ```

   - `--for` is `web` (JavaScript, CSS, HTML), `typescript`, `python`, or several with commas.
   - `--tools` is what the user said yes to: `biome`, `typescript`, `ruff`, `pyright`, `ast-grep`, `gitleaks`, or `none`. Always write it out, because every tool is added without it.
   - `--test-file` must start without a shell. For Vitest: `"node node_modules/vitest/vitest.mjs run"`.
   - `--tests` can be any command, such as `"pnpm vitest run"`.
   - Add `--claude` when the project is used with Claude Code and `--codex` when it is used with Codex. They add the hook that starts the dashboard with every session, so never leave them out. Folders such as `.claude/` and `.agents/` in the project are found without the options.
   - Add `--build "<command>"` when there is a build, and `--base main` when there is no GitHub repository.
   - A project without `package.json` does not get one. The tools are then installed inside `.git`, so the project's own tools never see them.
   - It never changes a file that has other content. It lists those files, so show them to the user.
   - It never writes through a link that leads out of the project, such as a `.gitignore` that several projects share. It then stops and changes nothing. Show the user the links, and never change what they point to.
   - Add `--github` when the user says yes to checks on GitHub. See [On GitHub](#on-github).
   - Add `--own-check "<name>=<command>"` for a tool that the project already has, or that the user chose instead of ours. It can be repeated.
   - Add `--own-hooks <folder>` when the project keeps git hooks in a folder.
   - Add `--list` to see what would happen without writing anything.
2. Run the commands it prints: install the packages, turn on the git hooks, and try a screenshot. Skip `turn-on.mjs` when the user said no to the git hooks, and the screenshot when the user said no to screenshots.
3. If the user wants screenshots, the screenshot works and the project has pages, set `"screenshots": true` in `checks/settings.json`. If it fails, leave it off and tell the user the reason.
4. [Keep our folders out of the user's tools](choices.md#keep-our-folders-out-of-the-users-tools): the test runner, and every lint tool or formatter that is not ours.
5. Adjust what the project needs:
   - `types` in `tsconfig.json`, such as `["node"]`, only when that package is installed.
   - `javascript.globals` in `biome.json` for plain scripts that share functions.
   - `alsoCopy` in `checks/settings.json` for files outside git that the tests need. Never name a file with real secrets.
   - Import boundaries, when the project has separate processes or layers (rule 6).

## On GitHub

Only for a project on GitHub. Ask the user: **Should GitHub check every pull request too?** Explain in plain words:

- A pull request that changes more than 400 lines of code is stopped. Added and removed lines count. Tests, documentation, lint and lock files do not.
- Lint, types, secrets, the build and the tests run on GitHub's computers, where `--no-verify` does not help.
- It is free for public repositories. Private ones use the minutes in the user's GitHub plan.

On a yes, add `--github`. It writes `.github/workflows/pull-request.yml`. Without a yes, leave it out.

1. Read the install commands in the file and correct them if the project needs something else, such as another Node.js version, Python packages or a database.
2. Change the limit with `"mostCodeLines"` in `checks/settings.json`, only when the user asks. The limit and the script on the main branch are used, so a pull request cannot raise its own limit by changing `checks/`. It can still change the workflow file, so read every change to `.github/workflows/` before you merge. Folders that should not count go in `"notCountedFiles"`.
3. Try the limit: `node checks/pr-size.mjs`.
4. A red check does not stop a merge until it is required. After the first pull request has run, the user opens **Settings**, **Rules**, **Rulesets**, the ruleset for the main branch, turns on **Require status checks to pass**, and adds **Code lines** and **Lint and tests**.

## Prove them

Do this where the user can see it, and undo every error afterwards. Leave out a step for something the user did not choose.

1. Make one error that each chosen tool should find, such as a comment in a code file for the rule against comments, and run `node checks/check.mjs --fast`. It must stop, with the file and the line. For an own check, run its command directly, because `--fast` does not run it. It must fail.
2. Try to commit on `main`, with the hook itself, so no commit is made: `git switch main`, then `sh "$(git rev-parse --git-common-dir)/hooks/pre-commit"`. It must stop. Go back to the branch.
3. Run `node checks/hooks/start-dashboard.mjs`, as the agent does at every new session. It must print an address.
4. Commit the setup and run `node checks/check.mjs`. It must be green. Show the user the dashboard.

In Claude Code, that check needs proof that `poteto-mode/SKILL.md` was read in the same session. The new hooks save the proof, so read the file once more after they are in place. If the check still says that pstack has not been read, the session does not use the new hooks yet. Ask the user to run `node checks/check.mjs` in their own terminal, or to start a new session in the project. Never write the proof yourself.

If an error is not stopped, the setup is not done. Find out why.

## Tell the user

Leave out what the user did not choose.

- The dashboard: it starts with every new session in Claude Code and Codex, and opens in the browser unless it is already running. `"openLog": false` in `checks/settings.json` turns the opening off. It shows every branch, what was checked, the files and the tests. `node checks/dashboard.mjs --address` says where it is, and `--stop` stops it. When Claude Code started it, it runs until the computer is turned off. With only Codex, it runs as long as a Codex session is open. With another agent, start it with `node checks/dashboard.mjs`.
- In Codex, the user approves the hook once. Tell them how: open a terminal in the project, run `codex`, say yes if it asks to trust the folder, type `/hooks`, choose the hook that starts the dashboard, and trust it. Then start a new session. A hook that changes in an update needs a new yes. The agent may need a yes to run the commands in `checks/` outside the Codex sandbox, because the sandbox can stop them from starting git.
- What is stopped: commits and pushes to `main`, new errors, secrets, AI tools named as author, and pushes without a green check.
- No comments in code, except `WHY:` with a reason and a link, a shebang line and license text.
- Everyone who clones the project installs its packages and runs `node checks/hooks/turn-on.mjs` once. If `checks/tools.json` exists, they also run `node checks/install-tools.mjs`. Write that in the README.
- Hooks only protect this computer. On GitHub, the user turns on branch protection: **Settings**, **Rules**, **Rulesets**, **New branch ruleset**, set it to **Active**, choose the default branch, and turn on **Require a pull request before merging** and **Block force pushes**. Private repositories may need a paid plan.
- If the project is on GitHub, offer Dependabot alerts. The user turns them on under **Settings**, **Advanced Security**.
