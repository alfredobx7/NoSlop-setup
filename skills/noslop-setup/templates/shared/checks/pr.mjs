import { parseArgs } from 'node:util';
import { Repository } from './git.mjs';
import { Stop } from './hooks/stop.mjs';
import { openPullRequest } from './pull-request/open.mjs';
import { SettingsError } from './settings.mjs';

const HELP = `Usage: node checks/pr.mjs [options]

Pushes the branch and opens its pull request, or updates it. Never merges.
The title and text come from the first commit on the branch, and stay the same until you give a new --text. "Tests run" is filled in from the green check.

  --text <file>            Use this text instead. The title is on the first line.
  --base <branch>          The branch to merge into, when this branch builds on another one.
  --screenshot <row>       "<what to look at> | <before.png or new> | <after.png>". Can be given several times.
  --video <row>            "<what to look at> | <file.mp4, .webm, .mov or .gif>". Can be given several times.
  --no-screenshot <why>    Why there are no images of a visible change.
  --remaining <finding>    A minor finding of the review that was not corrected. Can be given several times, and empty to clear the list.
  --protected <file>       A protected file that the user approved a change of. Can be given several times, and empty to clear the list.
  --help                   Show this help.`;

async function main() {
  const { values } = parseArgs({
    options: {
      text: { type: 'string' },
      base: { type: 'string' },
      screenshot: { type: 'string', multiple: true },
      video: { type: 'string', multiple: true },
      'no-screenshot': { type: 'string' },
      remaining: { type: 'string', multiple: true },
      protected: { type: 'string', multiple: true },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(HELP);
    return;
  }
  const { url, link, hasBody, bodyFile, issue, issueProblem } = await openPullRequest(
    new Repository(process.cwd()),
    values,
  );
  if (url) {
    console.log(`The pull request is ready: ${url}\nOnly the user merges it.`);
    if (issue) console.log(`The minor findings that remain are saved in ${issue}`);
    if (issueProblem) console.log(`The pull request is ready, but the issue is not saved: ${issueProblem}`);
    return;
  }
  console.log(
    `The branch is pushed. Give the user this link, where the title${hasBody ? ' and text are' : ' is'} filled in:\n\n${link}\n`,
  );
  if (!hasBody) {
    console.log(`The text is too long for a link. The user pastes it from ${bodyFile}.`);
  }
}

try {
  await main();
} catch (error) {
  console.error(
    error instanceof SettingsError || error instanceof Stop || error.code?.startsWith('ERR_PARSE_ARGS')
      ? error.message
      : `The pull request could not be opened: ${error.stderr || error.message}`,
  );
  process.exitCode = 1;
}
