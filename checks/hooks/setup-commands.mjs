export async function maySetUpOnHost(input, fs, path) {
  const withGit = (folder) =>
    fs.existsSync(path.join(folder, '.git')) || path.dirname(folder) === folder
      ? folder
      : withGit(path.dirname(folder));
  const root = withGit(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  const file = path.join(root, '.git', 'noslop', 'lock.json');
  if (!fs.existsSync(file)) return false;
  const lock = JSON.parse(fs.readFileSync(file, 'utf8'));
  const { pathToFileURL } = await import('node:url');
  const { maySetUp } = await import(pathToFileURL(path.join(lock.scripts, 'early-lock', 'may-set-up.mjs')).href);
  return maySetUp(input, { ...lock, root });
}
