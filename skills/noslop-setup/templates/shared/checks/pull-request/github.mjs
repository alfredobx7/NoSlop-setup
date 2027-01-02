import { run } from '../process.mjs';

const GITHUB =
  /^(?:https?:\/\/(?:[^@/]+@)?(?:www\.)?github\.com\/|ssh:\/\/[^@/]+@(?:ssh\.)?github\.com(?::\d+)?\/|[^@/]+@github\.com[^:/]*:)([^/]+)\/(.+?)(?:\.git)?\/?$/i;
const LONGEST_LINK = 8000;

const commandFor = () => (process.env.NOSLOP_GH ? JSON.parse(process.env.NOSLOP_GH) : ['gh']);

export async function runGh(args, options) {
  const [program, ...first] = commandFor();
  return run(program, [...first, ...args], options);
}

const gh = (folder, ...args) => runGh(args, { folder });

export function projectIn(address) {
  const [, owner, name] = GITHUB.exec(address) ?? [];
  return owner ? `${owner}/${name}` : null;
}

export const projectOn = (repository) => projectIn(repository.tryGit('config', 'remote.origin.url') ?? '');

export async function canUseGh(folder) {
  const { exitCode, startError } = await gh(folder, 'auth', 'status', '--hostname', 'github.com');
  return !startError && exitCode === 0;
}

export async function openWithGh(folder, { project, base, branch, title, bodyFile }) {
  const found = await gh(
    folder,
    'pr',
    'list',
    '--repo',
    project,
    '--head',
    branch,
    '--state',
    'open',
    '--json',
    'url,isCrossRepository',
    '--jq',
    '[.[] | select(.isCrossRepository | not)][0].url // ""',
  );
  if (found.exitCode !== 0) {
    throw new Error(`gh could not look for the pull request: ${found.stderr.trim()}`);
  }
  const url = found.stdout.trim();
  const args = url
    ? ['pr', 'edit', url, '--base', base, '--title', title, '--body-file', bodyFile]
    : ['pr', 'create', '--repo', project, '--base', base, '--head', branch, '--title', title, '--body-file', bodyFile];
  const result = await gh(folder, ...args);
  if (result.exitCode !== 0) {
    throw new Error(`gh could not save the pull request: ${result.stderr.trim()}`);
  }
  return url || result.stdout.trim().split('\n').at(-1);
}

export function linkFor({ project, base, branch, title, body }) {
  const path = `https://github.com/${project}/compare/${encodeURIComponent(base)}...${encodeURIComponent(branch)}`;
  const link = `${path}?${new URLSearchParams({ expand: '1', title, body })}`;
  return {
    link: link.length > LONGEST_LINK ? `${path}?${new URLSearchParams({ expand: '1', title })}` : link,
    hasBody: link.length <= LONGEST_LINK,
  };
}
