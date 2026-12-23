import assert from 'node:assert/strict';
import test from 'node:test';
import { createGreenProject, flow } from './walk-the-flow.mjs';

const OWN_CHECK = `Own lint=node -e "process.exit(['src-bad.txt', '.checks'].some(require('fs').existsSync)?1:0)"`;
const OLD_ERRORS = `Old lint=node -e "console.log(require('fs').readdirSync('.').filter((name) => name.startsWith('src-')).join());process.exit(1)"`;
const REAL_ERRORS = ['--error', 'Own lint|src-bad.txt|wrong', '--error', 'Old lint|src-new.txt|wrong'];

test('tries every tool with an error that it has to stop', (t) => {
  const project = createGreenProject(t, {}, '--own-check', OWN_CHECK, '--own-check', OLD_ERRORS);
  const refuses = (pattern, ...args) => {
    const { status, output } = flow(project, 'done', 'trial', ...args);
    assert.equal(status, 1);
    assert.match(output, pattern);
  };
  refuses(/Give an error that each of these should stop: Own lint, Old lint/);
  refuses(
    /did not stop .*: gitleaks, Own lint, Old lint/,
    '--error',
    'Own lint|harmless.txt|nothing wrong',
    '--error',
    'gitleaks|harmless.txt|nothing secret',
    '--error',
    'Old lint|harmless.txt|nothing wrong',
  );
  refuses(/already exists/, '--error', 'Old lint|src-new.txt|wrong', '--error', 'Own lint|checks/settings.json|{}');
  refuses(/outside the project/, '--error', 'Old lint|src-new.txt|wrong', '--error', 'Own lint|../src-bad.txt|wrong');
  const { status, output } = flow(project, 'done', 'trial', ...REAL_ERRORS);
  assert.equal(status, 0, output);
  assert.equal(project.git('status', '--porcelain'), '');
});
