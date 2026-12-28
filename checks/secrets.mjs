import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withFolder } from './code-copy.mjs';
import { copyFiles, writeWhole } from './files.mjs';
import { runTool } from './tools.mjs';

export const SECRETS = 'gitleaks';
export const SECRET_SETTINGS = 'gitleaks.toml';
const IGNORED = '.gitleaksignore';
const NO_SETTINGS = `${SECRET_SETTINGS} is not in the commit, so no secrets can be found. Add it again.`;
export const HIDDEN = '(hidden, this line has a secret)';

const inFolder = (folder, file) => (existsSync(join(folder, file)) ? readFileSync(join(folder, file), 'utf8') : null);
const sameText = (a, b) => (a ?? '').replaceAll('\r\n', '\n') === (b ?? '').replaceAll('\r\n', '\n');

export function secretsInHistory(repository, base, revision) {
  const { options, hasChanges } = repository.historyRange(base, revision);
  const settings = repository.read(revision, SECRET_SETTINGS);
  const hiddenList = !sameText(inFolder(repository.folder, IGNORED), repository.read(revision, IGNORED))
    ? `${IGNORED} in the folder is not the same as in the commit, so it could hide a secret. Commit it or remove it.`
    : null;
  const problem = settings === null ? NO_SETTINGS : hiddenList;
  return withFolder((folder) => {
    writeWhole(join(folder, SECRET_SETTINGS), settings ?? '');
    return runTool(SECRETS, repository.folder, {
      scope: ['git', `--log-opts=${options}`, '.'],
      settings: join(folder, SECRET_SETTINGS),
      mustScan: hasChanges,
      problem,
    });
  });
}

export const secretsInFiles = (project, changes) =>
  withFolder((folder) => {
    copyFiles(project, folder, [
      SECRET_SETTINGS,
      IGNORED,
      ...changes.filter(({ status }) => status !== 'D').map(({ file }) => file),
    ]);
    const problem = existsSync(join(folder, SECRET_SETTINGS)) ? null : NO_SETTINGS;
    return runTool(SECRETS, folder, { settings: SECRET_SETTINGS, problem });
  });

export function withoutOldSecrets(repository, folder, base, changes, result) {
  const linesNow = (file) => inFolder(folder, file)?.split(/\r?\n/) ?? [];
  const linesBefore = (file) => {
    const { from = file } = changes.find((change) => change.file === file) ?? {};
    return new Set((base ? repository.read(base, from) : null)?.split(/\r?\n/) ?? []);
  };
  const isOld = ({ file, line, lastLine }) => {
    const before = linesBefore(file);
    const found = linesNow(file).slice(line - 1, lastLine);
    return found.length > 0 && found.every((text) => before.has(text));
  };
  return { ...result, findings: result.findings.filter((finding) => !isOld(finding)) };
}

export function hideSecrets(repository, folder, findings) {
  const secretLines = findings.flatMap(({ file, line, commit }) => {
    const text = (commit ? repository.read(commit, file) : inFolder(folder, file))?.split(/\r?\n/)[line - 1]?.trim();
    return text ? [text, JSON.stringify(text).slice(1, -1)] : [];
  });
  const clean = (text) => secretLines.reduce((result, secret) => result.replaceAll(secret, HIDDEN), text);
  return (check) => ({
    ...check,
    output: clean(check.output),
    findings: check.findings.map((finding) => ({
      ...finding,
      message: clean(finding.message),
      code: clean(finding.code),
    })),
  });
}
