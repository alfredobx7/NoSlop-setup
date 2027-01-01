import '../../templates/shared/checks/installed-programs.mjs';
import { createInterface } from 'node:readline';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { readSetup } from '../flow/record.mjs';
import { runInBackground, startInBackground } from './run-in-background.mjs';
import { answerTo } from './tools.mjs';

const NOT_A_REQUEST = -32700;
const REFUSED = -32601;
const repository = new Repository(process.cwd());

const run = (name) => runInBackground(repository, name);
const start = (name) => startInBackground(repository, name);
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
    send({ id: message.id, result: await answerTo(message, { repository, agents: approved, run, start }) });
  } catch (error) {
    send({ id: message.id, error: { code: REFUSED, message: error.message } });
  }
}

createInterface({ input: process.stdin }).on('line', answer);
