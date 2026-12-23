export const FITS = 'fits';
export const OTHER = 'other';
export const NOT_COMPARED = 'not compared';

const NUMBERS = /^\d+(?:\.\d+)*$/;
const EXACT_FOR_NODE = /^[=v]*(\d+\.\d+\.\d+(?:-[\w.-]+)?)(?:\+[\w.-]+)?$/;
const FOR_NODE = /^(\^|~|>=|<=|>|<|=)?v?(\d+(?:\.\d+){0,2})(?:\.[xX*]){0,2}$/;
const FOR_PYTHON = /^(===|==|!=|~=|>=|<=|>|<)\s*v?(\d+(?:\.\d+)*)(\.\*)?$/;
const FOR_POETRY = /^([\^~])\s*(\d+(?:\.\d+)*)$/;
const ANY = /^[xX*]?$/;
const ALIAS = /^npm:(?:@[^@/]+\/)?[^@/]+(?:@|$)/;
const IN_THE_PROJECT = /^(workspace|link|portal):/;
const HYPHEN = /(\S+)\s+-\s+(\S+)/g;

const LONGEST = 200;

const numbersIn = (version) => version.split('.').map(Number);

function order(one, other) {
  const places = Array.from({ length: Math.max(one.length, other.length) }, (_, place) => place);
  const place = places.find((index) => (one[index] ?? 0) !== (other[index] ?? 0));
  return place === undefined ? 0 : (one[place] ?? 0) - (other[place] ?? 0);
}

const next = (numbers) => [...numbers.slice(0, -1), numbers.at(-1) + 1];
const isBetween = (version, from, end) => order(version, from) >= 0 && order(version, end) < 0;

function endOfCaret(numbers) {
  const firstUsed = numbers.findIndex((number) => number > 0);
  return next(firstUsed === -1 ? numbers : numbers.slice(0, firstUsed + 1));
}

const isCaret = (version, wanted) => isBetween(version, wanted, endOfCaret(wanted));
const isTilde = (version, wanted) => isBetween(version, wanted, next(wanted.slice(0, 2)));

const NODE_SIGNS = {
  '=': (version, wanted) => isBetween(version, wanted, next(wanted)),
  '^': isCaret,
  '~': isTilde,
  '>=': (version, wanted) => order(version, wanted) >= 0,
  '<=': (version, wanted) => order(version, next(wanted)) < 0,
  '>': (version, wanted) => order(version, next(wanted)) >= 0,
  '<': (version, wanted) => order(version, wanted) < 0,
};

const isEqual = (version, wanted, isStart) =>
  isStart ? isBetween([...version, ...wanted.map(() => 0)], wanted, next(wanted)) : order(version, wanted) === 0;

const PYTHON_SIGNS = {
  '===': isEqual,
  '==': isEqual,
  '!=': (version, wanted, isStart) => !isEqual(version, wanted, isStart),
  '~=': (version, wanted) => isBetween(version, wanted, next(wanted.slice(0, -1))),
  '>=': (version, wanted) => order(version, wanted) >= 0,
  '<=': (version, wanted) => order(version, wanted) <= 0,
  '>': (version, wanted) => order(version, wanted) > 0,
  '<': (version, wanted) => order(version, wanted) < 0,
};

function nodeTest(part) {
  const [, sign = '=', wanted] = FOR_NODE.exec(part) ?? [];
  return wanted && ((version) => NODE_SIGNS[sign](version, numbersIn(wanted)));
}

function pythonTest(part) {
  const [, sign, wanted, star] = FOR_PYTHON.exec(part) ?? [];
  const isUnclear = !wanted || (sign === '~=' && !wanted.includes('.')) || (star && !['==', '!='].includes(sign));
  return !isUnclear && ((version) => PYTHON_SIGNS[sign](version, numbersIn(wanted), Boolean(star)));
}

function poetryTest(part) {
  const [, sign, wanted] = FOR_POETRY.exec(part) ?? [];
  if (wanted) {
    return (version) => (sign === '^' ? isCaret : isTilde)(version, numbersIn(wanted));
  }
  return pythonTest(/^\d/.test(part) ? `==${part}` : part);
}

function compare(alternatives, installed, testFor) {
  const tests = alternatives.map((parts) => parts.map((part) => (ANY.test(part) ? () => true : testFor(part))));
  if (!NUMBERS.test(installed) || !tests.flat().every(Boolean)) {
    return NOT_COMPARED;
  }
  const version = numbersIn(installed);
  return tests.some((parts) => parts.every((isInside) => isInside(version))) ? FITS : OTHER;
}

export function compareForNode(wanted, installed) {
  if (IN_THE_PROJECT.test(wanted)) {
    return FITS;
  }
  const range = wanted.replace(ALIAS, '').trim();
  const version = installed.replace(/\+.*$/, '');
  const exact = EXACT_FOR_NODE.exec(range)?.[1];
  if (exact || ANY.test(range)) {
    return !exact || exact === version ? FITS : OTHER;
  }
  const alternatives = range.split('||').map((part) =>
    part
      .trim()
      .replace(HYPHEN, '>=$1 <=$2')
      .replace(/([\^~<>=])\s+/g, '$1')
      .split(/\s+/),
  );
  return compare(alternatives, version, nodeTest);
}

const withoutExtras = (wanted) =>
  wanted
    .replace(/^\[[^\]]*\]/, '')
    .trim()
    .replace(/^\((.*)\)$/, '$1');
const partsOf = (text) => text.split(',').map((part) => part.trim());

export function compareForPython(wanted, installed) {
  const range = withoutExtras(wanted);
  if (range === '' || range === `==${installed}`) {
    return FITS;
  }
  return compare([partsOf(range)], range.includes('+') ? installed : installed.replace(/\+.*$/, ''), pythonTest);
}

export function compareForPoetry(wanted, installed) {
  return wanted === installed
    ? FITS
    : compare(wanted.split('||').map(partsOf), installed.replace(/\+.*$/, ''), poetryTest);
}

export function fitOf({ compare: compareWith, wanted, installed }) {
  if (!installed?.version) {
    return null;
  }
  return wanted.length > LONGEST ? NOT_COMPARED : compareWith(wanted, installed.version);
}
