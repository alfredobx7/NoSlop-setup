import assert from 'node:assert/strict';
import test from 'node:test';
import { Repository } from '../checks/git.mjs';
import { stopPersonalFiles } from '../checks/hooks/personal-files.mjs';
import { connectClaude, connectCodex, starterOf } from '../skills/noslop-setup/scripts/builds/connect.mjs';
import { hideFromGit, showToGit } from '../skills/noslop-setup/scripts/hidden-files.mjs';
import { writePersonalHooks } from '../skills/noslop-setup/scripts/personal-choices.mjs';
import { createProject } from './temporary-project.mjs';

const EXCLUDE = '.git/info/exclude';
const CONNECTIONS = ['.codex/config.toml', '.mcp.json'];
const CONSENT = { agents: ['claude', 'codex'], hooks: [], agentMode: 'gatekeeper', choices: 'personal' };
const IN_PROJECT = '.claude/skills/noslop-setup/scripts/builds/server.mjs';

function projectWith(t, excluded) {
  const project = createProject(t);
  project.write(EXCLUDE, excluded);
  return { project, repository: new Repository(project.folder) };
}

const seenByGit = (project) => project.git('status', '--porcelain', '--untracked-files=all');

test('files that the user hid from git stay hidden when the project holds the choices', (t) => {
  const { project, repository } = projectWith(t, '.env\n/.mcp.json\n.codex/config.toml\n');
  writePersonalHooks(repository, CONSENT);
  assert.deepEqual(showToGit(repository), ['.codex/hooks.json']);
  assert.match(project.read(EXCLUDE), /^\.env\n\/\.mcp\.json\n\.codex\/config\.toml\n/);
  for (const file of CONNECTIONS) assert.ok(!seenByGit(project).includes(file), file);
});

test('a list that ends without a line break is not broken', (t) => {
  const { project, repository } = projectWith(t, '/.claude/settings.local.json');
  writePersonalHooks(repository, CONSENT);
  assert.equal(seenByGit(project), '');
  assert.match(project.read(EXCLUDE), /^\/\.claude\/settings\.local\.json\n# noslop:start\n/);
});

test('a choice for the project never shows a file that only the user hid', (t) => {
  const text = '/.mcp.json\n/.codex/config.toml\n';
  const { project, repository } = projectWith(t, text);
  assert.deepEqual(showToGit(repository), []);
  assert.equal(project.read(EXCLUDE), text);
});

test('a personal file that is left when the gatekeeper is turned off is still hidden', (t) => {
  const { project, repository } = projectWith(t, '.env\n');
  project.write('.mcp.json', JSON.stringify({ mcpServers: { mine: { command: 'mine' } } }));
  hideFromGit(repository, ['.mcp.json', '.codex/config.toml']);
  hideFromGit(repository, ['.codex/hooks.json']);
  assert.ok(!seenByGit(project).includes('.mcp.json'));
  assert.doesNotMatch(project.read(EXCLUDE), /config\.toml/);
});

test('a personal file in another worktree is still hidden', (t) => {
  const { project, repository } = projectWith(t, '.env\n');
  project.commit('Start');
  const other = `${project.folder}/other`;
  project.git('worktree', 'add', '--quiet', other);
  project.write('other/.mcp.json', '{}');
  hideFromGit(repository, ['.mcp.json']);
  hideFromGit(repository, []);
  assert.equal(project.git('-C', other, 'status', '--porcelain'), '');
});

test('personal files are hidden, and the ones that git sees again are all named', (t) => {
  const { project, repository } = projectWith(t, '.env');
  writePersonalHooks(repository, CONSENT);
  const once = project.read(EXCLUDE);
  assert.equal(seenByGit(project), '');
  writePersonalHooks(repository, CONSENT);
  assert.equal(project.read(EXCLUDE), once);
  assert.deepEqual(showToGit(repository).toSorted(), ['.codex/config.toml', '.codex/hooks.json', '.mcp.json']);
  for (const file of CONNECTIONS) assert.ok(seenByGit(project).includes(file), file);
  assert.ok(!seenByGit(project).includes('settings.local.json'));
  assert.match(project.read(EXCLUDE), /^\.env\n/);
});

for (const { file, connect } of [
  { file: '.mcp.json', connect: connectClaude },
  { file: '.codex/config.toml', connect: connectCodex },
]) {
  const push = (t, texts) => {
    const project = createProject(t);
    for (const text of texts) {
      project.write(file, text);
      project.git('add', '--force', file);
      project.commit('Change the connection');
    }
    const repository = new Repository(project.folder);
    return () => stopPersonalFiles(repository, [file], repository.commitOf('HEAD'));
  };

  test(`a folder on this computer in ${file} is never pushed, also not in an older commit`, (t) => {
    const full = connect(null, true, starterOf(`C:/Users/somebody/${IN_PROJECT}`));
    for (const texts of [[full], [full, connect(null, true, starterOf(IN_PROJECT))]]) {
      assert.throws(
        push(t, texts),
        ({ message }) => /folder on this computer/.test(message) && !/somebody/.test(message),
      );
    }
  });

  test(`${file} with other servers, or with a tool that the project has, can be pushed`, (t) => {
    const other = file.endsWith('.json') ? '{ "mcpServers": {} }\n' : 'model = "mine"\n';
    assert.doesNotThrow(push(t, [other, connect(null, true, starterOf(IN_PROJECT))]));
  });
}

test('our lines are known without a line break at the end', () => {
  const text = connectCodex('model = "mine"\n', true, starterOf(IN_PROJECT));
  assert.equal(connectCodex(text.trimEnd(), true, starterOf(IN_PROJECT)), text);
});

test('a folder on this computer is found in a merged branch that took it away again', (t) => {
  const project = createProject(t);
  const change = (text, message) => {
    project.write('.mcp.json', text);
    project.git('add', '--force', '.mcp.json');
    project.commit(message);
  };
  change('{}\n', 'Start');
  const branch = project.git('branch', '--show-current').trim();
  project.git('switch', '--quiet', '--create', 'side');
  change(connectClaude('{}\n', true, starterOf(`C:/Users/somebody/${IN_PROJECT}`)), 'Add the tool');
  change('{}\n', 'Take it away');
  project.git('switch', '--quiet', branch);
  project.write('other.txt', 'Other work');
  project.git('add', '--all');
  project.commit('Other work');
  project.git('merge', '--quiet', '--no-ff', '--message', 'Merge', 'side');
  const repository = new Repository(project.folder);
  assert.throws(
    () => stopPersonalFiles(repository, ['.mcp.json'], repository.commitOf('HEAD')),
    /folder on this computer/,
  );
});

test('line breaks from Windows are kept in the settings of the user', () => {
  const mine = 'model = "mine"\r\n';
  const text = connectCodex(mine, true, starterOf(IN_PROJECT));
  assert.doesNotMatch(text, /[^\r]\n/);
  assert.equal(connectCodex(text, true, starterOf(IN_PROJECT)), text);
  assert.equal(connectCodex(text, false, starterOf(IN_PROJECT)), mine);
});
