import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { separateCopy } from './separate-copy.mjs';

export function writeWhole(path, text) {
  mkdirSync(dirname(path), { recursive: true });
  const unfinished = `${path}.${process.pid}.unfinished`;
  writeFileSync(unfinished, text);
  renameSync(unfinished, path);
}

export function writeWhileOthersRead(path, text) {
  try {
    writeWhole(path, text);
  } catch {
    rmSync(`${path}.${process.pid}.unfinished`, { force: true });
    writeFileSync(path, text);
  }
}

export function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

export function copyFiles(from, to, files) {
  files.filter((name) => existsSync(join(from, name))).forEach(separateCopy(from, to));
}
