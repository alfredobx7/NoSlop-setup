import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { connectClaude, connectCodex, starterOf } from '../skills/noslop-setup/scripts/builds/connect.mjs';
import { place } from '../skills/noslop-setup/scripts/flow/placement.mjs';
import { checkedAt, ready } from './setup-ready-fixture.mjs';

for (const keep of ['private', 'share', 'local-main']) {
  test(`placement ${keep} keeps main and origin under user control`, (t) => {
    const { project, flow, read, receipt, commit, done } = ready(t);
    const before = project.git('rev-parse', 'main');
    const args = ['placement', '--keep', keep, '--answer', 'My choice'];
    assert.equal(flow('done', ...args).status, 1);
    assert.equal(read().records.placement, undefined);
    mkdirSync(dirname(receipt), { recursive: true });
    writeFileSync(receipt, JSON.stringify({ commit }));
    assert.equal(flow('done', 'placement', '--keep', 'unknown', '--answer', 'Test').status, 1);
    assert.match(done(...args), /Next: report/);
    assert.equal(project.git('rev-parse', 'main'), before);
    assert.equal(project.git('remote'), 'origin');
    if (keep === 'private') assert.equal(project.git('branch', '--format=%(refname:short)'), 'main');
    else assert.equal(project.git('rev-parse', 'setup/noslop'), commit);
    if (keep === 'local-main') {
      assert.equal(flow('done', 'report', '--text', 'Still waiting').status, 1);
      project.git('merge', '--ff-only', 'setup/noslop');
    }
    assert.match(done('report', '--text', 'Ready'), /environment is ready/);
    assert.equal(flow('status').status, 0);
    const saved = read();
    saved.records.placement.keep = keep === 'share' ? 'private' : 'share';
    const file = join(dirname(dirname(receipt)), 'setup.json');
    writeFileSync(file, JSON.stringify(saved));
    assert.equal(flow('status').status, 1);
  });
}

test('a different private commit cannot inherit green checks or authorize a branch export', (t) => {
  const { repo, project, flow, receipt, commit } = ready(t);
  mkdirSync(dirname(receipt), { recursive: true });
  writeFileSync(receipt, JSON.stringify({ commit }));
  repo.git('commit', '--allow-empty', '-m', 'Another commit');
  assert.equal(flow('done', 'placement', '--keep', 'share', '--answer', 'Share').status, 1);
  assert.equal(project.git('branch', '--format=%(refname:short)'), 'main');
});

test('a private local setup refuses Gatekeeper operations even when a reviewer was present', (t) => {
  const { folder, run, receipt, commit, done } = ready(t, true);
  mkdirSync(dirname(receipt), { recursive: true });
  writeFileSync(receipt, JSON.stringify({ commit }));
  done('placement', '--keep', 'private', '--answer', 'Private');
  done('report', '--text', 'Private setup');
  const judge = run(folder, '../templates/shared/checks/gatekeeper/judge.mjs', 'blocked', '--local');
  assert.match(judge.text, /Gatekeeper was not activated/);
  assert.equal(judge.status, 2);
});

test('the setup never replaces an existing branch when preparing to share', (t) => {
  const { project, flow, receipt, commit } = ready(t);
  mkdirSync(dirname(receipt), { recursive: true });
  writeFileSync(receipt, JSON.stringify({ commit }));
  project.git('branch', 'setup/noslop');
  assert.equal(flow('done', 'placement', '--keep', 'share', '--answer', 'Share').status, 1);
  assert.equal(project.git('rev-parse', 'main'), project.git('rev-parse', 'setup/noslop'));
});

test('files that are not saved in the original project do not stop a setup that stays private', (t) => {
  const box = ready(t);
  checkedAt(box, box.commit);
  box.project.write('notes.txt', 'Not saved yet');
  const shared = box.flow('done', 'placement', '--keep', 'share', '--answer', 'Share it');
  assert.match(shared.text, /not committed/);
  assert.match(box.done('placement', '--keep', 'private', '--answer', 'Private'), /Next: report/);
});

const IN_PROJECT = '.claude/skills/noslop-setup/scripts/builds/server.mjs';
const ON_THIS_COMPUTER = `C:/Users/somebody/project/${IN_PROJECT}`;

function useHome(t, home) {
  for (const name of ['HOME', 'USERPROFILE']) {
    const before = process.env[name];
    process.env[name] = home;
    t.after(() => {
      if (before === undefined) delete process.env[name];
      else process.env[name] = before;
    });
  }
}

function readyWith(t, file, text) {
  const box = ready(t);
  useHome(t, box.home);
  const path = join(box.repo.folder, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  box.repo.git('add', '--force', file);
  box.repo.git('commit', '--quiet', '--amend', '--no-edit');
  const commit = box.repo.commitOf('HEAD');
  const setup = join(box.repo.commonFolder, 'noslop', 'setup.json');
  writeFileSync(setup, JSON.stringify(box.read()).replaceAll(box.commit, commit));
  checkedAt(box, commit);
  return box;
}

for (const { file, connect } of [
  { file: '.mcp.json', connect: connectClaude },
  { file: '.codex/config.toml', connect: connectCodex },
]) {
  test(`a folder on this computer in ${file} is never shared, but may stay private`, (t) => {
    const box = readyWith(t, file, connect(null, true, starterOf(ON_THIS_COMPUTER)));
    for (const keep of ['share', 'local-main']) {
      assert.throws(
        () => place(box.repo, box.read(), keep),
        ({ message }) => /folder on this computer/.test(message) && !message.includes('somebody'),
      );
    }
    assert.equal(box.project.git('branch', '--format=%(refname:short)'), 'main');
    assert.equal(place(box.repo, box.read(), 'private').keep, 'private');
  });

  test(`a skill that is named from the project in ${file} can be shared`, (t) => {
    const box = readyWith(t, file, connect(null, true, starterOf(IN_PROJECT)));
    const { commit } = place(box.repo, box.read(), 'share');
    assert.equal(box.project.git('rev-parse', 'setup/noslop'), commit);
  });
}
