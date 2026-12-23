![NoSlop-setup](assets/NoSlop-setup.svg)

# NoSlop-setup

A skill for coding agents that makes a project ready for AI-written code. It sets up lint, formatting, types, tests, hooks and a dashboard.

It works in an empty folder and in a project that already has code. Tools that already work are kept.

## Nothing happens without your yes

- Downloading or copying the skill turns nothing on.
- The skill first shows one list of what it recommends, with every hook, what it does and the risk without it.
- One yes installs the list. You can leave out any part, and the skill goes on without it.
- To take away a hook later, say so in the chat.

## Use it

Copy the folder `skills/noslop-setup` to your project:

| Agent       | Copy it to                    | Then write      |
| ----------- | ----------------------------- | --------------- |
| Claude Code | `.claude/skills/noslop-setup` | `/noslop-setup` |
| Codex       | `.agents/skills/noslop-setup` | `$noslop-setup` |

You need git and Node.js 22 or newer. The skill lists everything else that is missing, and installs it after your yes.

Codex asks you to trust hooks before they run. Open `/hooks` in Codex after the setup.

## Work on this repository

```bash
pnpm install
node checks/hooks/turn-on.mjs
node checks/check.mjs
```

The first command installs the tools. The second is your choice. It turns on the git hooks, which stop commits and pushes to `main` and pushes without a green check. The third runs lint, formatting, the search for secrets and the tests on the last commit.

Install `gitleaks` first. `node skills/noslop-setup/scripts/check-computer.mjs` shows the command for your computer.

`checks/` is a copy of `skills/noslop-setup/templates/shared/checks`. Change the template, and then run `pnpm copy-checks`. GitHub runs these checks on every pull request.

## License

Apache 2.0. See [LICENSE](LICENSE).
