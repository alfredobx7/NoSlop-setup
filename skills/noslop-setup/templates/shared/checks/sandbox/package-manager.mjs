import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { isRealFile } from './tar.mjs';

const VERSIONS = ['packageManager', 'devEngines'];

function parse(text) {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

const versionsIn = (value) => VERSIONS.filter((name) => value?.[name]).map((name) => [name, value[name]]);
const isPackageFile = (file) => /(^|\/)package\.json$/.test(file);

function replaceVersion(text, [name, value]) {
  return text.replace(new RegExp(`("${name}"\\s*:\\s*)"[^"]*"`), (_all, start) => `${start}${JSON.stringify(value)}`);
}

function addVersions(text, versions, { indent, newline }) {
  const lines = JSON.stringify(Object.fromEntries(versions), null, indent).split('\n').slice(1, -1).join(newline);
  return text.replace(/\s*\}(\s*)$/, (_all, end) => `,${newline}${lines}${newline}}${end}`);
}

const timesNamed = (text) => VERSIONS.map((name) => text.split(new RegExp(`"${name}"\\s*:`)).length);

function writeVersions(text, old, versions) {
  const others = Object.entries(old).filter(([name]) => !VERSIONS.includes(name));
  const wanted = Object.fromEntries([...others, ...versions]);
  const style = { indent: /^\{\r?\n([ \t]+)/.exec(text)?.[1] ?? 2, newline: text.includes('\r\n') ? '\r\n' : '\n' };
  const whole = `${JSON.stringify(wanted, null, style.indent)}\n`.replaceAll('\n', style.newline);
  const missing = versions.filter(([name]) => !old[name]);
  const replaced = versions.reduce(replaceVersion, text);
  const smallest = missing.length > 0 ? addVersions(replaced, missing, style) : replaced;
  const isRight =
    isDeepStrictEqual(parse(smallest), wanted) && isDeepStrictEqual(timesNamed(smallest), timesNamed(whole));
  return isRight ? smallest : whole;
}

export function withPackageManagerOf({ folder, files }) {
  const today = new Map(
    files
      .filter((file) => isPackageFile(file) && isRealFile(join(folder, file)))
      .map((file) => [file, versionsIn(parse(readFileSync(join(folder, file), 'utf8')))]),
  );
  const usual = [...today.values()].find((versions) => versions.length > 0) ?? [];
  return (file, content) => {
    const text = content.toString('utf8');
    const old = isPackageFile(file) ? parse(text) : null;
    const versions = versionsIn(old);
    const wanted = today.get(file) ?? (versions.length > 0 ? usual : []);
    const isSame = isDeepStrictEqual(Object.fromEntries(versions), Object.fromEntries(wanted));
    return old === null || isSame ? content : Buffer.from(writeVersions(text, old, wanted));
  };
}
