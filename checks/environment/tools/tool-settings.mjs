import { asObject, parseJson, parseJsonWithComments } from '../text-files.mjs';
import { detail } from '../rows.mjs';

const LONGEST = 100_000;
const BIOME_FILE = /(^|\/)\.?biome\.jsonc?$/;
const LANGUAGES = {
  'Lint, JavaScript and TypeScript': ['javascript'],
  'Lint, CSS': ['css'],
  'Lint, HTML': ['html'],
  'Formatting, JavaScript, TypeScript and CSS': ['javascript', 'css'],
};
const HEADER = /^\s*\[/;

export function shorten(text) {
  if (text.length <= LONGEST) {
    return text;
  }
  const kept = text.slice(0, LONGEST);
  return `${kept.slice(0, kept.lastIndexOf('\n') + 1)}(only the first part is shown here)`;
}

function sectionsIn(text, names) {
  const starts = new RegExp(`^\\s*\\[+\\s*(tool[.:])?(${names.join('|')})\\s*[\\].]`);
  const lines = text.split(/\r?\n/);
  const kept = lines.reduce(
    ({ isInside, found }, line) => {
      const isStill = HEADER.test(line) ? starts.test(line) : isInside;
      return { isInside: isStill, found: isStill ? [...found, line] : found };
    },
    { isInside: false, found: [] },
  );
  return kept.found.join('\n').trim();
}

function insideFile(project, file, { keys = [], sections = [] }) {
  const text = project.read(file);
  if (file.endsWith('package.json')) {
    const all = asObject(parseJson(text));
    const found = keys.filter((key) => key in all).map((key) => [key, all[key]]);
    return found.length > 0 ? JSON.stringify(Object.fromEntries(found), null, 2) : '';
  }
  return sections.length > 0 && /\.(toml|cfg|ini)$/.test(file) ? sectionsIn(text, sections) : '';
}

function readOrSay(read) {
  try {
    return read();
  } catch ({ message }) {
    return `Could not be read: ${message}`;
  }
}

export function settingsTexts(project, { tool, settings, places }) {
  const others = places.filter((file) => !settings.includes(file));
  return [
    ...settings.map((file) =>
      detail(
        file,
        readOrSay(() => shorten(project.read(file))),
      ),
    ),
    ...others
      .map((file) =>
        detail(
          `In ${file}`,
          readOrSay(() => shorten(insideFile(project, file, tool))),
        ),
      )
      .filter(({ text }) => text !== ''),
  ];
}

export function turnedOffIn(project, title, areaName) {
  const part = areaName.startsWith('Formatting') ? 'formatter' : 'linter';
  const file = title === 'Biome' ? project.files().find((name) => BIOME_FILE.test(name) && !name.includes('/')) : null;
  if (!file) {
    return null;
  }
  const settings = asObject(parseJsonWithComments(project.read(file)));
  const isOff = (place) => asObject(asObject(place)[part]).enabled === false;
  const languages = (LANGUAGES[areaName] ?? []).filter((language) => isOff(settings[language]));
  if (isOff(settings)) {
    return `The ${part} is turned off in ${file}`;
  }
  return languages.length > 0 ? `The ${part} is turned off for ${languages.join(' and ')} in ${file}` : null;
}
