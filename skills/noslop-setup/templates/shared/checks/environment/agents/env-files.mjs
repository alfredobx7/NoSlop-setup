import { group, nothing, ON, PROBLEM, row } from '../rows.mjs';

const ENV_FILE = /(^|\/)\.env(\.[^/]+)?$/;
const TEMPLATE = /\.(example|sample|template|dist|defaults?)$/;

function ignoredFiles(project) {
  const answer = project.repository.git('ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory');
  return answer.split('\0').filter((file) => ENV_FILE.test(file));
}

function notIgnoredRow(file) {
  return TEMPLATE.test(file)
    ? row(file, ON, { summary: 'A template without real values, so git may have it', source: file })
    : row(file, PROBLEM, {
        summary: 'Git does not ignore this file, so its secrets can end up on GitHub. Add it to .gitignore',
        source: file,
      });
}

export const envFileGroups = ({ project }) => [
  group('.env files', 'only the names, because they hold secrets. This page never opens them', () => {
    const rows = [
      ...ignoredFiles(project).map((file) => row(file, ON, { summary: 'Git ignores it', source: file })),
      ...project
        .files()
        .filter((file) => ENV_FILE.test(file))
        .map(notIgnoredRow),
    ];
    return rows.length > 0 ? rows : [nothing('No .env files', 'There are none in the project')];
  }),
];
