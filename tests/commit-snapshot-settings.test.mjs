import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCommitted,
  assertStopped,
  CLEAN,
  DEBUGGER,
  settings,
  snapshotProject,
} from './commit-snapshot-project.mjs';

const FILE = 'checks/settings.json';
const OWN = 'checks/own-hooks.json';
const ownRule = JSON.stringify([{ when: 'files', stopWhen: 'forbidden', message: 'Own rule says no.' }]);

test('an unstaged edit that drops check-commit changes nothing', (t) => {
  const p = snapshotProject(t);
  p.stage('src/value.js', DEBUGGER);
  p.write(FILE, settings({ hooks: [] }));
  assertStopped(p.attempt(), /noDebugger/);
});

test('an unstaged edit that chooses more hooks changes nothing', (t) => {
  const p = snapshotProject(t, { files: { [FILE]: settings({ hooks: ['protect-main'] }) } });
  p.write(FILE, settings({ hooks: ['protect-main', 'check-commit'] }));
  p.stage('src/value.js', DEBUGGER);
  assertCommitted(p.attempt());
});

test('settings that are only in the folder stop a commit when they choose check-commit', (t) => {
  const p = snapshotProject(t, { without: [FILE] });
  p.write(FILE, settings());
  p.stage('src/value.js', CLEAN.replace('1', '2'));
  const result = p.attempt();
  assertStopped(result, /checks\/settings\.json/);
  assert.match(result.output, /git add/);
  p.git('add', FILE);
  assertCommitted(p.attempt());
});

test('settings that are only in the folder keep other chosen hooks working', (t) => {
  const p = snapshotProject(t, { without: [FILE] });
  p.write(FILE, settings({ hooks: ['protect-main'] }));
  p.stage('src/value.js', DEBUGGER);
  assertCommitted(p.attempt());
  p.git('switch', '--quiet', 'main');
  p.stage('src/value.js', CLEAN.replace('1', '2'));
  assertStopped(p.attempt(), /blocked/);
});

test('the own hooks of the commit count, not an unstaged edit of them', (t) => {
  const p = snapshotProject(t, { files: { [OWN]: ownRule } });
  p.write(OWN, '[]');
  p.stage('forbidden.txt', 'text\n');
  assertStopped(p.attempt(), /Own rule says no/);
});

test('own hooks that are only in the folder do not decide, and get a note', (t) => {
  const p = snapshotProject(t);
  p.write(OWN, ownRule);
  p.stage('forbidden.txt', 'text\n');
  const result = p.attempt();
  assertCommitted(result);
  assert.ok(result.output.includes(OWN), result.output);
});

test('tools that are removed only in the folder still run', (t) => {
  const p = snapshotProject(t);
  p.write(FILE, settings({ tools: ['gitleaks'] }));
  p.stage('src/value.js', DEBUGGER);
  const result = p.attempt();
  assertStopped(result, /noDebugger/);
  assert.equal(p.read(FILE), settings({ tools: ['gitleaks'] }));
});
