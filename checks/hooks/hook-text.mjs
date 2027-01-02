export const OURS = ['pre-commit', 'pre-merge-commit', 'commit-msg', 'pre-push'];
export const SIGN = 'NoSlop';
export const GUARD_SIGN = `${SIGN} guards this project`;
const ADVICE =
  'This branch does not have the NoSlop checks, so git is stopped. Bring them in first: git merge <main branch>';

const whenMissing = (name) => (OURS.includes(name) ? `  echo "${ADVICE}" >&2\n  exit 1` : '  exit 0');

export const hookText = (name, path) => `#!/bin/sh
: ${SIGN}
checks="$(git rev-parse --show-toplevel)/${path}"
if [ ! -f "$checks" ]; then
${whenMissing(name)}
fi
exec node "$checks" ${name} "$@"
`;
