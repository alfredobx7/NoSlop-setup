import { posix } from 'node:path';

const GUIDE = /^(agents?|claude|gemini|qwen|skill|copilot-instructions|conventions)([.-].*)?\.(md|markdown)$/i;
const PLACE_FOR_AGENTS =
  /(^|\/)(\.(?!git|vscode|husky|idea|changeset|devcontainer)[a-z-]+\/|\.github\/(copilot|instructions|prompts|agents|chatmodes)|\.[a-z]*rules$|\.aider|opencode\.jsonc?$)/i;
const SKILL = /(^|\/)skills\/(.*\/)?(?!(agents?|claude|gemini|qwen)[^/]*$)[^/]+$/i;
const SUBMODULE = /^160000 /;
const DOCUMENT = /\.(md|markdown)$/i;
const EVERY_DOCUMENT = /\*\.(\{[^}]*)?(md|markdown)/i;
const FILES_AT_ONCE = 50;

export const isGuide = (file) => GUIDE.test(posix.basename(file));

const plainWords = (text) =>
  ` ${text
    .replaceAll(/%[0-9a-f]{2}/gi, ' ')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `;

const filesOf = (repository, commit) =>
  repository
    .rawGit({}, 'ls-tree', '-r', '-z', '--full-tree', commit)
    .split('\0')
    .filter((entry) => entry && !SUBMODULE.test(entry))
    .map((entry) => entry.slice(entry.indexOf('\t') + 1));

function textOf(repository, commit, files) {
  const parts = [];
  for (let start = 0; start < files.length; start += FILES_AT_ONCE) {
    const names = files.slice(start, start + FILES_AT_ONCE).map((file) => `${commit}:${file}`);
    parts.push(repository.rawGit({}, 'show', '--no-textconv', ...names));
  }
  return parts.join('\n');
}

function namesOf(file) {
  const folders = posix.dirname(file).split('/');
  const parents = file.includes('/') ? folders : [];
  return [posix.basename(file).replace(DOCUMENT, ''), ...parents].map(plainWords);
}

function namedIn(text) {
  if (EVERY_DOCUMENT.test(text)) return () => true;
  const words = plainWords(text);
  return (file) => namesOf(file).some((name) => name.trim() === '' || words.includes(name));
}

const pathInSkills = (file) => (file.includes('/') ? file.replace(DOCUMENT, '') : file).toLowerCase();

export function documentsNamedForAgents(repository, commit) {
  const files = filesOf(repository, commit);
  const isForAgents = (file) => isGuide(file) || PLACE_FOR_AGENTS.test(file);
  const skills = textOf(
    repository,
    commit,
    files.filter((file) => isForAgents(file) && SKILL.test(file)),
  ).toLowerCase();
  const named = new Set(
    files.filter((file) => DOCUMENT.test(file) && !isForAgents(file) && skills.includes(pathInSkills(file))),
  );
  let guides = [...files.filter((file) => isForAgents(file) && !SKILL.test(file)), ...named];
  while (guides.length > 0) {
    const isNamed = namedIn(textOf(repository, commit, guides));
    guides = files.filter((file) => DOCUMENT.test(file) && !isForAgents(file) && !named.has(file) && isNamed(file));
    for (const file of guides) named.add(file);
  }
  return named;
}
