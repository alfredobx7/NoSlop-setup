import { createHash } from 'node:crypto';

const keyOf = ({ file, rule }) => `${file}\n${rule}`;

export const fingerprint = (code) => createHash('sha256').update(code).digest('hex').slice(0, 16);

function groupBy(list, key) {
  const groups = new Map();
  for (const item of list) {
    groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  }
  return groups;
}

function onUnknownLines(findings, old) {
  const known = new Map([...groupBy(old, ({ line }) => line)].map(([line, list]) => [line, list.length]));
  return findings.filter(({ code }) => {
    const left = known.get(fingerprint(code)) ?? 0;
    known.set(fingerprint(code), left - 1);
    return left <= 0;
  });
}

export const withoutCode = (findings) =>
  findings.map(({ file, rule, code, stops }) => ({ file, rule, stops, line: fingerprint(code) }));

export function compareFindings(findings, oldFindings, renames = new Map()) {
  const old = groupBy(
    oldFindings.map((finding) => ({ ...finding, file: renames.get(finding.file) ?? finding.file })),
    keyOf,
  );
  const result = { added: [], swapped: [] };
  for (const [key, group] of groupBy(findings, keyOf)) {
    const before = old.get(key) ?? [];
    const unknown = onUnknownLines(group, before);
    const extra = Math.max(0, group.length - before.length);
    result.added.push(...unknown.slice(0, extra));
    result.swapped.push(...unknown.slice(extra));
  }
  return result;
}
