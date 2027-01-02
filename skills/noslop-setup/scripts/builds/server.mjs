import '../../templates/shared/checks/installed-programs.mjs';
import { createInterface } from 'node:readline';
import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { fetchBase } from '../../templates/shared/checks/gatekeeper/fetch.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { readSetup } from '../flow/record.mjs';
import { startPrograms } from './programs.mjs';
import { runInBackground, startInBackground } from './run-in-background.mjs';
import { keepTestsOn } from './tests-on.mjs';
import { answerTo } from './tools.mjs';

const NOT_A_REQUEST = -32700;
const REFUSED = -32601;
const repository = new Repository(process.cwd());

const run = (name) => runInBackground(repository, name);
const start = (name) => startInBackground(repository, name);
const send = (message) => console.log(JSON.stringify({ jsonrpc: '2.0', ...message }));

async function openPrograms() {
  if (activeBase(repository, true)) {
    throw new Error('This is a copy without pull requests, so there is nothing to check again.');
  }
  const { settings } = fetchBase({ repository, task: 'recheck', signal: new AbortController().signal });
  return settings.sandbox ? startPrograms(settings.sandbox.program) : async () => undefined;
}

const { openTests, closeTests } = keepTestsOn(repository);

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
    const context = { repository, agents: approved, run, start, openPrograms, openTests };
    send({ id: message.id, result: await answerTo(message, context) });
  } catch (error) {
    send({ id: message.id, error: { code: REFUSED, message: error.message } });
  }
}

createInterface({ input: process.stdin }).on('line', answer).on('close', closeTests);
