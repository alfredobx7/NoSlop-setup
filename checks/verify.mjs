import { hasReceipt } from './receipt.mjs';
import { secretsInHistory } from './secrets.mjs';
import { readSettings, SETTINGS_FILE } from './settings.mjs';

export async function verify(repository, revision) {
  if (!hasReceipt(repository, revision)) {
    console.error(`${revision} has no green receipt. Run: node checks/check.mjs`);
    return 1;
  }
  const settings = readSettings(repository.read(revision, SETTINGS_FILE));
  const { base } = repository.findBase(settings.base, revision, { includeUncommitted: false });
  const { findings, problem } = settings.tools.includes('gitleaks')
    ? await secretsInHistory(repository, base, revision)
    : { findings: [], problem: null };
  if (problem || findings.length > 0) {
    console.error(
      [
        problem,
        ...findings.map(({ file, line, message }) => `${file}:${line} in the history of ${revision}: ${message}`),
      ]
        .filter(Boolean)
        .join('\n'),
    );
    console.error(
      'Deleting the secret in a later commit is not enough. Remove it from the commits that are not pushed yet.',
    );
    return 1;
  }
  console.log(`${revision} has a green receipt.`);
  return 0;
}
