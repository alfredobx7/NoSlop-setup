import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { stripVTControlCharacters } from 'node:util';
import { dockerCalls, sceneWithChecks, settingsWith } from './gatekeeper-checks-scene.mjs';

const at = (path) => JSON.stringify(new URL(`../skills/noslop-setup/${path}`, import.meta.url).href);
const RUN = `
import { Repository } from ${at('templates/shared/checks/git.mjs')};
import { runInTerminal } from ${at('scripts/builds/terminal.mjs')};
const openTests = async (program) => console.log('opened ' + program);
try {
  console.log(await runInTerminal(new Repository(process.cwd()), JSON.parse(process.argv[1]), { openTests }));
} catch (error) {
  console.log('refused: ' + error.message);
}
`;

function terminalScene(t, { files = {}, settings } = {}) {
  const scene = sceneWithChecks(t, settings);
  scene.git('project', ['pull', '--quiet']);
  scene.commit('project', files);
  const terminal = (command) => {
    const args = ['--input-type=module', '-e', RUN, JSON.stringify(command)];
    const options = { cwd: scene.at('project'), env: scene.env, encoding: 'utf8' };
    const { stdout, stderr } = spawnSync(process.execPath, args, options);
    return `${stdout}${stderr}`;
  };
  const sent = () =>
    readdirSync(scene.at('sent')).map((name) => readFileSync(scene.at('sent', name), 'latin1').replaceAll('\0', ''));
  return { scene, terminal, sent };
}

test('a command runs in the closed sandbox, and its output is cleaned', (t) => {
  const { scene, terminal } = terminalScene(t, { files: { 'code.mjs': 'export const answer = "red";\n' } });
  const output = terminal('run the tests');
  assert.match(output, /opened docker\nExit code 1\.\n[\s\S]*red line 60\.[\s\S]*the test broke/);
  assert.doesNotMatch(output, /hunter2/);
  assert.equal(output, stripVTControlCharacters(output));
  assert.match(dockerCalls(scene), /^info\nimage\nrun\nexec\nexec\n$/);
});

test('only the last commit without files with secrets is sent', (t) => {
  const files = { 'code.mjs': 'export const committed = 1;\n', 'Deep/.ENV': 'secret-one\n', id_rsa: 'secret-two\n' };
  const { scene, terminal, sent } = terminalScene(t, { files: { ...files, '.env.example': 'only-an-example\n' } });
  scene.write('project/code.mjs', 'export const notInTheCommit = 1;\n');
  scene.write('project/ignored/private.txt', 'secret-three\n');
  assert.match(terminal('ls'), /Exit code 0/);
  const [all] = sent();
  assert.match(all, /committed = 1/);
  assert.match(all, /only-an-example/);
  assert.doesNotMatch(all, /notInTheCommit|secret-(one|two|three)/);
});

test('no file is sent that the guard would refuse to read', (t) => {
  const names = ['secrets/prod.txt', 'credentials/db.yaml', '.env.d/a', '.aws/config', '.docker/config.json'];
  const more = ['.kube/config', 'auth.json', '_netrc', 'deep/server.PEM', 'hosts.yml', '.npmrc'];
  const files = Object.fromEntries([...names, ...more].map((name) => [name, `hidden-marker ${name}\n`]));
  const { terminal, sent } = terminalScene(t, { files });
  assert.match(terminal('ls'), /Exit code 0/);
  assert.doesNotMatch(sent()[0], /hidden-marker/);
});

test('a command that writes without end is stopped', (t) => {
  const { terminal } = terminalScene(t, { files: { 'other.mjs': 'export const other = 1;\n' } });
  const output = terminal('write without end');
  assert.match(output, /wrote too much/);
  assert.match(output, /more and more/);
  assert.ok(output.length < 10_000);
});

test('a message that looks like it comes from Docker is cleaned too', (t) => {
  const { terminal } = terminalScene(t, { files: { 'other.mjs': 'export const other = 1;\n' } });
  const output = terminal('break the engine');
  assert.match(output, /could not run it[\s\S]*it broke/);
  assert.doesNotMatch(output, /hunter2/);
  assert.equal(output, stripVTControlCharacters(output));
});

test('nothing runs on the computer when the project has no sandbox', (t) => {
  const { scene, terminal } = terminalScene(t, {
    files: { 'other.mjs': 'export const other = 1;\n' },
    settings: { sandbox: undefined },
  });
  assert.match(terminal('echo here > made.txt'), /refused: Nothing ran/);
  assert.equal(existsSync(scene.at('project', 'made.txt')), false);
  assert.equal(dockerCalls(scene), '');
});

test('the approved settings on main decide, not those in the folder', (t) => {
  const { scene, terminal } = terminalScene(t, {
    files: { 'checks/settings.json': settingsWith({ sandbox: undefined }) },
  });
  assert.match(terminal('ls'), /Exit code 0/);
  assert.match(dockerCalls(scene), /^run$/m);
});

test('an empty, long or wrong command is refused', (t) => {
  const { terminal } = terminalScene(t, { files: { 'other.mjs': 'export const other = 1;\n' } });
  for (const command of ['', ' ', 7, 'x'.repeat(8001)]) assert.match(terminal(command), /refused: Give one command/);
});
