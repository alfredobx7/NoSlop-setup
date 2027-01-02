import './installed-programs.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { onlyOurHooksIn } from './hooks/only-our-hooks.mjs';
import { asTheUserHadIt } from './installed-programs.mjs';

const MOST_TIME_TO_STOP = 5000;
const FROM_A_GIT_HOOK = /^GIT_(DIR|WORK_TREE|INDEX_FILE|PREFIX|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES)$/;
const HIDDEN_GIT_SETTINGS = /^GIT_(CONFIG_(COUNT|PARAMETERS|KEY_\d+|VALUE_\d+)|EXTERNAL_DIFF|DIFF_OPTS|ATTR_SOURCE)$/;
const MAKES_NODE_TESTS_LOOK_GREEN = /^NODE_TEST_CONTEXT$/;
const STOPPED_READING = ['EPIPE', 'EOF', 'ECONNRESET', 'ERR_STREAM_PREMATURE_CLOSE'];
const NOT_PASSED_ON = [FROM_A_GIT_HOOK, HIDDEN_GIT_SETTINGS, MAKES_NODE_TESTS_LOOK_GREEN];

export function cleanEnvironment() {
  const kept = Object.entries(process.env).filter(([name]) => !NOT_PASSED_ON.some((pattern) => pattern.test(name)));
  return asTheUserHadIt({ ...Object.fromEntries(kept), GIT_NO_REPLACE_OBJECTS: '1', ...onlyOurHooksIn(process.env) });
}

function environmentFor(folder) {
  const source = join(folder, 'src');
  const sources = existsSync(join(source, '__init__.py')) ? [folder] : [folder, source].filter(existsSync);
  return { ...cleanEnvironment(), PYTHONPATH: [...sources, process.env.PYTHONPATH].filter(Boolean).join(delimiter) };
}

function killGroup(id) {
  try {
    process.kill(-id, 'SIGKILL');
  } catch (error) {
    if (!['ESRCH', 'EPERM'].includes(error.code)) {
      throw error;
    }
  }
}

function withDescendants(id) {
  const { stdout } = spawnSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8', timeout: MOST_TIME_TO_STOP });
  const processes = Array.from((stdout ?? '').matchAll(/(\d+) +(\d+)/g), ([, ...ids]) => ids.map(Number));
  const family = [id];
  for (const parent of family) {
    family.push(...processes.filter(([, parentId]) => parentId === parent).map(([child]) => child));
  }
  return family;
}

function stopWithChildren(child) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      windowsHide: true,
      timeout: MOST_TIME_TO_STOP,
      stdio: 'ignore',
    });
  } else {
    withDescendants(child.pid).forEach(killGroup);
  }
  child.stdout.destroy();
  child.stderr.destroy();
}

function stopWhenAborted(child, limit, whenStopped) {
  const stop = () => {
    whenStopped();
    stopWithChildren(child);
  };
  limit.addEventListener('abort', stop);
  child.on('spawn', () => limit.aborted && stop());
  child.on('close', () => limit.removeEventListener('abort', stop));
  child.on('error', () => limit.removeEventListener('abort', stop));
}

function stopWhenTooMuch(child, mostBytes, whenStopped) {
  let bytes = 0;
  const count = (chunk) => {
    const isWithin = bytes <= mostBytes;
    bytes += chunk.length;
    if (!isWithin || bytes <= mostBytes) return;
    whenStopped();
    stopWithChildren(child);
  };
  child.stdout.on('data', count);
  child.stderr.on('data', count);
}

function sendInput(child, input) {
  const problem = { error: null };
  if (input) {
    pipeline(Readable.from(input), child.stdin).catch((error) => {
      problem.error = STOPPED_READING.includes(error.code) ? null : error;
    });
  }
  return problem;
}

export function run(command, args, options) {
  const {
    folder,
    shell = false,
    mostSeconds = 0,
    variables = {},
    input = null,
    signal = null,
    mostBytes = 0,
  } = options;
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: folder,
      env: { ...environmentFor(folder), ...variables },
      shell,
      windowsHide: true,
      detached: (mostSeconds > 0 || signal !== null) && process.platform !== 'win32',
      stdio: [input ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    const sent = sendInput(child, input);
    const stdout = [];
    const stderr = [];
    const finish = (exitCode, startError = null, { isTooSlow = false, isTooMuch = false } = {}) => {
      resolve({
        command: [command, ...args].join(' '),
        exitCode,
        startError,
        isTooSlow,
        isTooMuch,
        seconds: (Date.now() - started) / 1000,
        stdout: Buffer.concat(stdout).toString('utf8'),
        stderr: Buffer.concat(stderr).toString('utf8'),
      });
    };
    child.stdout.on('data', (chunk) => stdout.push(chunk));
    child.stderr.on('data', (chunk) => stderr.push(chunk));
    child.on('error', (error) => finish(null, error));
    child.on('close', (exitCode) => finish(exitCode, sent.error));
    if (mostSeconds > 0) {
      stopWhenAborted(child, AbortSignal.timeout(Math.round(mostSeconds * 1000)), () => {
        finish(null, null, { isTooSlow: true });
        child.unref();
      });
    }
    if (mostBytes > 0) {
      stopWhenTooMuch(child, mostBytes, () => {
        finish(null, null, { isTooMuch: true });
        child.unref();
      });
    }
    if (signal) {
      stopWhenAborted(child, signal, () => child.ref());
    }
  });
}
