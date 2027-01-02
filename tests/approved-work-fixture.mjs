import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { saveReceipt } from '../skills/noslop-setup/templates/shared/checks/receipt.mjs';
import { saveHandoff } from '../skills/noslop-setup/templates/shared/checks/gatekeeper/handoff-record.mjs';
import { activeCopy } from './active-copy-fixture.mjs';

export const MESSAGE = "Add a sum\n\n## What's new\n\nThe game has a sum.\n\n## Why\n\nPlayers asked for it.\n";
export const PULL_REQUEST = 'https://github.com/someone/project/pull/7';
const ADDRESS = 'https://github.com/someone/project.git';

const FAKE_GH = `
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const [root, ...args] = process.argv.slice(2);
const at = args.indexOf('--body-file');
appendFileSync(join(root, 'gh.jsonl'), JSON.stringify({ args, body: at < 0 ? null : readFileSync(args[at + 1], 'utf8') }) + '\\n');
if (args[0] === 'auth') process.exitCode = existsSync(join(root, 'no-gh')) ? 1 : 0;
if (args[1] === 'create') {
  if (existsSync(join(root, 'gh-fails'))) process.exitCode = 1;
  else console.log('${PULL_REQUEST}');
}
`;

const NOTHING = { minor: [], protectedFiles: [] };

export function approve(box, name, files, { message = MESSAGE, record = NOTHING, lookAt = [] } = {}) {
  const { repo, folder } = box;
  repo.git('update-ref', 'refs/remotes/origin/main', 'setup/noslop');
  repo.git('switch', '--quiet', '-c', name);
  for (const [file, text] of Object.entries(files)) {
    const path = join(folder, file);
    if (text === null) rmSync(path);
    else {
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, text);
    }
    repo.git('add', '--force', '--all', '--', file);
  }
  repo.gitWithInput(message, '-c', 'core.hooksPath=/dev/null', 'commit', '--quiet', '--cleanup=verbatim', '--file=-');
  const commit = repo.commitOf('HEAD');
  repo.git('switch', '--quiet', 'setup/noslop');
  const checks = [{ name: 'Tests', state: 'passed', summary: 'exit code 0' }];
  saveReceipt(repo, repo.treeOf(commit), { commit, checks, lookAt });
  if (record) saveHandoff(repo, name, { commit, ...record });
  return commit;
}

export function copyOnGitHub(t, files) {
  const box = activeCopy(t, files, ['protect-main', 'ai-names', 'check-push']);
  const origin = join(box.home, 'origin.git');
  const { project } = box;
  project.git('init', '--quiet', '--bare', origin);
  project.git('remote', 'add', 'origin', ADDRESS);
  const config = `[url "${origin.replaceAll('\\', '/')}"]\n\tinsteadOf = ${ADDRESS}\n`;
  writeFileSync(join(box.home, '.gitconfig'), config);
  project.git('push', '--quiet', origin, 'main');
  const gh = join(box.home, 'fake-gh.mjs');
  writeFileSync(gh, FAKE_GH);
  const before = process.env.NOSLOP_GH;
  process.env.NOSLOP_GH = JSON.stringify([process.execPath, gh, box.home]);
  t.after(() => {
    if (before === undefined) delete process.env.NOSLOP_GH;
    else process.env.NOSLOP_GH = before;
  });
  const onOrigin = (...args) => project.git('--git-dir', origin, ...args);
  return { ...box, origin, onOrigin };
}

export const CODE = { 'src/sum.js': 'export const sum = (a, b) => a + b;\n', 'tests/sum.test.js': 'sum\n' };
export const ghCalls = ({ home }) =>
  existsSync(join(home, 'gh.jsonl'))
    ? readFileSync(join(home, 'gh.jsonl'), 'utf8').trim().split('\n').map(JSON.parse)
    : [];
export const filesOf = (git, revision) => git('ls-tree', '-r', '--name-only', revision).split('\n');
