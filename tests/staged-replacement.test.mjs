import assert from 'node:assert/strict';
import test from 'node:test';
import { createProject } from './temporary-project.mjs';

for (const [from, to] of [
  ['thing', 'thing/child'],
  ['thing/child', 'thing'],
  ['thing', 'Thing'],
  ['thing/child', 'Thing/child'],
]) {
  test(`checks allow a fully staged change from ${from} to ${to}`, (t) => {
    const p = createProject(t, {
      'checks/settings.json': JSON.stringify({
        hooks: ['check-commit'],
        tools: ['gitleaks'],
        base: 'main',
        tests: { all: 'node --test', file: ['node', '--test'] },
      }),
      'gitleaks.toml': '[[rules]]\nid="synthetic"\ndescription="test"\nregex="STAGED_TEST_MARKER"\n',
      [from]: 'before\n',
    });
    p.commit('Start');
    p.git('switch', '-c', 'topic');
    p.git('rm', '--', from);
    p.write(to, 'after\n');
    p.git('add', '--', to);
    const result = p.runCheck('hooks/git-hook.mjs', {}, 'pre-commit');
    assert.equal(result.status, 0, result.output);
    p.write(to, 'STAGED_TEST_MARKER\n');
    const unstaged = p.runCheck('hooks/git-hook.mjs', {}, 'pre-commit');
    assert.equal(unstaged.status, 0, unstaged.output);
    p.git('add', '--', to);
    p.write(to, 'corrected after staging\n');
    const stale = p.runCheck('hooks/git-hook.mjs', {}, 'pre-commit');
    assert.equal(stale.status, 1, stale.output);
    assert.match(stale.output, /synthetic/);
  });
}
