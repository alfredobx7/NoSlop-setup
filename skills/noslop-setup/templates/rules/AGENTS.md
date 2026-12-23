<!-- noslop:start -->
## How we work in this project

- Read `poteto-mode/SKILL.md` in the skills folder before you write code.
- Work on a branch, never on `main`. Only the user merges.
- Write the test first. Every bug gets a test.
- No comments in code, except `WHY:` with a reason and a link on one line, a shebang line and license text.
- Never name an AI tool in commits, branches or pull requests. Write "the agent". File names are fine.
- Before a commit: another agent reviews the change. `node checks/review.mjs` says how.
- Before a push: `node checks/check.mjs`. When it is red, fix the code. Never weaken a test or a rule without asking.
- Save choices the user should know about: `node checks/check.mjs --decision "<what and why>"`.
- The dashboard of the checks starts with every session. Its address: `node checks/dashboard.mjs --address`.
- Open pull requests with `node checks/pr.mjs`.
- After a new clone, turn on the git hooks once: `node checks/hooks/turn-on.mjs`.
<!-- noslop:end -->
