import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPTS = fileURLToPath(new URL('../skills/noslop-setup/scripts/', import.meta.url));
const OUTSIDE_VARIABLES = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX', 'NODE_TEST_CONTEXT'];

function cleanVariables() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !OUTSIDE_VARIABLES.includes(name)));
}

export function createProject(test, files = {}) {
  const folder = mkdtempSync(join(tmpdir(), 'noslop-test-'));
  test.after(() => rmSync(folder, { recursive: true, force: true }));
  const env = cleanVariables();
  const git = (...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8', env, stdio: 'pipe' }).trim();
  const write = (file, text) => {
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
  };
  const commit = (message) => {
    git('add', '--all');
    git('commit', '--quiet', '--allow-empty', '--message', message);
  };
  const runScript = (name, ...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(SCRIPTS, name), ...args], {
      cwd: folder,
      encoding: 'utf8',
      env,
    });
    return { status, output: `${stdout}${stderr}` };
  };
  git('init', '--quiet', '--initial-branch', 'main');
  git('config', 'user.name', 'Test Person');
  git('config', 'user.email', 'test@example.com');
  git('config', 'core.autocrlf', 'false');
  for (const [file, text] of Object.entries(files)) {
    write(file, text);
  }
  return { folder, git, write, commit, runScript };
}
