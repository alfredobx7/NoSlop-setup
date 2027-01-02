import { activeBase } from '../../templates/shared/checks/agents/activation.mjs';
import { withFilesOf } from '../../templates/shared/checks/code-copy.mjs';
import { readBaseSettings } from '../../templates/shared/checks/gatekeeper/base-settings.mjs';
import { lastLines } from '../../templates/shared/checks/gatekeeper/stop.mjs';
import { outputOf } from '../../templates/shared/checks/results.mjs';
import { withCommands } from '../../templates/shared/checks/sandbox/commands.mjs';

const MOST_CHARACTERS = 8000;
const MOST_SECONDS = 600;
const MOST_LINES = 200;
const MOST_CHARACTERS_TO_CLEAN = 500_000;
const MOST_BYTES = 20_000_000;
const SECRET_NAME =
  /^(\.env(rc|\..+)?|.+\.(env|pem|key|p12|pfx|kdbx|keystore|jks|tfvars|tfstate)|id_(rsa|dsa|ecdsa|ed25519)|\.(ssh|aws|gnupg|kube|docker|azure|npmrc|netrc|pypirc|pgpass|git-credentials|claude\.json|credentials.*)|_netrc|auth\.json|hosts\.yml|(credentials?|secrets?)(\.(json|ya?ml|toml|ini|txt))?)$/i;
const EXAMPLE = /^\.env\.(example|sample|template|dist)$/i;

const isSecret = (file) => file.split('/').some((name) => SECRET_NAME.test(name) && !EXAMPLE.test(name));

function approvedSandbox(repository) {
  const commit = activeBase(repository, true) ?? repository.commitOf('refs/remotes/origin/main');
  const { settings } = readBaseSettings(repository, commit);
  if (settings.sandbox) return settings.sandbox;
  throw new Error(
    'Nothing ran: the project has no sandbox for tests, and a command never runs directly on the computer. Ask the user to run the setup again and choose Docker or Podman.',
  );
}

function demandCommand(command) {
  if (typeof command === 'string' && command.trim() && command.length <= MOST_CHARACTERS) return;
  throw new Error(`Give one command in "command", with at most ${MOST_CHARACTERS} characters.`);
}

function endOf({ exitCode, startError, isTooSlow, isTooMuch }) {
  if (isTooSlow) return `It was stopped after ${MOST_SECONDS / 60} minutes.`;
  if (isTooMuch) return 'It was stopped, because it wrote too much. Here is the end of it.';
  return startError ? 'The sandbox could not run it.' : `Exit code ${exitCode}.`;
}

const cleaned = (text) => lastLines(text.slice(-MOST_CHARACTERS_TO_CLEAN), MOST_LINES);

async function runInCopy(repository, command, sandbox) {
  const head = repository.commitOf('HEAD');
  const files = repository.filesIn(head).filter((file) => !isSecret(file));
  const settings = { sandbox, mostSeconds: MOST_SECONDS, mostBytes: MOST_BYTES };
  return withFilesOf(repository, head, (folder) => {
    const project = { folder, files, mainFolder: repository.mainFolder, alsoCopy: [] };
    return withCommands(settings, project, ({ run }) => run(command));
  });
}

export async function runInTerminal(repository, command, { openTests }) {
  demandCommand(command);
  const sandbox = { ...approvedSandbox(repository), toolsOnComputer: false };
  try {
    await openTests(sandbox.program);
    const result = await runInCopy(repository, command, sandbox);
    return [endOf(result), ...cleaned(outputOf(result))].join('\n');
  } catch (error) {
    throw new Error(cleaned(error.message).join('\n'));
  }
}
