import { homedir } from 'node:os';
import { join } from 'node:path';
import { isFile, isInstalled, MOST_SECONDS, programFolders, runIn } from '../../programs/run-programs.mjs';

function placeOf(project, { command, placeInHome }, places) {
  if (isInstalled(command, places.folders)) {
    return { command };
  }
  const inHome = placeInHome && join(homedir(), placeInHome);
  if (inHome && isFile(inHome) && !project.isAround(inHome)) {
    return { command: inHome, shell: false };
  }
  return isInstalled(command, places.skipped) ? { isSkipped: true } : null;
}

function boxesIn({ exitCode, startError, isTooSlow, stdout, stderr }, { read, unreachable }) {
  if (startError) {
    return { problem: `It did not start: ${startError.message}` };
  }
  if (isTooSlow) {
    return { problem: `It did not answer in ${MOST_SECONDS} seconds` };
  }
  if (exitCode !== 0) {
    const problem = `It did not run: ${stderr.trim().split(/\r?\n/)[0] || `exit code ${exitCode}`}`;
    return unreachable?.test(stderr) ? { isNotRunning: true } : { problem };
  }
  try {
    return { boxes: read(stdout).filter(({ name }) => name) };
  } catch {
    return { problem: 'Its answer could not be read' };
  }
}

async function askKind(project, kind, places) {
  const found = placeOf(project, kind, places);
  if (!found) {
    return { kind, isMissing: true, boxes: [] };
  }
  if (found.isSkipped) {
    return { kind, boxes: [], problem: 'It is in the folder of the project, so this page does not start it' };
  }
  const result = await runIn(places, found.command, kind.args, found).catch((startError) => ({ startError }));
  return { kind, boxes: [], ...boxesIn(result, kind) };
}

export function askKinds(project, kinds) {
  const places = programFolders(project);
  return Promise.all(kinds.map((kind) => askKind(project, kind, places)));
}
