import { Repository } from './git.mjs';
import { saveNoNewTest } from './hooks/tests-first.mjs';

const [reason = ''] = process.argv.slice(2);

try {
  if (reason.trim() === '' || reason.startsWith('-')) {
    throw new Error('Usage: node checks/same-behavior.mjs "<why this branch changes no behavior>"');
  }
  saveNoNewTest(new Repository(process.cwd()), reason.trim());
  console.log(
    'Saved for this branch. Tell the user the reason, and give it to the full check too: node checks/check.mjs --no-new-test "<reason>"',
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
