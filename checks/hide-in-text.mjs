import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withFolder } from './code-copy.mjs';
import { writeWhole } from './files.mjs';
import { HIDDEN, SECRETS, SECRET_SETTINGS } from './secrets.mjs';
import { runTool } from './tools.mjs';

const TEXTS = 'texts';
const SHORTEST_SECRET_LINE = 12;

export function changeTexts(value, change) {
  if (typeof value === 'string') {
    return change(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => changeTexts(item, change));
  }
  return value && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).map(([key, item]) => [key, changeTexts(item, change)]))
    : value;
}

function differentTexts(value) {
  const texts = new Set();
  changeTexts(value, (text) => texts.add(text));
  return [...texts];
}

function readSecretSettings(repository) {
  const inFolder = join(repository.folder, SECRET_SETTINGS);
  return (
    repository.read(repository.tree ?? 'HEAD', SECRET_SETTINGS) ??
    (existsSync(inFolder) ? readFileSync(inFolder, 'utf8') : null)
  );
}

function findSecrets(texts, settings) {
  const problem = settings === null ? `${SECRET_SETTINGS} is missing` : null;
  return withFolder((folder) => {
    writeWhole(join(folder, SECRET_SETTINGS), settings ?? '');
    for (const [index, text] of texts.entries()) {
      writeWhole(join(folder, TEXTS, `${index}.txt`), text);
    }
    return runTool(SECRETS, folder, { scope: ['dir', TEXTS], settings: SECRET_SETTINGS, problem });
  });
}

function secretLinesIn(texts, findings) {
  return findings.flatMap(({ file, line, lastLine }) =>
    texts[Number.parseInt(file.slice(TEXTS.length + 1), 10)]
      .split('\n')
      .slice(line - 1, lastLine)
      .map((text) => text.trim())
      .filter((text) => text.length >= SHORTEST_SECRET_LINE),
  );
}

export async function hideSecretsInText(repository, value) {
  const texts = differentTexts(value);
  const { findings, problem } = await findSecrets(texts, readSecretSettings(repository));
  const secretLines = new Set(secretLinesIn(texts, findings));
  const hide = (text) =>
    text
      .split('\n')
      .map((line) => (secretLines.has(line.trim()) ? HIDDEN : line))
      .join('\n');
  return { value: changeTexts(value, hide), problem };
}
