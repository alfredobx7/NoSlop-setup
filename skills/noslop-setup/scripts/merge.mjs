const START = '<!-- noslop:start -->';
const END = '<!-- noslop:end -->';
const RULES = new RegExp(`${START}[\\s\\S]*?${END}\\n?`);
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

export function addRules(text, rules) {
  if (text === null) {
    return rules;
  }
  const count = (mark) => text.split(mark).length - 1;
  if (count(START) !== count(END) || count(START) > 1 || (count(START) === 1 && !RULES.test(text))) {
    throw new Error(`AGENTS.md must have ${START} and ${END} once each, in that order. Nothing was changed.`);
  }
  return RULES.test(text) ? text.replace(RULES, () => rules) : `${text.trimEnd()}\n\n${rules}`;
}

const OUR_HOOK = /checks\W+hooks\W+(claude-hook|start-dashboard|run-dashboard)\.mjs/;

function mergeHooks(old, ours) {
  const hooks = { ...old };
  for (const [event, entries] of Object.entries(ours)) {
    const others = (hooks[event] ?? [])
      .map((entry) => ({ ...entry, hooks: (entry.hooks ?? []).filter(({ command }) => !OUR_HOOK.test(command ?? '')) }))
      .filter((entry) => entry.hooks.length > 0);
    hooks[event] = [...others, ...entries];
  }
  return hooks;
}

export function addClaudeSettings(text, template) {
  const old = parse(text, '.claude/settings.json');
  const ours = JSON.parse(template);
  return write(
    { ...old, attribution: { ...ours.attribution, ...old.attribution }, hooks: mergeHooks(old.hooks, ours.hooks) },
    text,
  );
}

export function addCodexHooks(text, template) {
  const old = parse(text, '.codex/hooks.json');
  return write({ ...old, hooks: mergeHooks(old.hooks, JSON.parse(template).hooks) }, text);
}
