import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { endLock } from '../skills/noslop-setup/scripts/early-lock/early-lock.mjs';
import { Repository } from '../skills/noslop-setup/templates/shared/checks/git.mjs';

export function openLockAsUser(folder) {
  if (existsSync(join(folder, '.git', 'noslop', 'lock.json'))) endLock(new Repository(folder));
}
