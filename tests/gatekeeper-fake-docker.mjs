import { once } from 'node:events';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, writeSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const LINES_WHEN_RED = 60;

async function readInput() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function waitDuringTests(port) {
  mkdtempSync(join(tmpdir(), 'left-by-docker-'));
  const test = connect(port, '127.0.0.1');
  await once(test, 'connect');
  const temporary = ['TMPDIR', 'TEMP', 'TMP'].map((name) => {
    const path = process.env[name] ?? '';
    return { name, path, exists: existsSync(path) };
  });
  test.write(`${JSON.stringify({ pid: process.pid, temporary })}\n`);
  await once(test, 'data');
}

async function runTests(sentCode) {
  const waitFile = join(ROOT, 'tests-wait-on-port');
  if (existsSync(waitFile)) await waitDuringTests(Number(readFileSync(waitFile, 'utf8')));
  if (!readFileSync(sentCode).includes('answer = "red"')) return 0;
  const lines = Array.from({ length: LINES_WHEN_RED }, (_, index) => `red line ${index + 1}.`);
  writeSync(1, `${lines.join('\n')}\nAPI_TOKEN=hunter2 \u001b[31mthe test broke\u001b[0m\n`);
  return 1;
}

const COMMANDS = {
  info() {
    if (existsSync(join(ROOT, 'docker-is-off'))) {
      writeSync(2, 'Cannot connect to the Docker daemon\n');
      return 1;
    }
    writeSync(1, 'linux\n');
    return 0;
  },
  image: () => 0,
  async run() {
    writeSync(1, 'ready\n');
    await readInput();
    return 0;
  },
  async exec(args) {
    const [name, program, ...rest] = args.filter((word) => word !== '--interactive');
    const sentCode = join(ROOT, 'sent', `${name}.tar`);
    if (program === 'tar') {
      mkdirSync(dirname(sentCode), { recursive: true });
      writeFileSync(sentCode, await readInput());
    }
    if (rest.at(-1) === 'write without end') while (true) writeSync(1, 'more and more\n'.repeat(1000));
    if (rest.at(-1) === 'break the engine') {
      writeSync(2, 'Error response from daemon: API_TOKEN=hunter2 \u001b[31mit broke\u001b[0m\n');
      return 1;
    }
    return rest.at(-1) === 'run the tests' ? runTests(sentCode) : 0;
  },
};

if (/^docker(\.exe)?$/.test(basename(process.argv0))) {
  const [command, ...args] = process.argv.slice(1);
  const name = basename(command);
  appendFileSync(join(ROOT, 'docker-calls.txt'), `${name}\n`);
  process.exit(await COMMANDS[name](args));
}
