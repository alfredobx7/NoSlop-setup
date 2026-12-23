# A hook or lint rule of your own

Use this when the project has the NoSlop checks and the user describes something that should be stopped.

## 1. Choose the simplest way

Ask what should be stopped, show one example that is wrong and one that is right, and get a yes to both. Then take the first row that fits:

| What should be stopped                         | Where it goes                                   |
| ---------------------------------------------- | ----------------------------------------------- |
| Something a Biome or Ruff rule already finds   | Turn the rule on in `biome.json` or `ruff.toml` |
| A pattern in code                              | A new file in `checks/rules/`, for ast-grep     |
| Something in a commit, a branch name or a push | A new line in `checks/own-hooks.json`           |
| Something only a program can decide            | A test that the project's test command runs     |

A rule is worth it when the same mistake has happened twice, or when the user asks for it (rule 5).

Look at `tools` in `checks/settings.json` first. A rule for a tool that is not there never runs. If the project uses another lint tool, such as ESLint, write the rule there. For a rule in `checks/rules/`, `ast-grep` must be in the list. If it is not, ask the user, and add it as in [choices.md](choices.md#from-choices-to-the-command). That also adds our rules against comments, so delete `checks/rules/no-comments-*.yml` and correct `AGENTS.md` if the user does not want them. They stay away as long as all of them are gone.

## 2. Write it

**A lint rule** is one file, such as `checks/rules/no-console.yml`:

```yaml
id: no-console
language: TypeScript
severity: error
message: "console.log is banned here: it ends up in front of users. Use log() from src/shared/log.ts instead."
rule:
  pattern: console.log($$$)
```

One file covers one language, so make one each for `TypeScript`, `Tsx`, `JavaScript` or `Python`, whichever the project uses. The message says what was stopped, why, and what to use instead, by its exact name and path.

**A hook** is one entry in `checks/own-hooks.json`:

```json
[
  {
    "when": "commit-msg",
    "stopWhen": "^wip\\b",
    "message": "WIP commits are stopped. Finish the step first, then say what it does."
  }
]
```

- `when` is `commit-msg` (the message), `branch` (the name, at a push) or `files` (the path of each file in the commit).
- `stopWhen` is a regular expression. Upper and lower case count as the same, and `^` is the start of the whole text.

## 3. Prove it

1. Try the wrong example. It must stop, with your message.
2. Try the right example. It must go through.
3. Run `node checks/check.mjs --fast` on the whole project. If old code is stopped, tell the user how much before you change anything.
4. Add the rule to `docs/lint-rules.md`, with the mistake it prevents.

Never weaken one of the ready-made rules this way. That needs the user's yes.
