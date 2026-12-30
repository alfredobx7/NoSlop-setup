import '../../templates/shared/checks/installed-programs.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { cleanEnvironment } from '../../templates/shared/checks/process.mjs';
import { readSetup } from '../flow/record.mjs';
import { answerTo } from './tools.mjs';

const RUN_BUILD = fileURLToPath(new URL('./run-build.mjs', import.meta.url));
const NOT_A_REQUEST = -32700;
const REFUSED = -32601;
const repository = new Repository(process.cwd());

async function run(name) {
  const child = spawn(process.execPath, [RUN_BUILD, name], {
    cwd: repository.folder,
    env: cleanEnvironment(),
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  });
  await once(child, 'close');
}

const send = (message) => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));

async function answer(line) {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: NOT_A_REQUEST, message: 'This is not JSON.' } });
  }
  if (message?.id === undefined) return;
  try {
    const { agentMode, agents = [] } = readSetup(repository)?.records.consent ?? {};
    const approved = agentMode === 'gatekeeper' ? agents : [];
    send({ id: message.id, result: await answerTo(message, { repository, agents: approved, run }) });
  } catch (error) {
    send({ id: message.id, error: { code: REFUSED, message: error.message } });
  }
}

createInterface({ input: process.stdin }).on('line', answer);
