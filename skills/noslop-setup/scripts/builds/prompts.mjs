const AGREEMENT =
  'Read AGENTS.md first, when the project has one, and follow it. Never name an AI tool in a commit. Work only in this folder.';

const ONLY_RELATED_TESTS =
  'Do not run the whole test suite. The gatekeeper runs every test, the linter and the other checks after you, outside this sandbox.';

const withAdvice = (advice) =>
  advice
    ? `\n\nThe work was sent back. Correct every finding here, also the minor ones. Leave remarks about the locked tests alone:\n${advice}`
    : '';

export const testsPrompt = ({ name, task, advice }) => `${AGREEMENT}

Work on the branch ${name}. Make it if it is not there: git switch -c ${name}
Write only the tests for the task below. Do not write the code. Change no other files than tests.
The tests describe what a user can see, with the edge cases. They must fail only because the code is missing. Run the tests that you wrote to see that. ${ONLY_RELATED_TESTS}
Commit only the tests, with git commit. Another agent writes the code later, and cannot change the tests.

The task:
${task}${withAdvice(advice)}`;

export const codePrompt = ({ name, task, advice, base }) => `${AGREEMENT}

Continue on the branch ${name}. Its tests are committed and locked. Never change, move or remove a test.
Write the smallest code that solves the task below and makes the tests pass. Run the linter on the files that you changed, the locked tests, and the older tests of the code that you changed. ${ONLY_RELATED_TESTS}
Then make the tests and the code exactly one commit on top of ${base}: git reset --soft ${base}, and git commit --cleanup=verbatim -F <a file outside the project>.
The message has a short title, an empty line, "## What's new" and "## Why", each with an empty line and a few plain sentences below it. It becomes the text of the pull request: at most 200 words, and in English unless the project says otherwise.

The task:
${task}${withAdvice(advice)}`;
