import { programOutside } from '../installed-programs.mjs';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { cleanEnvironment, run } from '../process.mjs';
import { SettingsError } from '../settings.mjs';
import { checkProgram, imageFor, OUTSIDE_THE_PROJECT, PLACES_OF_TOOLS } from './image.mjs';
import { withPackageManagerOf } from './package-manager.mjs';
import { tarOf } from './tar.mjs';

const INSTALLED = ['node_modules', '.venv', 'venv', '.tools'];
const PROGRAMS_OF_TOOLS = /^((\.venv|venv|\.tools)|node_modules\/(\.bin|@biomejs|@ast-grep|typescript|pyright))(\/|$)/;
const ISOLATION = [
  '--network=none',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
  '--pids-limit=4096',
  '--label=noslop-sandbox=container',
];
const PYTHON_PLACES = 'PYTHONPATH=/project:/project/src';
const PROXIES = ['HTTP_PROXY', 'HTTPS_PROXY', 'FTP_PROXY', 'ALL_PROXY', 'NO_PROXY'];
const NO_PROXY_ADDRESSES = PROXIES.flatMap((name) => [name, name.toLowerCase()]).map((name) => `--env=${name}=`);
const IS_MISSING = 127;
const IN_OWN_COPY = 'copy=$(mktemp -d) && cp -a /project/. "$copy" && cd "$copy" && ';
const LIVE_UNTIL_THE_CHECK_ENDS = 'echo ready; exec cat';
const SOME_FILES_ARE_MISSING = 123;
const NEVER_STARTED = /^(OCI runtime exec failed|Error response from daemon|Error: (crun|runc|no container|can only))/;

const quoted = (word) => `'${word.replaceAll("'", "'\\''")}'`;

function filesToSend(folder, filesInGit, alsoCopy) {
  const isSent = (file) => !PROGRAMS_OF_TOOLS.test(file) && existsSync(join(folder, file));
  const found = new Set(filesInGit.filter(isSent));
  const walk = (inside) => {
    for (const entry of readdirSync(join(folder, inside), { withFileTypes: true })) {
      const file = `${inside}${entry.name}`;
      if (INSTALLED.includes(entry.name)) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(`${file}/`);
      } else {
        found.add(file);
      }
    }
  };
  for (const file of (alsoCopy ?? ['']).filter(isSent)) {
    if (statSync(join(folder, file)).isDirectory()) {
      walk(file === '' ? '' : `${file.replace(/\/$/, '')}/`);
    } else {
      found.add(file);
    }
  }
  return [...found];
}

function startContainer(program, image, mainFolder) {
  const name = `noslop-sandbox-${randomUUID()}`;
  const options = [
    'run',
    '--rm',
    '--init',
    '--interactive',
    `--name=${name}`,
    ...ISOLATION,
    ...(mainFolder ? [`--label=noslop-project=${mainFolder}`] : []),
    ...NO_PROXY_ADDRESSES,
    `--env=${PYTHON_PLACES}`,
  ];
  const child = spawn(programOutside(program), [...options, image, 'sh', '-c', LIVE_UNTIL_THE_CHECK_ENDS], {
    cwd: OUTSIDE_THE_PROJECT,
    env: cleanEnvironment(),
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const problems = [];
  child.stderr.on('data', (chunk) => problems.push(chunk));
  child.stdin.on('error', (error) => problems.push(Buffer.from(error.message)));
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', () =>
      reject(new SettingsError(`The sandbox could not start. ${Buffer.concat(problems).toString('utf8').trim()}`)),
    );
    child.stdout.once('data', () => {
      child.stderr.removeAllListeners('data').resume();
      resolve({ name, child });
    });
  });
}

async function stopContainer({ child }) {
  if (child.exitCode === null && child.signalCode === null) {
    const closed = once(child, 'close');
    child.stdin.end();
    await closed;
  }
}

function withStartError(result) {
  const problem = [result.stderr, result.stdout].map((text) => text.trim()).find((text) => NEVER_STARTED.test(text));
  return result.exitCode !== 0 && problem
    ? { ...result, startError: Object.assign(new Error(problem), { code: 'it is not in the sandbox' }) }
    : result;
}

export function inContainer(
  { sandbox, mostSeconds, mostBytes },
  { folder, files, packagesFrom, mainFolder, alsoCopy },
) {
  const { program } = sandbox;
  const change = packagesFrom ? withPackageManagerOf(packagesFrom) : undefined;
  let starting = null;

  const execIn = ({ name }, args, options = {}) =>
    run(programOutside(program), ['exec', ...(options.input ? ['--interactive'] : []), name, ...args], {
      folder: OUTSIDE_THE_PROJECT,
      ...options,
    });

  const sendTo = async (container, given) => {
    const args = ['tar', '-xf', '-', '--no-same-owner', '-C', '/project'];
    const { exitCode, startError, stderr } = await execIn(container, args, { input: tarOf(folder, given, change) });
    if (exitCode !== 0 || startError) {
      throw new SettingsError(`The code could not be sent to the sandbox. ${startError?.message ?? stderr.trim()}`);
    }
  };

  const start = async () => {
    await checkProgram(sandbox);
    return startContainer(program, await imageFor(sandbox, packagesFrom ?? { folder, files }), mainFolder);
  };

  const ready = async () => {
    if (starting === null) {
      const container = start();
      starting = {
        container,
        sent: container.then((started) => sendTo(started, filesToSend(folder, files, alsoCopy))),
      };
    }
    await starting.sent;
    return starting.container;
  };

  const exec = async (args) => {
    const result = await execIn(await ready(), args, { mostSeconds, mostBytes });
    return { ...withStartError(result), command: args.join(' ') };
  };

  const runTool = async ({ program: name, writesFiles }, args) => {
    const command = [name, ...args].map(quoted).join(' ');
    const result = await exec([
      'sh',
      '-c',
      `${writesFiles ? IN_OWN_COPY : ''}export PATH=${PLACES_OF_TOOLS} && exec ${command}`,
    ]);
    if (result.exitCode === IS_MISSING) {
      throw new Error(
        `${name} is not in the sandbox. Add it with its exact version to checks/tools.json, or to the packages that "install" in checks/settings.json installs.`,
      );
    }
    return { ...result, root: '/project', command: [name, ...args].join(' ') };
  };

  const stamps = async (names) => {
    const input = [Buffer.from(names.map((file) => `./${file}`).join('\0'))];
    const args = ['xargs', '-0', 'stat', '-c', '%s %y|%n'];
    const { exitCode, stdout, stderr } = await execIn(await ready(), args, { input });
    if (![0, SOME_FILES_ARE_MISSING].includes(exitCode)) {
      throw new SettingsError(`The sandbox could not say which files changed. ${stderr.trim()}`);
    }
    const lines = stdout.split('\n').filter((line) => line.includes('|./'));
    const found = new Map(lines.map((line) => line.split(/\|\.\/(.*)/s)).map(([stamp, file]) => [file, stamp]));
    return names.map((file) => found.get(file) ?? 'missing');
  };

  return {
    run: (command) => exec(['sh', '-c', command]),
    runProgram: exec,
    runTool,
    send: async (given) => (starting ? sendTo(await ready(), given) : undefined),
    stamps,
    close: async () => {
      const container = await starting?.container.catch(() => null);
      if (container) {
        await stopContainer(container);
      }
    },
  };
}
