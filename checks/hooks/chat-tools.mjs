export function mayUseOnHost(input, fs, path) {
  const given = input.tool_input ?? {};
  const cwd = input.cwd ?? process.cwd();
  const open = [
    ...['ToolSearch', 'WebSearch', 'WebFetch', 'Skill', 'AskUserQuestion', 'EnterPlanMode', 'ExitPlanMode'],
    ...['TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'TaskOutput', 'TaskStop'],
    ...[
      'mcp__noslop__build',
      'mcp__noslop__queue',
      'mcp__noslop__cancel',
      'mcp__noslop__status',
      'mcp__noslop__terminal',
      'mcp__noslop__rules',
    ],
  ];
  const commands = [
    ...['git status', 'git diff', 'git diff --stat', 'git branch'],
    ...['git log --oneline -20', 'git fetch origin'],
  ];
  const secret =
    /^(\.env(rc|\..+)?|.+\.(env|pem|key|p12|pfx|kdbx|keystore|jks|tfvars|tfstate)|id_(rsa|dsa|ecdsa|ed25519)|\.(ssh|aws|gnupg|kube|docker|azure|npmrc|netrc|pypirc|pgpass|git-credentials|claude\.json|credentials.*)|_netrc|auth\.json|hosts\.yml|(credentials?|secrets?)(\.(json|ya?ml|toml|ini|txt))?)$/;
  const example = /^\.env\.(example|sample|template|dist)$/;
  const instruction = /^(agents|claude|gemini|skill|copilot-instructions|conventions)([.-].*)?\.md$/;
  const closed = ['checks', 'skills', 'agents', 'commands', 'rules', 'prompts', 'hooks'];
  const searchable = /^(?!!)[^{}\s,]*\*\.(\w+|\{[\w,]+\})$/;
  const code = 'js jsx mjs cjs ts tsx mts cts css scss html vue svelte py md'.split(' ');
  const slashed = (place) => place.split(path.sep).join('/');
  const partsOf = (place) => slashed(place).toLowerCase().split('/').filter(Boolean);
  const isUsable = (place) =>
    !slashed(place).slice(2).includes(':') && !partsOf(place).some((part) => /[. ]$/.test(part));
  const isPlain = (place) =>
    typeof place === 'string' &&
    place === place.trim() &&
    !/^(~|[/]{2})/.test(slashed(place)) &&
    isUsable(path.resolve(cwd, place));
  const realPlace = (place) => {
    const wanted = path.resolve(cwd, place);
    const missing = [];
    let found = wanted;
    while (!fs.lstatSync(found, { throwIfNoEntry: false })) {
      if (path.dirname(found) === found) throw new Error('This drive does not exist.');
      missing.unshift(path.basename(found));
      found = path.dirname(found);
    }
    return path.join(fs.realpathSync.native(found), ...missing);
  };
  const withParents = (folder) => {
    const parent = path.dirname(folder);
    return parent === folder ? [folder] : [folder, ...withParents(parent)];
  };
  const start = realPlace(process.env.CLAUDE_PROJECT_DIR || cwd);
  const root = withParents(start).find((folder) => fs.existsSync(path.join(folder, '.git'))) ?? start;
  const insideProject = (place) => {
    const inside = path.relative(root, realPlace(place));
    return inside.split(path.sep)[0] === '..' || path.isAbsolute(inside) ? null : inside;
  };
  const isSecret = (place) => {
    const parts = partsOf(place);
    const isGitConfig = parts.includes('.git') && /^config(\.worktree)?$/.test(parts.at(-1));
    return parts[0] === 'proc' || isGitConfig || parts.some((part) => secret.test(part) && !example.test(part));
  };
  const mayRead = (place) =>
    isPlain(place) && [path.resolve(cwd, place), realPlace(place)].every((one) => isUsable(one) && !isSecret(one));
  const isCodeGlob = (glob) => {
    const endings = searchable.exec(glob)?.[1].split(/[{},]/).filter(Boolean) ?? [];
    return endings.length > 0 && endings.every((ending) => code.includes(ending));
  };
  const maySearch = ({ path: place = '.', glob, type }) => {
    if (!mayRead(place) || insideProject(place) === null) return false;
    const isInGit = partsOf(realPlace(place)).includes('.git');
    const isNarrow = glob !== undefined || type !== undefined || !fs.statSync(realPlace(place)).isDirectory();
    const isCode = (glob === undefined || isCodeGlob(glob)) && (type === undefined || code.includes(type));
    return !isInGit && isNarrow && isCode;
  };
  const mayList = ({ path: place = '.', pattern }) => isPlain(place) && isPlain(pattern);
  const isNamedIn = (folder, file) =>
    ['AGENTS.md', 'CLAUDE.md', 'CLAUDE.local.md', 'GEMINI.md'].some((name) => {
      const instructions = path.join(folder, name);
      const named = slashed(path.relative(folder, file)).toLowerCase();
      return fs.existsSync(instructions) && fs.readFileSync(instructions, 'utf8').toLowerCase().includes(named);
    });
  const isNamedInInstructions = (file) =>
    withParents(path.dirname(file)).some((folder) => insideProject(folder) !== null && isNamedIn(folder, file));
  const isDocument = (place) => {
    const inside = isPlain(place) ? insideProject(place) : null;
    if (!inside || inside.includes('~')) return false;
    const parts = partsOf(inside);
    return (
      /\.(md|rst)$/.test(parts.at(-1)) &&
      !instruction.test(parts.at(-1)) &&
      !parts.some((part) => part.startsWith('.') || closed.includes(part)) &&
      !isNamedInInstructions(realPlace(place))
    );
  };
  const filesOfPatch = (patch) => {
    const marks = patch
      .split(/\r?\n/)
      .filter((line) => /^\s*\*\*\* (?!(Begin|End) Patch\s*$|End of File\s*$)/.test(line));
    return marks.map((line) => /^\s*\*\*\* (?:(?:Add|Update|Delete) File|Move to): (.+)$/.exec(line)?.[1].trim());
  };
  const rules = {
    Read: () => mayRead(given.file_path ?? '.'),
    Glob: () => mayList(given),
    Grep: () => maySearch(given),
    Agent: () => given.isolation === undefined,
    Task: () => given.isolation === undefined,
    Write: () => isDocument(given.file_path),
    Edit: () => isDocument(given.file_path),
    MultiEdit: () => isDocument(given.file_path),
    Bash: () => commands.includes(given.command?.trim()),
    PowerShell: () => commands.includes(given.command?.trim()),
    apply_patch: () => {
      const files = filesOfPatch(given.command ?? '');
      return files.length > 0 && files.every(isDocument);
    },
  };
  return open.includes(input.tool_name) || (Object.hasOwn(rules, input.tool_name) && rules[input.tool_name]());
}
