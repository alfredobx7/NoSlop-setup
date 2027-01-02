import { isDeepStrictEqual } from 'node:util';

const START = '<!-- noslop:start -->';
const END = '<!-- noslop:end -->';
const RULES = new RegExp(`${START}[\\s\\S]*?${END}(?:\\r?\\n)?`);
const BYTE_ORDER_MARK = /^\uFEFF/;

export function parse(text, file) {
  let value;
  try {
    value = JSON.parse((text ?? '{}').replace(BYTE_ORDER_MARK, ''));
  } catch (error) {
    throw new Error(`${file} could not be read, so nothing was changed: ${error.message}`, { cause: error });
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${file} could not be used, so nothing was changed: it must hold an object.`);
  }
  return value;
}

export function write(value, old) {
  const indent = /^\{\r?\n([ \t]+)/.exec(old ?? '')?.[1] ?? 2;
  const text = `${JSON.stringify(value, null, indent)}\n`;
  return old?.includes('\r\n') ? text.replaceAll('\n', '\r\n') : text;
}

export function addLines(text, lines) {
  const old = text ?? '';
  const plain = (line) => line.trim().replace(/^\//, '').replace(/\/$/, '');
  const has = new Set(old.split(/\r?\n/).map(plain));
  const missing = lines.filter((line) => !has.has(plain(line)));
  return missing.length === 0 ? old : `${old}${old === '' || old.endsWith('\n') ? '' : '\n'}${missing.join('\n')}\n`;
}

export function addPackages(text, packages) {
  const old = parse(text, 'package.json');
  const known = { ...old.dependencies, ...old.devDependencies };
  const missing = Object.entries(packages).filter(([name]) => !(name in known));
  const pnpm =
    '@ast-grep/cli' in packages
      ? {
          pnpm: {
            ...old.pnpm,
            onlyBuiltDependencies: [...new Set([...(old.pnpm?.onlyBuiltDependencies ?? []), '@ast-grep/cli'])],
          },
        }
      : {};
  return write(
    {
      ...(text === null ? { private: true } : {}),
      ...old,
      scripts: { check: 'node checks/check.mjs', ...old.scripts },
      devDependencies: { ...old.devDependencies, ...Object.fromEntries(missing) },
      ...pnpm,
    },
    text,
  );
}

export function addRules(text, given) {
  if (text === null) {
    return given;
  }
  const isWindows = text.includes('\r\n');
  const rules = isWindows ? given.replaceAll(/\r?\n/g, '\r\n') : given;
  const count = (mark) => text.split(mark).length - 1;
  if (count(START) !== count(END) || count(START) > 1 || (count(START) === 1 && !RULES.test(text))) {
    throw new Error(`AGENTS.md must have ${START} and ${END} once each, in that order. Nothing was changed.`);
  }
  return RULES.test(text)
    ? text.replace(RULES, () => rules)
    : `${text.trimEnd()}${isWindows ? '\r\n\r\n' : '\n\n'}${rules}`;
}

const EARLY_GUARD = /The agent is locked while NoSlop is being set up/;
const LASTING_GUARD = /Direct host tools are blocked by NoSlop/;
const OUR_HOOK =
  /Direct host tools are blocked by NoSlop|checks\W+hooks\W+(claude-hook|start-dashboard|run-dashboard)\.mjs/;

function mergeHooks(old = {}, ours) {
  const events = [...new Set([...Object.keys(old), ...Object.keys(ours)])];
  const replacesEarlyGuard = LASTING_GUARD.test(JSON.stringify(ours));
  const isOurs = ({ command = '' }) => OUR_HOOK.test(command) || (replacesEarlyGuard && EARLY_GUARD.test(command));
  const entriesFor = (event) => {
    const others = (old[event] ?? [])
      .map((entry) => ({ ...entry, hooks: (entry.hooks ?? []).filter((hook) => !isOurs(hook)) }))
      .filter((entry) => entry.hooks.length > 0);
    return [...others, ...(ours[event] ?? [])];
  };
  return Object.fromEntries(
    events.map((event) => [event, entriesFor(event)]).filter(([, entries]) => entries.length > 0),
  );
}

function withHooks({ hooks: old, ...rest }, ours) {
  const hooks = mergeHooks(old, ours);
  return Object.keys(hooks).length > 0 ? { ...rest, hooks } : rest;
}

export function addClaudeSettings(text, ours, defaults) {
  const { attribution: old, ...rest } = parse(text, '.claude/settings.json');
  const isOnlyOurs = isDeepStrictEqual(old, defaults);
  const attribution = ours.attribution ? { ...ours.attribution, ...old } : isOnlyOurs ? undefined : old;
  return write({ ...(attribution ? { attribution } : {}), ...withHooks(rest, ours.hooks) }, text);
}

export const addCodexHooks = (text, ours) => write(withHooks(parse(text, '.codex/hooks.json'), ours.hooks), text);
