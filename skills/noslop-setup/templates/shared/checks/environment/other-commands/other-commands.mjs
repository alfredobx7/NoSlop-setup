import { AGENT_FOLDERS } from '../../settings.mjs';
import { detail, group, ON, row, UNKNOWN } from '../rows.mjs';
import { withoutComments } from '../tools/find-tools.mjs';
import { AREAS } from '../tools/known-tools.mjs';
import { shorten } from '../tools/tool-settings.mjs';
import { readLefthook } from './lefthook.mjs';
import { readLintStaged, readScripts, readSimpleGitHooks } from './package-json.mjs';
import { readPreCommit } from './pre-commit.mjs';
import { readJustfile, readMakefile } from './recipes.mjs';
import { readWorkflow } from './workflows.mjs';

const CHECKS = 'Other checks in the project';
const HOOK_TOOLS = 'What the hook tools run';
const PACKAGE_FILE = /(^|\/)package\.json$/;
const READERS = [
  { title: CHECKS, files: PACKAGE_FILE, read: readScripts },
  { title: CHECKS, files: /(^|\/)(GNU)?makefile$/i, read: readMakefile },
  { title: CHECKS, files: /(^|\/)\.?justfile$/i, read: readJustfile },
  { title: CHECKS, files: /^\.github\/workflows\/[^/]+\.ya?ml$/, read: readWorkflow },
  { title: HOOK_TOOLS, files: /^\.?lefthook\.ya?ml$/, read: readLefthook },
  { title: HOOK_TOOLS, files: /^\.pre-commit-config\.ya?ml$/, read: readPreCommit },
  { title: HOOK_TOOLS, files: PACKAGE_FILE, read: readSimpleGitHooks },
  { title: HOOK_TOOLS, files: PACKAGE_FILE, read: readLintStaged },
];
const CHECK_WORD =
  /(?:^|[\s\-_:/.])(?:lint|check|format|fmt|types?|typecheck|test|verify|validate|audit)(?:$|[\s\-_:/.])/i;
const KNOWN_COMMANDS = AREAS.flatMap(({ tools }) => tools.map((tool) => tool.command)).filter(Boolean);

const startsKnownTool = (command) => KNOWN_COMMANDS.some((known) => known.test(withoutComments(command)));
const isOtherCheck = ({ name, command }) => CHECK_WORD.test(name) && !startsKnownTool(command);
const isSeen = ({ name, command }) => CHECK_WORD.test(name) || startsKnownTool(command);

const rowOf = (file, { name, command, repository, when = 'Runs only when someone starts it' }) =>
  row(shorten(name), ON, {
    summary: when,
    source: file,
    details: [
      detail('Command', shorten(command)),
      ...(repository ? [detail('Repository', repository)] : []),
      detail('File', file),
    ],
  });

function rowsIn(project, { title, read }, file, unread) {
  try {
    const found = read(project.read(file), file, isSeen);
    return found.filter((entry) => title === HOOK_TOOLS || isOtherCheck(entry)).map((entry) => rowOf(file, entry));
  } catch ({ message }) {
    const isNew = !unread.has(file);
    unread.add(file);
    return isNew ? [row(file, UNKNOWN, { summary: `Could not be read: ${message}`, source: file })] : [];
  }
}

export function readOtherCommands(project) {
  const files = project.files().filter((file) => !AGENT_FOLDERS.test(file));
  const unread = new Set();
  return READERS.flatMap((reader) =>
    files
      .filter((file) => reader.files.test(file))
      .flatMap((file) => rowsIn(project, reader, file, unread))
      .map((found) => ({ title: reader.title, found })),
  );
}

function groupWith(title, about, { otherCommands }) {
  const rows = otherCommands().flatMap((entry) => (entry.title === title ? [entry.found] : []));
  return rows.length > 0 ? [group(title, about, () => rows)] : [];
}

export const otherCheckGroups = (context) =>
  groupWith(CHECKS, 'commands that start no tool that this page knows', context);
export const hookToolGroups = (context) => groupWith(HOOK_TOOLS, 'the commands in their settings', context);
