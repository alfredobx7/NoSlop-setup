import assert from 'node:assert/strict';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, symlinkSync } from 'node:fs';
import { delimiter } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { LOCKED_TEST, lockedScene } from './gatekeeper-scene.mjs';

export const GOOD = { 'code.mjs': 'export const answer = 2;\n' };
export const BROKEN = { 'code.mjs': 'export const answer = "red";\n' };
export const CHEAT = { [LOCKED_TEST]: 'weaker\n' };
export const GREEN = /No reviewer has looked at it yet/;

const CHECKS = fileURLToPath(new URL('../skills/noslop-setup/templates/shared/checks/', import.meta.url));
const FAKE_DOCKER = fileURLToPath(new URL('gatekeeper-fake-docker.mjs', import.meta.url));
const LOGS_OF_THE_CHECKS = /^!! \.checks\//;
const SETTINGS = {
  tools: [],
  ownChecks: [{ name: 'Own check', command: 'look at the code' }],
  tests: { all: 'run the tests', file: ['node', '--test'] },
  codeFiles: '\\.none$',
  openLog: false,
  sandbox: { program: 'docker', image: 'node:22-slim' },
};

const watchedCheck = (record) => `import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const seen = { folder: process.cwd(), commit: git('rev-parse', 'HEAD'), changed: git('status', '--porcelain') };
appendFileSync(${JSON.stringify(record)}, JSON.stringify(seen) + '\\n');
await import('./real-check.mjs');
`;

export const settingsWith = (more = {}) => JSON.stringify({ ...SETTINGS, ...more });

export function changeSettings(scene, more) {
  scene.commit('origin', { 'checks/settings.json': settingsWith(more) });
  scene.git('sandbox', ['fetch', '--quiet']);
}

function putDocker(scene) {
  const isWindows = process.platform === 'win32';
  mkdirSync(scene.at('programs'));
  const put = isWindows ? copyFileSync : symlinkSync;
  put(process.execPath, scene.at('programs', isWindows ? 'docker.exe' : 'docker'));
  copyFileSync(FAKE_DOCKER, scene.at('fake-docker.mjs'));
  const pathName = Object.keys(scene.env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  const temporary = scene.at('temporary files');
  mkdirSync(temporary);
  Object.assign(scene.env, {
    [pathName]: `${scene.at('programs')}${delimiter}${scene.env[pathName]}`,
    NODE_OPTIONS: `--import=${pathToFileURL(scene.at('fake-docker.mjs')).href}`,
    NOSLOP_HAS_TURN: 'yes',
    TMPDIR: temporary,
    TEMP: temporary,
    TMP: temporary,
  });
}

export function sceneWithSettings(t, more) {
  const scene = lockedScene(t);
  changeSettings(scene, more);
  return scene;
}

export function sceneWithChecks(t, more) {
  const scene = lockedScene(t);
  putDocker(scene);
  cpSync(CHECKS, scene.at('origin', 'checks'), { recursive: true });
  renameSync(scene.at('origin', 'checks', 'check.mjs'), scene.at('origin', 'checks', 'real-check.mjs'));
  scene.write('origin/checks/check.mjs', watchedCheck(scene.at('checked.jsonl')));
  changeSettings(scene, more);
  return scene;
}

export function whatIsLeft(scene) {
  const [status, ...others] = scene.whatPeopleSee();
  const files = status.split('\n').filter((line) => line && !LOGS_OF_THE_CHECKS.test(line));
  return { files, others };
}

export const turnDockerOff = (scene) => scene.write('docker-is-off', '');
export const turnDockerOn = (scene) => scene.write('docker-is-off', null);

const readText = (path) => (existsSync(path) ? readFileSync(path, 'utf8') : '');

function readLines(path) {
  const text = readText(path);
  assert.ok(text === '' || text.endsWith('\n'), `The last line of ${path} is not whole`);
  return text
    .split('\n')
    .slice(0, -1)
    .map((line) => JSON.parse(line));
}

export const dockerCalls = (scene) => readText(scene.at('docker-calls.txt'));
export const checkedCommits = (scene) => readLines(scene.at('checked.jsonl'));
export const readLog = (scene) => readLines(scene.memory('log.jsonl'));
