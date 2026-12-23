![NoSlop-setup](assets/NoSlop-setup.svg)

# NoSlop-setup

A skill for coding agents that makes a project ready for AI-written code. It sets up lint, formatting, types, tests, git hooks and a dashboard, and asks before it installs anything.

It works in an empty folder and in a project that already has code. Tools that already work are kept.

## Use it

Copy `skills/noslop-setup` to `.claude/skills/noslop-setup` in your project. Then write `/noslop-setup` in Claude Code.

You need git and Node.js 22 or newer. The skill lists everything else that is missing, and installs it after your yes.

## Work on this repository

```bash
pnpm install
node checks/hooks/turn-on.mjs
node checks/check.mjs
```

The first command installs the tools. The second turns on the git hooks, which stop commits and pushes to `main` and pushes without a green check. The third runs lint, formatting, the search for secrets and the tests on the last commit.

Install `gitleaks` first. `node skills/noslop-setup/scripts/check-computer.mjs` shows the command for your computer.

`AGENTS.md` names `poteto-mode`. It comes from pstack, which is installed on its own and is not a part of this repository.

`checks/` is a copy of `skills/noslop-setup/templates/shared/checks`. Change the template, and then run `node skills/noslop-setup/scripts/update-checks.mjs`.

## License

Apache 2.0. See [LICENSE](LICENSE).
