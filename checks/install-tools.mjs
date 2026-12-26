import './installed-programs.mjs';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeWhole } from './files.mjs';
import { privateTools } from './tool-places.mjs';

const LIST = fileURLToPath(new URL('./tools.json', import.meta.url));

function start(command, folder) {
  const { status } = spawnSync(command, {
    cwd: folder,
    shell: true,
    stdio: 'inherit',
    env: { ...process.env, CI: '1' },
  });
  if (status !== 0) {
    throw new Error(`${command} did not work in ${folder}. The output above says why.`);
  }
}

function installPackages(folder, packages) {
  if (Object.keys(packages).length === 0) {
    return;
  }
  const built = Object.keys(packages).filter((name) => name === '@ast-grep/cli');
  writeWhole(join(folder, 'package.json'), `${JSON.stringify({ private: true, dependencies: packages }, null, 2)}\n`);
  writeWhole(
    join(folder, 'pnpm-workspace.yaml'),
    `onlyBuiltDependencies: ${JSON.stringify(built)}\nallowBuilds: ${JSON.stringify(Object.fromEntries(built.map((name) => [name, true])))}\n`,
  );
  start('pnpm install --no-frozen-lockfile', folder);
}

function installPython(folder, packages) {
  const python = ['python', 'python3'].find((name) => spawnSync(`${name} --version`, { shell: true }).status === 0);
  for (const [name, version] of Object.entries(packages)) {
    if (!python) {
      throw new Error('Python is not installed.');
    }
    start(
      `${python} -m pip install --quiet --disable-pip-version-check --upgrade --target "${join(folder, name)}" ${name}==${version}`,
      folder,
    );
  }
}

try {
  const { npm = {}, python = {} } = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : {};
  const folder = privateTools();
  mkdirSync(folder, { recursive: true });
  installPackages(folder, npm);
  installPython(folder, python);
  console.log(`The tools are ready in ${folder}, for every branch and worktree.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
