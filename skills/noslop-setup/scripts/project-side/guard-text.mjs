import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GUARD_SIGN } from '../../templates/shared/checks/hooks/hook-text.mjs';

const PROGRAM = join(dirname(fileURLToPath(import.meta.url)), 'project-guard.mjs').replaceAll('\\', '/');
const inShell = (text) => `'${text.replaceAll("'", "'\\''")}'`;

export const isGuard = (text) => Boolean(text?.includes(GUARD_SIGN));

export const MAIN_ONLY = 'main-only';

export const guardText = (name, rule = name) => `#!/bin/sh
: ${GUARD_SIGN}
program=${inShell(PROGRAM)}
if [ ! -f "$program" ]; then
  echo "Git is stopped, because the skill noslop-setup that guards this project was moved or removed. Put it back in the same folder." >&2
  exit 1
fi
exec node "$program" ${rule} "$@"
`;
