export async function maySetUpOnHost(input, fs, path) {
  const withGit = (folder) =>
    fs.existsSync(path.join(folder, '.git')) || path.dirname(folder) === folder
      ? folder
      : withGit(path.dirname(folder));
  const root = withGit(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  const { pathToFileURL } = await import('node:url');
  const states = [
    ['lock.json', 'may-set-up.mjs', 'maySetUp'],
    ['opened.json', 'may-write-code.mjs', 'mayWriteCode'],
  ];
  for (const [name, program, may] of states) {
    const file = path.join(root, '.git', 'noslop', name);
    if (!fs.existsSync(file)) continue;
    const state = JSON.parse(fs.readFileSync(file, 'utf8'));
    const rules = await import(pathToFileURL(path.join(state.scripts, 'early-lock', program)).href);
    if (rules[may](input, { ...state, root })) return true;
  }
  return false;
}
