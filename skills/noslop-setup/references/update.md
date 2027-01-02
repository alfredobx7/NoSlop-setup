# Update or remove the checks

The checks in a project are copies. Updating NoSlop itself does not change them.

## Update

While the setup is going on, [the agent is locked](where.md#the-lock-from-the-first-answer). Where this guide says to install, write or run something, use the steps of `flow.mjs`, and give the user the other commands to run in an own terminal.

With an agent in the setup, a guard stops the agent from running these commands. Show the user each command, and let them run it in a terminal.

1. The user runs `npx github:alfredobx7/NoSlop-setup` in the project, so this skill is the newest version. It asks before it overwrites or removes anything. Never choose `--keep` or `--replace` for the user. If `look-at-project.mjs` names uncommitted files, they are committed first. The folder of this skill does not count.
2. Make a branch, such as `update-checks`.
3. Run `node <this skill's folder>/scripts/update-checks.mjs`. It stops until the step `consent` is done. That step also asks about the [sandbox](choices.md#sandbox), which is new. It only shows a list: new files, files to update, files to remove, and files that the user changed. Show the whole list to the user, and ask which they want: keep their files and update everything else (recommended), replace their files too, or stop.
4. Run it again with the answer: `--keep` or `--replace`. Both keep `settings.json`, `own-hooks.json` and the project's own rules, and write the hooks that the user said yes to. Then run `git diff`. With `--keep`, our new version of a file that the user kept is in `.checks/updates`: compare them, and tell the user what is new in ours. With `--replace`, the user's own versions are there.
5. If `package.json` or `pyproject.toml` lists the tools, compare their versions with `templates/versions.json` in this skill. Show the user the differences, and update and install only after a yes.
6. If the project is on GitHub and has no `.github/workflows/pull-request.yml`, ask [the question about GitHub](checks.md#on-github). On a yes, run `add-checks.mjs` again with the same options and `--github`. Give `--tools` the list in `checks/settings.json`, or `none` if the list is empty. It keeps the project's own files, and writes our block in `AGENTS.md` again.
7. A dashboard that is open still runs the old version: `node checks/dashboard.mjs --stop`. The next session starts the new one.
8. If the script says that `gitleaks.toml` misses a block, show the block to the user and add it after a yes.
9. Older versions had no list of hooks. Show all of them with `flow.mjs hooks`, and say which are new. If `docs/project.md` says that the user left something out, keep it that way. Formatting is new as a tool too: offer `biome-format` or `ruff-format`, and run `add-checks.mjs` with it on a yes.
10. Write the answer about the sandbox to the settings: `flow.mjs sandbox --use <choice> --answer "<words>"`.
11. Run `node checks/hooks/turn-on.mjs`, commit, and run `node checks/check.mjs`.

## Remove

Do it in this order, because the hooks stop every commit when `checks/` is gone.

With the gatekeeper a guard stops the agent from changing anything in the project, so it cannot remove the guard either. The user first deletes the entry with the text `Direct host tools are blocked by NoSlop` in `.claude/settings.json`, `.claude/settings.local.json` and `.codex/hooks.json`, and the file `noslop/setup.json` in git's folder (`git rev-parse --git-common-dir`), and then starts a new session. Save the work of unfinished tasks before that.

1. Delete `pre-commit`, `pre-merge-commit`, `commit-msg` and `pre-push` in git's hooks folder (`git rev-parse --git-common-dir`, then `hooks/`), but only files that contain `NoSlop`. With Husky, delete the `git-hook.mjs` lines in `.husky/` instead. Everyone else with a clone must do the same before they pull the removal. If the project has its own hooks in a folder, turn them on again: `git config core.hooksPath <folder>`.
2. Run `node checks/dashboard.mjs --stop`. Delete the entries with `checks/hooks/` or `Direct host tools are blocked by NoSlop` in `.claude/settings.json`, `.claude/settings.local.json` and `.codex/hooks.json`, and the NoSlop block in `AGENTS.md`. Take away the server `noslop` in `.mcp.json`, its two tools and its name in the settings of Claude Code, and the lines from `# noslop:start` to `# noslop:end` in `.codex/config.toml`. Personal choices are in `noslop/settings.json` in git's folder: delete that file too, after a yes.
3. Delete `.github/workflows/pull-request.yml`, if it runs `checks/`. If its checks are required on GitHub, the user removes them from the ruleset first, or nothing can be merged.
4. Delete `checks/` and the settings files that were added, after the user has seen the list. Also remove the `check` script and the tools that were added to `package.json`.
