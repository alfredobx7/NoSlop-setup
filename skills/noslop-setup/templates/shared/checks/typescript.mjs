import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const STRING_OR_COMMENT = /("(?:\\.|[^"\\])*")|\/\/.*|\/\*[\s\S]*?\*\//g;
const FINDING = /^(.+?)\((\d+),\d+\): error (TS\d+): (.+)$/gm;
const WITHOUT_A_FILE = /^error TS\d+: .+$/gm;

export function isSplitProject(project) {
  const path = join(project, 'tsconfig.json');
  return (
    existsSync(path) && /"references"\s*:\s*\[\s*\{/.test(readFileSync(path, 'utf8').replace(STRING_OR_COMMENT, '$1'))
  );
}

const read = (stdout) =>
  [...stdout.matchAll(FINDING)].map(([, file, line, rule, message]) => ({
    file,
    line: Number(line),
    rule,
    message,
    stops: true,
  }));

export const checkArguments = (project) => (isSplitProject(project) ? ['--build', '--force'] : ['--noEmit']);

export async function readFindings({ stdout, stderr, exitCode }, runAgain) {
  const found = read(stdout);
  const settingsErrors = stdout.match(WITHOUT_A_FILE) ?? [];
  if (settingsErrors.length > 0 || (exitCode !== 0 && found.length === 0)) {
    throw new Error(settingsErrors.join(' ') || stdout || stderr);
  }
  const inSettings = found.find(({ file }) => /tsconfig[^/\\]*\.json$/.test(file));
  const syntaxError = found.length > 0 ? read((await runAgain(['--noCheck'])).stdout)[0] : null;
  const blocking = inSettings ?? syntaxError;
  if (blocking) {
    throw new Error(
      `${blocking.file}:${blocking.line} ${blocking.rule} ${blocking.message} TypeScript skips other errors because of this one, so fix this first.`,
    );
  }
  return found;
}
