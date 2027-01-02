import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const setupIn = (folder) => JSON.parse(readFileSync(join(folder, '.git/noslop/setup.json'), 'utf8'));
