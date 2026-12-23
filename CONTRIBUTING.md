# Contributing to NoSlop-setup

You can help by reporting a setup problem, improving an instruction or sending a change. If you're new here, try the [setup guide](README.md#get-started) in a disposable project and tell us where you got stuck.

## Report a problem or suggest a change

[Search existing issues](https://github.com/alfredobx7/NoSlop-setup/issues) first. If you find the same problem, add any new details there. Otherwise, [open an issue](https://github.com/alfredobx7/NoSlop-setup/issues/new).

For a bug, include your operating system, Node.js version, the steps to reproduce it, what you expected and what happened. Mention whether you started in an empty folder or an existing project. Share only the relevant error message and remove secrets and personal information.

For a feature, describe the task you're trying to complete and give an example. Discuss larger changes in an issue before writing code so others can help narrow the scope.

## Set up a local copy

1. [Fork the repository](https://github.com/alfredobx7/NoSlop-setup/fork), clone your fork and open the project folder.
2. Install Git, Node.js 22 or newer, pnpm 10.11.0 and Gitleaks. Run `node skills/noslop-setup/scripts/check-computer.mjs` to check your tools.
3. Start from an up-to-date `main` and create a branch with a short English name. For example, to improve the setup guide, run the following commands.

```bash
git switch -c docs/setup-guide
pnpm install --frozen-lockfile
node checks/hooks/turn-on.mjs
```

The last command activates local Git hooks for this clone and its worktrees. They block direct commits to `main` and check your work before you commit and push.

## Find the right file

| To change                                                  | Start here                                                                                   |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Setup instructions and recommendations                     | [Skill guide](skills/noslop-setup/SKILL.md) and [references](skills/noslop-setup/references) |
| How setup detects and configures a project                 | [Setup scripts](skills/noslop-setup/scripts)                                                 |
| Checks, hooks or the dashboard installed in other projects | [Shared templates](skills/noslop-setup/templates/shared/checks)                              |
| Test coverage                                              | [Tests](tests)                                                                               |

**When changing a shared check**, edit the template first, then run `pnpm copy-checks`. Include both the template and its updated copy in `checks/` in the same commit. Editing only the copy leaves new installations unchanged.

## Check your change

Keep each pull request focused on one change. Follow the [project rules](AGENTS.md). For a bug fix or new behavior, write a failing test first, then make it pass. For documentation, check the rendered page, links and examples.

1. Run the relevant tests and `node checks/check.mjs --fast` before committing. Use `node checks/format.mjs` if formatting fails.
2. Review the diff, stage only the intended files and commit the change with its tests. Use an English title and explain what changed and why.
3. With a clean working directory, run `node checks/check.mjs`. It runs the full suite against a temporary copy of your commit. If a check fails, fix the problem, commit the correction and run it again.

## Open a pull request

**Contributing from a fork?** Run `git push -u origin HEAD` to publish your branch to your fork. [Open a pull request](https://github.com/alfredobx7/NoSlop-setup/compare) with `alfredobx7/NoSlop-setup` as the base repository, `main` as the base branch and your fork's branch as the source.

Keep the description under 200 words. Use these Markdown headings so the automated checks can read it.

- `## What's new` explains what changed for the user.
- `## Why` explains the problem and links to the issue, if there is one.
- `## Tests run` lists the commands you ran and their results.
- `## Before and after` shows matching screenshots for visual changes. Include phone-sized views when relevant. Use test data only.

**Have write access to the main repository?** If `origin` points to `alfredobx7/NoSlop-setup`, use `node checks/pr.mjs` to push and open the pull request. Put the first two headings in your commit body. The command adds test results and any screenshots you provide. Run `node checks/pr.mjs --help` for the image options.

If a reviewer asks for changes, add a new commit to the same branch and rerun the checks. Leave merging to the maintainer.
