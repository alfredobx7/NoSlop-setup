import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertCommitted,
  assertStopped,
  BANNED_CALL,
  BANNED_RULE,
  CLEAN,
  DEBUGGER,
  LOOSE_BIOME,
  LOOSE_NESTED_BIOME,
  NESTED_BIOME,
  SECRET,
  snapshotProject,
} from './commit-snapshot-project.mjs';

const ignore = (name) => (p) => p.write('.git/info/exclude', `${name}\n`);
const NOT_USED = /did not use|not used/i;

const CASES = [
  { title: 'a new biome.json that is not added', without: ['biome.json'], file: 'biome.json', text: LOOSE_BIOME },
  {
    title: 'a new biome.json that git ignores',
    without: ['biome.json'],
    file: 'biome.json',
    text: LOOSE_BIOME,
    prepare: ignore('biome.json'),
  },
  { title: 'a new src/biome.json', file: 'src/biome.json', text: LOOSE_NESTED_BIOME },
  {
    title: 'an edit of src/biome.json that is not staged',
    files: { 'src/biome.json': NESTED_BIOME },
    file: 'src/biome.json',
    text: LOOSE_NESTED_BIOME,
  },
  {
    title: 'an edit of an ast-grep rule that is not staged',
    file: 'checks/rules/no-banned-call.yml',
    text: BANNED_RULE.replace('banned()', 'allowed()'),
    error: BANNED_CALL,
    found: /no-banned-call/,
  },
  {
    title: 'a new .gitleaksignore',
    file: '.gitleaksignore',
    text: 'src/value.js:staged-marker:1\n',
    error: SECRET,
    found: /staged-marker/,
  },
];

for (const { title, files, without, file, text, prepare, error = DEBUGGER, found = /noDebugger/ } of CASES) {
  const scene = (t) => {
    const p = snapshotProject(t, { files, without });
    prepare?.(p);
    p.write(file, text);
    return p;
  };

  test(`${title} does not hide a staged error`, (t) => {
    const p = scene(t);
    p.stage('src/value.js', error);
    assertStopped(p.attempt(), found);
    assert.equal(p.read(file), text);
  });

  test(`${title} gives a note and lets a commit without errors through`, (t) => {
    const p = scene(t);
    p.stage('src/value.js', CLEAN.replace('1', '2'));
    const result = p.attempt();
    assertCommitted(result);
    assert.ok(result.output.includes(file), result.output);
    assert.match(result.output, NOT_USED);
    assert.match(result.output, /git add/);
    assert.equal(p.read(file), text);
  });
}

const NO_SECRET_RULES = 'title = "nothing"\n';

function withoutSecretRules(t) {
  const p = snapshotProject(t, { without: ['gitleaks.toml'] });
  ignore('gitleaks.toml')(p);
  p.write('gitleaks.toml', NO_SECRET_RULES);
  return p;
}

test('an ignored gitleaks.toml does not stand in for one that the commit does not have', (t) => {
  const p = withoutSecretRules(t);
  p.stage('src/value.js', SECRET);
  assertStopped(p.attempt(), /gitleaks\.toml is not in the commit/);
});

test('with gitleaks.toml in the commit, the same commit without a secret goes through', (t) => {
  const p = withoutSecretRules(t);
  p.git('add', '--force', 'gitleaks.toml');
  p.stage('src/value.js', CLEAN.replace('1', '2'));
  assertCommitted(p.attempt());
});

test('rule files inside installed packages get no note', (t) => {
  const p = snapshotProject(t);
  p.write('node_modules/other/biome.json', LOOSE_BIOME);
  p.stage('src/value.js', CLEAN.replace('1', '2'));
  const result = p.attempt();
  assertCommitted(result);
  assert.doesNotMatch(result.output, /node_modules\/other/);
});
