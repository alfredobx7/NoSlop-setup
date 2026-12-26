import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { test } from 'node:test';
import { createWithFiles, openEnvironment, serve, useVariables } from './environment-dashboard.mjs';

const OURS = 'Sandboxes of this project';
const OTHERS = 'Sandboxes of other projects';
const REAL_PATH = process.env.PATH;
const KINDS = ['sbx', 'docker', 'podman'];
const ORIGIN = 'https://example.com/team/shop.git';
const NOTHING = { sbx: '[]', docker: '', podman: '[]' };
const FAKE = `import { appendFileSync, readFileSync } from 'node:fs';
const [program, ...args] = process.argv.slice(2);
const version = args.includes('--format') ? 'linux/29.1.0' : program + ' version 29.1.0';
appendFileSync(new URL('calls.log', import.meta.url), JSON.stringify([program, ...args]) + '\\n');
const answer = JSON.parse(readFileSync(new URL('answers.json', import.meta.url)))[program];
if (answer === null) process.exitCode = 1;
else process.stdout.write(args[0] === 'ls' || args[0] === 'ps' ? answer : version);
`;
function temporaryFolder(t) {
  const folder = fs.realpathSync.native(fs.mkdtempSync(join(tmpdir(), 'noslop-sandboxes-')));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  return folder;
}
function hideRealPrograms(t, fakes) {
  const folders = REAL_PATH.split(delimiter);
  const placeOf = (folder, name) =>
    ['', '.exe', '.cmd', '.bat'].map((end) => join(folder, `${name}${end}`)).find(fs.existsSync);
  const without = folders.filter((folder) => !KINDS.some((name) => placeOf(folder, name)));
  if (process.platform !== 'win32') {
    fs.symlinkSync(folders.map((folder) => placeOf(folder, 'git')).find(Boolean), join(fakes, 'git'));
  }
  process.env.PATH = [fakes, ...without, dirname(process.execPath)].join(delimiter);
  t.after(() => Object.assign(process.env, { PATH: REAL_PATH }));
}
const parseLine = (line) => JSON.parse(line);
function fakePrograms(t, answers) {
  const folder = temporaryFolder(t);
  const script = join(folder, 'fake.mjs');
  const answer = (next) => fs.writeFileSync(join(folder, 'answers.json'), JSON.stringify(next));
  fs.writeFileSync(script, FAKE);
  answer(answers);
  for (const name of Object.keys(answers)) {
    fs.writeFileSync(join(folder, name), `#!/bin/sh\nexec "${process.execPath}" "${script}" ${name} "$@"\n`);
    fs.writeFileSync(join(folder, `${name}.cmd`), `@"${process.execPath}" "${script}" ${name} %*\r\n`);
    fs.chmodSync(join(folder, name), 0o755);
  }
  hideRealPrograms(t, folder);
  const calls = () => fs.readFileSync(join(folder, 'calls.log'), 'utf8').trim().split('\n').map(parseLine);
  return { answer, calls };
}
const asJson = (boxes, shape) => boxes.map(([name, ...rest]) => shape(name, ...rest));
const sbxShape = (name, folder, status = 'running', more = {}) => ({ name, status, workspaces: [folder], ...more });
const dockerShape = (Names, Labels = '', State = 'running', more = {}) =>
  JSON.stringify({ ID: Names, Names, Image: 'node:22-slim', State, Status: State, Labels, ...more });
const podmanShape = (Id, Labels = {}, State = 'running', more = {}) => ({
  Id,
  Names: [Id],
  Image: 'alpine:3',
  State,
  Labels,
  ...more,
});
const sbx = (...boxes) => JSON.stringify(asJson(boxes, sbxShape));
const docker = (...boxes) => asJson(boxes, dockerShape).join('\n');
const podman = (...boxes) => JSON.stringify(asJson(boxes, podmanShape));
const inDevContainer = (folder) => ({ 'devcontainer.local_folder': folder });
const composeFolder = (folder) => `com.docker.compose.project.working_dir=${folder}`;
const onRow = ({ name, summary, version }) => `${name} ${summary} ${version}`;
const everything = (row) => `${onRow(row)} ${row.body}`;
const namesIn = (rows) => rows.map(({ name }) => name).sort();
async function look(t, answersFor, project = createWithFiles(t)) {
  const fakes = fakePrograms(t, answersFor(project.folder));
  return { ...(await openEnvironment(t, project)), ...fakes, own: project.folder };
}
test('one row for each sandbox of every kind, with state and kind, running ones first', async (t) => {
  const { inGroup, text } = await look(t, (own) => ({
    sbx: sbx(['a-box', own, 'stopped'], ['d-box', own]),
    docker: docker(['b-web', composeFolder(own)]),
    podman: podman(['c-db', inDevContainer(own), 'exited']),
  }));
  const rows = inGroup(OURS);
  assert.deepEqual(namesIn(rows), ['a-box', 'b-web', 'c-db', 'd-box']);
  assert.deepEqual(namesIn(rows.slice(0, 2)), ['b-web', 'd-box']);
  const shown = [...rows].sort((one, other) => one.name.localeCompare(other.name)).map(onRow);
  const wanted = [/(?=.*stopped)(?=.*Docker Sandbox)/i, /(?=.*running)(?=.*Docker(?! Sandbox))/i];
  wanted.push(/(?=.*stopped)(?=.*Podman)/i, /(?=.*running)(?=.*Docker Sandbox)/i);
  for (const [index, pattern] of wanted.entries()) assert.match(shown[index], pattern);
  const places = ['id="sandbox"', OURS, 'Sandbox of the checks'].map((part) => text.indexOf(part));
  assert.ok(places[0] >= 0 && places[0] < places[1] && places[1] < places[2], `wrong order: ${places}`);
});
test('a row has the details that the program gives', async (t) => {
  const made = { created_at: '2024-03-05T14:46:03Z', last_used_at: '2025-07-08T17:47:42Z' };
  const details = { agent: 'claude', memory: '4g', cpus: 4, ...made };
  const [dockerMade, podmanMade] = [{ CreatedAt: '2023-06-15 18:53:58 +0200 CEST' }, { Created: 1655251200 }];
  const { find, own } = await look(t, (folder) => ({
    sbx: sbx(['box', folder, 'running', details]),
    docker: docker(['web', composeFolder(folder), 'running', dockerMade]),
    podman: podman(['db', inDevContainer(folder), 'running', podmanMade]),
  }));
  const { body } = find(OURS, 'box');
  for (const detail of [/claude/, /4\s?g/i, /processors\D{0,10}4|\b4 processors/i, /2024/, /2025/]) {
    assert.match(body, detail);
  }
  assert.ok(body.includes(own));
  const shown = { web: ['node:22-slim', '2023', own], db: ['alpine:3', '2022', own] };
  for (const [name, parts] of Object.entries(shown)) {
    for (const part of parts) assert.ok(find(OURS, name).body.includes(part), `${name} does not show ${part}`);
  }
});
test('a sandbox belongs to the project by its folder, worktree or clone with the same origin', async (t) => {
  const project = createWithFiles(t);
  project.git('remote', 'add', 'origin', ORIGIN);
  const outside = temporaryFolder(t);
  const [worktree, clone, stranger] = ['worktree', 'clone', 'stranger'].map((name) => join(outside, name));
  project.git('worktree', 'add', '--quiet', '-b', 'side', worktree);
  const origins = { [clone]: ORIGIN, [stranger]: 'https://example.com/team/blog.git' };
  for (const [folder, origin] of Object.entries(origins)) {
    project.git('init', '--quiet', folder);
    project.git('-C', folder, 'remote', 'add', 'origin', origin);
  }
  const [inside, beside] = [join(project.folder, 'api'), `${project.folder}-old`];
  for (const folder of [inside, beside]) fs.mkdirSync(folder);
  t.after(() => fs.rmSync(beside, { recursive: true, force: true }));
  const answers = () => ({
    sbx: sbx(['inside', inside], ['worktree', worktree], ['beside', beside]),
    docker: docker(['clone', composeFolder(clone)], ['stranger', composeFolder(stranger)], ['unlabelled']),
  });
  const { inGroup } = await look(t, answers, project);
  assert.deepEqual(namesIn(inGroup(OURS)), ['clone', 'inside', 'worktree']);
  assert.deepEqual(inGroup(OTHERS), []);
});
test('a container that the checks started is shown as The checks', async (t) => {
  const labels = (own) => `noslop-sandbox=container,noslop-project=${own}`;
  const { inGroup } = await look(t, (own) => ({ docker: docker(['noslop-4711', labels(own)]) }));
  const rows = [...inGroup(OURS), ...inGroup(OTHERS)];
  assert.equal(rows.length, 1);
  assert.match(everything(rows[0]), /The checks/);
});
test('the page reads again each time it is opened and on return to the tab, without a timer', async (t) => {
  const project = createWithFiles(t);
  const { answer } = fakePrograms(t, { sbx: sbx(['first-box', project.folder]) });
  const home = temporaryFolder(t);
  useVariables(t, { HOME: home, USERPROFILE: home });
  const { open } = await serve(t, project);
  assert.match((await open('/environment')).text, /first-box/);
  answer({ sbx: sbx(['second-box', project.folder]) });
  const { text } = await open('/environment');
  assert.match(text, /second-box/);
  assert.doesNotMatch(text, /first-box|setTimeout|setInterval|http-equiv="refresh"/);
  assert.match([...text.matchAll(/<script[^>]*>(.*?)<\/script>/gs)].join(), /visibilitychange/);
});
test('a missing program gives no row and no problem, and with none at all one row says so', async (t) => {
  const { inGroup } = await look(t, (own) => ({ sbx: sbx(['only-box', own]) }));
  assert.deepEqual(namesIn(inGroup(OURS)), ['only-box']);
  assert.deepEqual(inGroup(OTHERS), []);
  const [none, ...more] = (await look(t, () => ({}))).inGroup(OURS);
  assert.match(everything(none), /no sandbox program/i);
  assert.deepEqual(more, []);
});
const fineBeside = (kind, own) =>
  kind === 'sbx' ? { podman: podman(['fine', inDevContainer(own)]) } : { sbx: sbx(['fine', own]) };
test('a program that does not run or cannot be read gives one row that says so, beside the others', async (t) => {
  for (const answer of [null, 'this is not json'])
    for (const [kind, title] of Object.entries({ sbx: /Docker Sandbox/, docker: /Docker/, podman: /Podman/ })) {
      const { inGroup, status } = await look(t, (own) => ({ ...fineBeside(kind, own), [kind]: answer }));
      const rows = inGroup(OURS);
      assert.equal(status, 200);
      assert.equal(rows.length, 2, `rows when ${kind} answers ${answer}`);
      assert.ok(rows.some(({ name }) => name === 'fine'));
      const problem = rows.find(({ name }) => name !== 'fine');
      assert.match(everything(problem), title);
      assert.match(everything(problem), /not |n't|could|fail/i);
      assert.notEqual(problem.state, 'passed');
    }
});
test('with no sandbox at all one row says so, and looking only reads: nothing is started or changed', async (t) => {
  const { calls, inGroup } = await look(t, () => NOTHING);
  assert.deepEqual([inGroup(OURS).length, inGroup(OTHERS)], [1, []]);
  assert.match(everything(inGroup(OURS)[0]), /No sandboxes/);
  const asked = calls().map((call) => call.join(' '));
  const lists = [/^sbx ls --json$/, /^docker ps --all --format /, /^podman ps --all --format /];
  const unasked = lists.filter((list) => !asked.some((call) => list.test(call)));
  const reading = /^(sbx (ls --json|(--)?version)|(docker|podman) (ps --all --format|(--)?version|info)( .*)?)$/;
  assert.deepEqual([unasked, asked.filter((call) => !reading.test(call))], [[], []]);
});
test('text from outside is escaped, and variables, commands and unknown labels are not shown', async (t) => {
  const project = createWithFiles(t);
  const name = '<img src=x onerror=alert(1)>';
  const folder = `${fs.realpathSync.native(project.folder)}/<script>alert(2)</script>`;
  const hidden = { env: 'hidden-env', Env: 'hidden-env', command: 'hidden-command', Command: 'hidden-command' };
  const { inGroup, text } = await look(
    t,
    () => ({
      sbx: sbx([name, folder, 'running', hidden]),
      docker: docker(['web', `${composeFolder(folder)},private.key=hidden-label`, 'running', hidden]),
      podman: podman(['db', { ...inDevContainer(folder), 'private.key': 'hidden-label' }, 'running', hidden]),
    }),
    project,
  );
  assert.doesNotMatch(text, /<img src=x|<script>alert|hidden-(env|command|label)|private\.key/);
  const rows = inGroup(OURS);
  assert.deepEqual(namesIn(rows), [name, 'db', 'web'].sort());
  assert.ok(rows.find((row) => row.name === 'web').body.includes(folder));
});
