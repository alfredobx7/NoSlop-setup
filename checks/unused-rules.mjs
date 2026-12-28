import { readdirSync } from 'node:fs';

const RUNS_FROM_THE_FOLDER = /^(checks\/.*\.[cm]?js|\.githooks\/.*)$/;

const split = (text) => text.split('\0').filter(Boolean);

function note(files, reason, command) {
  return files.length === 0
    ? []
    : [
        `This check did not use these files from the folder, because ${reason}: ${files.join(', ')}. To use them, add them to the commit: ${command} <file>`,
      ];
}

function programsNote(files) {
  return files.length === 0
    ? []
    : [
        `Git runs these files from the folder, not from the commit: ${files.join(', ')}. Add them to the commit too, or take the edits back: git add <file>`,
      ];
}

export function unusedRules(repository, settings) {
  const inCommit = new Set(repository.filesIn(repository.tree));
  const changed = split(
    repository.git(
      '--no-optional-locks',
      'diff',
      '--name-only',
      '--no-renames',
      '--diff-filter=d',
      '-z',
      repository.tree,
    ),
  );
  const untracked = split(repository.git('ls-files', '--others', '--exclude-standard', '--exclude=node_modules', '-z'));
  const inRoot = readdirSync(repository.folder, { withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map(({ name }) => name);
  const missing = [...new Set([...untracked, ...changed, ...inRoot])].filter((file) => !inCommit.has(file));
  const isProgram = (file) => RUNS_FROM_THE_FOLDER.test(file) && settings.isSettings(file);
  const isRule = (file) => settings.isSettings(file) && !isProgram(file);
  return [
    ...note(
      changed.filter((file) => inCommit.has(file) && isRule(file)),
      'they differ from the ones in the commit',
      'git add',
    ),
    ...note(missing.filter(isRule), 'they are not in the commit', 'git add --force'),
    ...programsNote([...new Set([...changed, ...missing])].filter(isProgram)),
  ];
}
