import { straighten } from './yaml-tree.mjs';

const TARGETS = /^([^\s:=#][^:=#]*):(?!:?=)[^;]*(?:;(.*))?$/;
const RECIPE = /^@?([A-Za-z_][\w-]*)(?:\s(?:"[^"]*"|'[^']*'|[^:"'])*)?:(?!=)/;

function recipesIn(text, header, inside) {
  const recipes = [];
  for (const line of text.replace(/\\\r?\n\s*/g, ' ').split(/\r?\n/)) {
    const [, names, first] = header.exec(line) ?? [];
    if (names) {
      recipes.push({ names: names.trim().split(/\s+/), lines: first ? [first.trim()] : [] });
    } else if (inside.test(line)) {
      recipes.at(-1)?.lines.push(line);
    }
  }
  return recipes
    .map(({ names, lines }) => ({ names, command: straighten(lines) }))
    .filter(({ command }) => command !== '')
    .flatMap(({ names, command }) => names.map((name) => ({ name, command })));
}

export const readMakefile = (text) => recipesIn(text, TARGETS, /^\t/);
export const readJustfile = (text) => recipesIn(text, RECIPE, /^\s/);
