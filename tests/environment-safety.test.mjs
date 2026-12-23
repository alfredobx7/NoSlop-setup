import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';
import { test } from 'node:test';
import { withoutPasswords } from '../skills/noslop-setup/templates/shared/checks/environment/hide-secrets.mjs';
import { findTools } from '../skills/noslop-setup/templates/shared/checks/environment/tools/find-tools.mjs';
import { createWithFiles, openEnvironment, putFirstInPath, serve } from './environment-dashboard.mjs';
import { createProject } from './temporary-project.mjs';

const isWindows = process.platform === 'win32';

test('a link that leads out of the project is not opened, and the other files still show', async (t) => {
  const outside = mkdtempSync(join(tmpdir(), 'noslop-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(join(outside, 'AGENTS.md'), 'text from outside\n');
  const project = createWithFiles(t, { 'AGENTS.md': 'Be kind.\n', 'docs/AGENTS.md': 'Be brief.\n' });
  symlinkSync(outside, join(project.folder, 'linked'), 'junction');
  symlinkSync(join(project.folder, 'docs'), join(project.folder, 'inside'), 'junction');
  const files = ['linked/AGENTS.md', 'inside/AGENTS.md'];
  const { Project } = await import('../skills/noslop-setup/templates/shared/checks/environment/project.mjs');
  const { Repository } = await import('../skills/noslop-setup/templates/shared/checks/git.mjs');
  const reader = new Project(new Repository(project.folder));
  assert.throws(() => reader.read(files[0]), /leads out of the project/);
  assert.equal(reader.read(files[1]), 'Be brief.\n');
  const { find, text } = await openEnvironment(t, project);
  assert.equal(text.includes('text from outside'), false);
  assert.equal(find('Instructions for agents', 'AGENTS.md').state, 'passed');
});

test('a link to a file with secrets is never opened', { skip: isWindows }, async (t) => {
  const project = createWithFiles(t, { '.gitignore': '.env\n', 'AGENTS.md': 'Be kind.\n' });
  project.write('.env', 'hidden words\n');
  symlinkSync('.env', join(project.folder, 'GEMINI.md'));
  symlinkSync('.env', join(project.folder, '.nvmrc'));
  const { find, text } = await openEnvironment(t, project);
  assert.equal(text.includes('hidden words'), false);
  assert.equal(find('Instructions for agents', 'GEMINI.md').state, 'failed');
  assert.equal(find('Instructions for agents', 'AGENTS.md').state, 'passed');
});

test('secrets in addresses and options are hidden', async (t) => {
  const project = createWithFiles(t, {
    'package.json': {
      dependencies: {
        one: 'git+https://word-one@example.com/one.git',
        two: 'https://example.com/two.tgz?token=word-two',
        three: 'git+ssh://git@example.com/three.git',
      },
    },
    'requirements.txt': 'four @ https://word-four@example.com/four.zip\n',
    '.claude/settings.json': {
      hooks: {
        Stop: [
          {
            hooks: [
              { type: 'command', command: 'send --password word-five --token=word-six' },
              { type: 'command', command: 'send', args: ['--api-key', 'word-seven'] },
              { type: 'command', command: 'API_TOKEN=word-eight send -H "Authorization: Bearer word-nine"' },
              { type: 'http', url: 'https://example.com/services/word-ten?x=word-eleven' },
            ],
          },
        ],
      },
    },
  });
  const { text, find } = await openEnvironment(t, project);
  assert.deepEqual(text.match(/word-\w+/g), null);
  assert.match(text, /send --password \(hidden\) --token=\(hidden\)/);
  assert.match(find('package.json', 'three').summary, /git\+ssh:\/\/git@example\.com/);
});

test('a program in the folder of the project is never started, however PATH writes the folder', async (t) => {
  const project = createProject(t);
  project.write('gh', `#!/bin/sh\ntouch "${project.folder}/started"\necho 0.0.1\n`);
  project.write('gh.cmd', `@echo off\r\necho x> "${join(project.folder, 'started')}"\r\necho 0.0.1\r\n`);
  chmodSync(join(project.folder, 'gh'), 0o755);
  mkdirSync(join(project.folder, 'inner'));
  for (const folder of [project.folder, `${project.folder}${sep}`, `${project.folder}${sep}inner${sep}..`]) {
    putFirstInPath(t, folder);
    const { find } = await openEnvironment(t, project);
    assert.notEqual(find('Programs', 'GitHub CLI').version, '0.0.1');
    assert.equal(existsSync(join(project.folder, 'started')), false);
  }
});

test('two pages at the same time share one reading, and the next page reads again', async (t) => {
  const project = createProject(t);
  const { dashboard, open } = await serve(t, project);
  const first = dashboard.readEnvironment();
  assert.equal(dashboard.readEnvironment(), first);
  await first;
  project.write('AGENTS.md', 'Written later.\n');
  assert.match((await open('/environment')).text, /Written later/);
});

test('a git hook with many empty lines is read at once', { timeout: 30_000 }, async (t) => {
  const project = createProject(t);
  project.write('.git/hooks/pre-push', `#!/bin/sh\n${'\n'.repeat(70_000)}echo mine\n`);
  chmodSync(join(project.folder, '.git/hooks/pre-push'), 0o755);
  const { readGitHookFiles } = await import(
    '../skills/noslop-setup/templates/shared/checks/environment/hooks/git-hook-files.mjs'
  );
  const { Project } = await import('../skills/noslop-setup/templates/shared/checks/environment/project.mjs');
  const { Repository } = await import('../skills/noslop-setup/templates/shared/checks/git.mjs');
  const start = performance.now();
  const { files } = readGitHookFiles(new Project(new Repository(project.folder)));
  assert.equal(files[0].isOurs, false);
  assert.ok(performance.now() - start < 5_000);
});

test('a file with many empty lines is read at once', { timeout: 10_000 }, () => {
  const [area] = findTools(['a.js', 'Makefile'], (file) => (file === 'Makefile' ? '\n'.repeat(70_000) : ''));
  assert.deepEqual(area.found, []);
});

test('every usual way to write a secret is hidden', () => {
  const texts = [
    'https://example.com/?authorization=word',
    'DB_PASS=word run',
    'DB_PASS1=word run',
    'GPG_PASSPHRASE=word run',
    'API_TOKEN=\\"word\\" run',
    'sign --passphrase word',
    'api_token=word',
    '$env:API_TOKEN = "word"',
    'send -H "X-Api-Key: word"',
    'send -H "Authorization: word"',
    'send -u me:word https://example.com',
  ];
  for (const text of texts) {
    assert.doesNotMatch(withoutPasswords(text), /word/, text);
    assert.match(withoutPasswords(text), /\(hidden\)/, text);
  }
});

test('a password of only digits is hidden, and a user and group are not', () => {
  assert.equal(withoutPasswords('send -u me:7291 now'), 'send -u me:(hidden) now');
  assert.equal(withoutPasswords('run -u 1000:1000 now'), 'run -u 1000:1000 now');
});

test('ordinary text is not changed by the search for secrets', () => {
  const texts = [
    'npx detect-secret src',
    'Do not log an access-token here',
    './scripts/check-secret\npackages/other',
    '- id: detect-secret\n  args: [x]',
    '(?:password|token)=\\S+',
    'https://example.com/?author=ann',
    'MAX_TOKENS=4096',
    'https://example.com/?author_id=7',
    'token == other',
    'docker run -u 1000:1000 image',
    'tokenizer = "x"',
    'all_passed = true',
    'api_key=\\w+',
    'send -H "Authorization: Bearer $TOKEN"',
  ];
  assert.deepEqual(texts.map(withoutPasswords), texts);
});

test('the search for secrets is quick on every text', { timeout: 10_000 }, () => {
  for (const part of ['?token', '-', '--token', 'TOKEN', '_', '://', 'Authorization: ', '&key', '://a:']) {
    withoutPasswords(part.repeat(50_000));
  }
});
