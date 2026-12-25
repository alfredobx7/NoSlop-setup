import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { sbx } from './sandbox.mjs';

const MOST_SECONDS = 120;
const REFUSED = 1;
const WRITE_IN_SOURCE = '[ -d /run/sandbox/source ] || exit 125; touch "/run/sandbox/source/$1" || exit 1';

const newFileName = () => `noslop-proof-${randomUUID()}`;

function fail(message) {
  console.error(message);
  return 1;
}

const failWithFile = (name) =>
  fail(`The sandbox can change the project. It made this file, which you can delete: ${resolve(name)}`);

const failWithoutProof = (step) =>
  fail(`Nothing is proven: the command that ${step} could not run. Look at the sandbox with \`sbx ls\`.`);

export async function proveClosed({ name, folder }) {
  const runInside = (...command) => sbx(['exec', '-w', folder, name, ...command], { mostSeconds: MOST_SECONDS });

  const inSource = newFileName();
  const source = await runInside('sh', '-c', WRITE_IN_SOURCE, 'sh', inSource);
  if (source.exitCode === 0 || existsSync(inSource)) {
    return failWithFile(inSource);
  }
  if (source.startError || source.exitCode !== REFUSED) {
    return failWithoutProof('writes in the project');
  }

  const inCopy = newFileName();
  const copy = await runInside('touch', inCopy);
  if (existsSync(inCopy)) {
    return failWithFile(inCopy);
  }
  if (copy.startError || copy.exitCode !== 0) {
    return failWithoutProof('writes in the copy');
  }
  const removed = await runInside('rm', inCopy);
  if (removed.startError || removed.exitCode !== 0) {
    console.error(`The file ${inCopy} is still in the sandbox and can be removed there.`);
  }

  console.log('The sandbox cannot write in the project on the computer.');
  console.log('A file that was made in the sandbox did not appear in the project on the computer.');
  return 0;
}
