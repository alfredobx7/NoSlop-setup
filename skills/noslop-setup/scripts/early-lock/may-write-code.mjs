import { existsSync, lstatSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { filesOfPatch } from '../../templates/shared/checks/hooks/patch-files.mjs';

export const MOST_MINUTES = 30;
const MINUTE = 60_000;
const OPEN_DOT_FILES = ['.gitignore', '.gitattributes', '.editorconfig', '.nvmrc', '.env.example'];
const TEXT = /\.(md|mdc|markdown|rst)$/;
const STARTS_BY_ITSELF = /\.(bat|cmd|com|cpl|exe|hta|lnk|msc|msi|pif|ps1|psm1|reg|scr|vbe|vbs|wsf|wsh|url)$/;
const NAME_OF_A_PROGRAM =
  /^(bash|claude|codex|docker|gh|git|node|npm|npx|pnpm|powershell|pwsh|sbx|sh)(\.(js|jse|sh))?$/;
const HIDDEN = /[\p{C}\p{Zl}\p{Zp}]|(?! )\p{Zs}/u;
const SECRET =
  /^(.+\.(env|pem|key|p12|pfx|kdbx|keystore|jks|tfvars|tfstate)|id_(rsa|dsa|ecdsa|ed25519)|auth\.json|(credentials?|secrets?)(\.(json|ya?ml|toml|ini|txt))?)$/;

export const isOpenAt = (until, now) => Number.isFinite(until) && until > now && until - now <= MOST_MINUTES * MINUTE;

function realPlace(place) {
  if (lstatSync(place, { throwIfNoEntry: false })) return realpathSync.native(place);
  const parent = dirname(place);
  if (parent === place) throw new Error('This drive does not exist.');
  return join(realPlace(parent), basename(place));
}

const partsInside = (folder, place) => {
  const inside = relative(realpathSync.native(folder), place);
  return inside === '' || isAbsolute(inside) || inside.split(sep)[0] === '..' ? null : inside.toLowerCase().split(sep);
};

const isIn = (folder, place) =>
  relative(realpathSync.native(folder), place) === '' || partsInside(folder, place) !== null;

function isCode(parts) {
  const name = parts.at(-1);
  const folders = parts.slice(0, -1);
  return (
    !parts.some((part) => /[:~]|[. ]$/.test(part)) &&
    !folders.some((folder) => folder.startsWith('.') || folder === 'node_modules') &&
    !['checks', 'node_modules'].includes(parts[0]) &&
    (!name.startsWith('.') || OPEN_DOT_FILES.includes(name)) &&
    !STARTS_BY_ITSELF.test(name) &&
    !NAME_OF_A_PROGRAM.test(name) &&
    !TEXT.test(name) &&
    !SECRET.test(name)
  );
}

function mayWrite(place, { cwd, root, scripts, closed }) {
  if (typeof place !== 'string' || HIDDEN.test(place) || place !== place.trim() || /^(~|[\\/]{2})/.test(place)) {
    return false;
  }
  const wanted = resolve(cwd, place);
  const real = realPlace(wanted);
  if ([dirname(scripts), ...closed].some((folder) => existsSync(folder) && isIn(folder, real))) return false;
  return [wanted.replace(resolve(root), realpathSync.native(root)), real].every((one) => {
    const parts = partsInside(root, one);
    return parts !== null && isCode(parts);
  });
}

const FILES_OF = {
  Write: ({ file_path: file }) => [file],
  Edit: ({ file_path: file }) => [file],
  MultiEdit: ({ file_path: file }) => [file],
  apply_patch: ({ command = '' }) => filesOfPatch(command),
};

export function mayWriteCode({ tool_name: tool, tool_input: given = {}, cwd }, { root, scripts, until, closed = [] }) {
  if (!isOpenAt(until, Date.now()) || !Object.hasOwn(FILES_OF, tool)) return false;
  const files = FILES_OF[tool](given);
  return files.length > 0 && files.every((file) => mayWrite(file, { cwd: cwd ?? root, root, scripts, closed }));
}
