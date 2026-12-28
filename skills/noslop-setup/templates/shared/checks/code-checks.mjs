import { withCopyOf } from './code-copy.mjs';
import { compareFindings } from './findings.mjs';
import { oldFindings } from './old-findings.mjs';
import { outputOf, plural, problemAs, skipped } from './results.mjs';
import { runTools } from './run-tools.mjs';
import { hideSecrets, SECRETS, secretsInFiles, secretsInHistory, withoutOldSecrets } from './secrets.mjs';
import { toolTitle } from './tools.mjs';
import { isSplitProject } from './typescript.mjs';

function asCheck(name, result, old, renames) {
  const common = {
    name: toolTitle(name),
    command: result.command,
    seconds: result.seconds,
    exitCode: result.exitCode,
    output: outputOf(result),
  };
  if (result.problem) {
    return { ...common, state: 'failed', summary: 'could not run', findings: [problemAs(result.problem)] };
  }
  const compare = (stops) =>
    compareFindings(
      result.findings.filter((finding) => finding.stops === stops),
      old.filter((finding) => finding.stops === stops),
      renames,
    );
  const errors = compare(true);
  const warnings = compare(false);
  const swapped = errors.swapped.map((finding) => ({
    ...finding,
    message: `An old error was swapped for this one, or its line was edited. ${finding.message}`,
  }));
  const known = result.findings.length - errors.added.length - warnings.added.length;
  const state = errors.added.length > 0 ? 'failed' : swapped.length + warnings.added.length > 0 ? 'warned' : 'passed';
  return {
    ...common,
    state,
    summary: `${plural(errors.added.length, 'new error')}, ${plural(warnings.added.length, 'new warning')}, ${known} old`,
    findings: [...errors.added, ...swapped, ...warnings.added],
  };
}

function onlyFilesInGit(repository, results) {
  const known = new Set(repository.filesNow().map((file) => file.toLowerCase()));
  const isKnown = ({ file }) => file === '(project)' || known.has(file.toLowerCase());
  return new Map(
    [...results].map(([name, result]) => [name, { ...result, findings: result.findings.filter(isKnown) }]),
  );
}

export async function checkCode({ repository, settings, folder, base, changes, mode }) {
  const isFast = mode === 'fast';
  const waits = (name) => isFast && name === 'typescript' && isSplitProject(folder);
  const codeTools = settings.tools.filter((name) => name !== SECRETS && !waits(name));
  const secretSearch = settings.tools.includes(SECRETS)
    ? isFast
      ? secretsInFiles(folder, changes)
      : secretsInHistory(repository, base, 'HEAD')
    : null;
  const found = await runTools(codeTools, folder, (work) => withCopyOf(repository, 'HEAD', settings.alsoCopy, work));
  const results = isFast ? onlyFilesInGit(repository, found) : found;
  const secrets = await secretSearch;
  const newSecrets = secrets && isFast ? withoutOldSecrets(repository, folder, base, changes, secrets) : secrets;
  const old = await oldFindings(
    repository,
    folder,
    base,
    codeTools.filter((name) => results.get(name).findings.length > 0),
    settings.alsoCopy,
  );
  const renames = new Map(changes.filter(({ status }) => status === 'R').map(({ from, file }) => [from, file]));
  const hide = hideSecrets(repository, folder, secrets?.findings ?? []);
  return settings.tools.map((name) =>
    waits(name)
      ? skipped(toolTitle(name), 'tsc --build', 'runs in the push check, because the project is split in parts')
      : hide(asCheck(name, name === SECRETS ? newSecrets : results.get(name), old.get(name) ?? [], renames)),
  );
}
