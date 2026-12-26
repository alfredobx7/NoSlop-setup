import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export function makeNewFile(path, content) {
  mkdirSync(dirname(path), { recursive: true });
  const isFromEarlierRun = existsSync(path);
  try {
    writeFileSync(path, content, { flag: 'wx' });
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') {
      return false;
    }
    const couldNotOpen = error.syscall === 'open';
    const isMadeByThisRun = !isFromEarlierRun && !couldNotOpen;
    if (isMadeByThisRun) {
      rmSync(path, { force: true });
    }
    throw error;
  }
}
