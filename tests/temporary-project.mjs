import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = fileURLToPath(new URL('../skills/noslop-setup/scripts/', import.meta.url));
const TEMPLATE_CHECKS = join(SCRIPTS, '../templates/shared/checks');
const OUTSIDE_VARIABLES = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_PREFIX',
  'NODE_TEST_CONTEXT',
  'CLAUDE_CODE_SESSION_ID',
  'CODEX_THREAD_ID',
  'CLAUDECODE',
  'CI',
];

function cleanVariables() {
  const kept = Object.entries(process.env).filter(([name]) => !OUTSIDE_VARIABLES.includes(name));
  return { ...Object.fromEntries(kept), NOSLOP_HAS_TURN: 'yes' };
}

async function stopAndWait(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const ended = once(child, 'exit');
  child.kill();
  await ended;
}

export function createProject(test, files = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'noslop-test-'));
  const started = [];
  test.after(async () => {
    await Promise.all(started.map(stopAndWait));
    rmSync(folder, { recursive: true, force: true, maxRetries: 10 });
  });
  const startInside = (args, inside = folder) => {
    const child = spawn(process.execPath, args, { cwd: inside });
    started.push(child);
    return child;
  };
  const env = cleanVariables();
  const gitWith = (variables, ...args) =>
    execFileSync('git', args, { cwd: folder, encoding: 'utf8', env: { ...env, ...variables }, stdio: 'pipe' }).trim();
  const git = (...args) => gitWith({}, ...args);
  const tryGit = (args, input = '') => {
    const { status, stdout, stderr } = spawnSync('git', args, { cwd: folder, encoding: 'utf8', env, input });
    return { status, output: `${stdout}${stderr}` };
  };
  const write = (file, text) => {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
  };
  const read = (file) => readFileSync(join(folder, file), 'utf8');
  const commit = (message) => {
    git('add', '--all');
    git('commit', '--quiet', '--allow-empty', '--message', message);
  };
  const run = (script, args, variables = {}) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], {
      cwd: folder,
      encoding: 'utf8',
      env: { ...env, ...variables },
    });
    return { status, output: `${stdout}${stderr}` };
  };
  const runFile = (file, ...args) => run(file, args);
  const fingerprintOf = (text) => createHash('sha256').update(text).digest('hex');
  const runScript = (name, ...args) => run(join(SCRIPTS, name), args);
  const runCheck = (name, variables, ...args) => run(join(TEMPLATE_CHECKS, name), args, variables);
  const runInProject = (file, ...args) => run(join(folder, file), args);
  const runWith = (variables, file) => run(join(folder, file), [], variables);
  const runHook = (input) => {
    const { stdout } = spawnSync(process.execPath, [join(folder, 'checks/hooks/claude-hook.mjs')], {
      cwd: folder,
      encoding: 'utf8',
      env: { ...env, HOME: folder, USERPROFILE: folder, CLAUDE_PROJECT_DIR: folder },
      input: JSON.stringify({ session_id: 'test', cwd: folder, ...input }),
    });
    return stdout;
  };
  const removeGit = () => rmSync(join(folder, '.git'), { recursive: true, force: true });
  const removeSetup = () => rmSync(join(folder, '.git', 'noslop', 'setup.json'));
  const removeHook = (name) => rmSync(join(folder, '.git', 'hooks', name));
  git('init', '--quiet', '--initial-branch', 'main');
  git('config', 'user.name', 'Test Person');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.autocrlf', 'false');
  for (const [file, text] of Object.entries(files)) {
    write(file, text);
  }
  return {
    folder,
    startInside,
    git,
    gitWith,
    tryGit,
    read,
    write,
    commit,
    runFile,
    fingerprintOf,
    runScript,
    runCheck,
    runInProject,
    runWith,
    runHook,
    removeGit,
    removeHook,
    removeSetup,
  };
}
