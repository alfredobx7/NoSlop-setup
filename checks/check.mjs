import { parseArgs } from 'node:util';
import { checkAndLog } from './check-and-log.mjs';
import { addDecision } from './decisions.mjs';
import { Repository } from './git.mjs';
import { hideSecretsInText } from './hide-in-text.mjs';
import { SECRETS } from './secrets.mjs';
import { SettingsError } from './settings.mjs';
import { settingsFor } from './settings-for.mjs';
import { verify } from './verify.mjs';

const HELP = `Usage: node checks/check.mjs [options]

Runs every check on the last commit. Saves a receipt when everything is green.

  --fast                  Only lint, types and secrets, on the working files. New files too. No receipt.
                          The commit hook checks exactly what is staged instead.
  --verify [commit]       Only say if the commit has a green receipt.
  --decision <text>       Save a choice you made and why. The user sees it on the log page.
  --no-new-test <reason>  The change needs no new test. The reason is shown in the log.
  --help                  Show this help.`;

async function decide(repository, text) {
  if (text.trim() === '') {
    throw new SettingsError('Say what was decided and why: node checks/check.mjs --decision "<what and why>"');
  }
  if (settingsFor(repository, 'fast').tools.includes(SECRETS)) {
    const { value, problem } = await hideSecretsInText(repository, text);
    if (problem) {
      throw new SettingsError(`The decision was not saved, because it could not be searched for secrets. ${problem}`);
    }
    if (value !== text) {
      throw new SettingsError('The decision has a secret in it and was not saved. Write it without the secret.');
    }
  }
  addDecision(repository, text.trim());
  console.log('Saved. The decision is shown on the log page at the next check.');
  return 0;
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      decision: { type: 'string' },
      fast: { type: 'boolean' },
      verify: { type: 'boolean' },
      'no-new-test': { type: 'string' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) {
    console.log(HELP);
    return 0;
  }
  const repository = new Repository(process.cwd());
  if (values.decision !== undefined) {
    return decide(repository, values.decision);
  }
  return values.verify
    ? verify(repository, positionals[0] ?? 'HEAD')
    : checkAndLog(repository, values.fast ? 'fast' : 'full', values['no-new-test']);
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(
    error instanceof SettingsError || error.code?.startsWith('ERR_PARSE_ARGS')
      ? error.message
      : `The check could not run: ${error.stack}`,
  );
  process.exitCode = 2;
}
