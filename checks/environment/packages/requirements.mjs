import { posix } from 'node:path';

const NAME = /^([A-Za-z0-9][\w.-]*)\s*(\[[^\]]*\])?\s*(.*)$/s;
const RULE = /^([<>=!~(@]|$)/;
const FILE = /^[^\s@]*(\/|\.(whl|zip|tar\.gz))/;
const COMMENT = /(^|\s)#.*$/;
const FILE_OPTION = /^(?:-r|-c|--requirement|--constraint)[\s=]*(.+)$/;
const FROM_A_FOLDER = /^(?:-e|--editable)[\s=]+/;

export function parseRequirement(text) {
  const [rule, ...marker] = text.split(text.includes('@') ? /\s;/ : ';');
  const [, name, extras = '', wanted] = NAME.exec(rule.trim()) ?? [];
  return name && RULE.test(wanted) && !FILE.test(rule.trim())
    ? { name, wanted: `${extras}${wanted.trim()}`, marker: marker.join(';').trim() }
    : null;
}

export function readRequirementLines(file, text, isRead) {
  const lines = text
    .replace(/\\\r?\n/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.replace(COMMENT, '').trim())
    .filter(Boolean);
  return lines.flatMap((line) => {
    const [, other] = FILE_OPTION.exec(line) ?? [];
    if (other) {
      return isRead(posix.join(posix.dirname(file), other))
        ? []
        : [{ text: line, problem: 'This page does not read that file' }];
    }
    if (line.startsWith('-') && !FROM_A_FOLDER.test(line)) {
      return [];
    }
    const requirement = parseRequirement(line.replace(/\s--[\s\S]*$/, ''));
    return [requirement ?? { text: line, problem: 'From a folder or an address, so its version is not known' }];
  });
}
