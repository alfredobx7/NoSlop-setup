import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { dashboardNote, hookFiles } from './agent-hooks.mjs';
import { toolsFor } from './chosen-tools.mjs';
import { readConsent } from './consent.mjs';
import { parse, write } from './merge.mjs';
import { KINDS } from './programs.mjs';
import { checkFiles, newestVersions, readTemplate, rulesFile } from './project-files.mjs';
import { writeInside } from './stay-inside.mjs';

const TOOLS = 'checks/tools.json';
const SETTINGS = 'checks/settings.json';

function newer(one, two) {
  const [a, b] = [one, two].map((version) => version.split('.').map(Number));
  const place = a.findIndex((part, index) => part !== (b[index] ?? 0));
  return place === -1 || a[place] < (b[place] ?? 0) ? two : one;
}

function newVersions(text) {
  const listed = JSON.parse(text);
  const newest = newestVersions();
  const update = (kind) =>
    Object.fromEntries(
      Object.entries(listed[kind] ?? {}).map(([name, version]) => [
        name,
        newer(version, newest[kind][name] ?? version),
      ]),
    );
  return `${JSON.stringify(Object.fromEntries(Object.keys(listed).map((kind) => [kind, update(kind)])), null, 2)}\n`;
}

function update(project) {
  const pathOf = (file) => join(project, file);
  const read = (file) => (existsSync(pathOf(file)) ? readFileSync(pathOf(file), 'utf8') : null);
  if (read(SETTINGS) === null) {
    throw new Error(`${project} does not have the NoSlop checks. Add them with add-checks.mjs.`);
  }
  const tools = read(TOOLS);
  const consent = readConsent(project);
  const chosenTools = JSON.parse(read(SETTINGS)).tools ?? toolsFor(KINDS);
  const settings = {
    file: SETTINGS,
    text: write({ ...parse(read(SETTINGS), SETTINGS), hooks: consent.hooks }, read(SETTINGS)),
  };
  const hooks = hookFiles(consent, readTemplate, read).map(({ file, change }) => ({ file, text: change(read(file)) }));
  const rules = rulesFile({ project, tools: chosenTools, ...consent });
  const files = [
    { file: rules.file, text: rules.change(read(rules.file)) },
    ...checkFiles((file) => read(file) !== null, chosenTools),
    settings,
    ...hooks,
    ...(tools === null ? [] : [{ file: TOOLS, text: newVersions(tools) }]),
  ];
  const changed = files.filter(
    ({ file, text }) => read(file)?.replaceAll('\r\n', '\n') !== text.replaceAll('\r\n', '\n'),
  );
  writeInside(project, changed);
  return { changed: changed.map(({ file }) => file), consent };
}

const hasOldSecretSettings = (project) => {
  const file = join(project, 'gitleaks.toml');
  return existsSync(file) && !readFileSync(file, 'utf8').includes('noslop-files');
};

try {
  const { values } = parseArgs({ options: { project: { type: 'string', default: '.' } } });
  const project = resolve(values.project);
  const { changed, consent } = update(project);
  console.log(
    changed.length === 0
      ? 'The checks are already up to date.'
      : `Updated ${changed.length} files: ${changed
          .filter((file) => !file.startsWith('checks/'))
          .concat('checks/')
          .join(
            ', ',
          )}. Your settings, your own hooks and your own rules are the same as before.\ngit diff shows every change.\n${dashboardNote(consent)}${changed.includes(TOOLS) ? '\nThe tools have new versions: run node checks/install-tools.mjs.' : ''}`,
  );
  if (hasOldSecretSettings(project)) {
    console.log(
      "\ngitleaks.toml is the user's file and was not changed. It misses the [[allowlists]] block for noslop-files.json, so gitleaks can report a checksum in that file as a secret. Show the user the block in templates/shared/gitleaks.toml, and add it after a yes.",
    );
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
