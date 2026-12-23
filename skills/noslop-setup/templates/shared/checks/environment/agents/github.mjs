import { shorten } from '../tools/tool-settings.mjs';
import { areaGroups } from '../tools/tool-rows.mjs';
import { detail, failedRow, group, nothing, ON, row } from '../rows.mjs';
import { parseYamlPages } from '../yaml.mjs';

const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const SHOWN_AS_FILES = 'GitHub Actions';

function nameOf(text, file) {
  try {
    const { name } = parseYamlPages(text)[0] ?? {};
    return typeof name === 'string' && name !== '' ? name : file;
  } catch {
    return file;
  }
}

function workflowRow(project, file) {
  try {
    const text = project.read(file);
    return row(nameOf(text, file), ON, {
      summary: file,
      source: file,
      details: [detail('The whole file', shorten(text))],
    });
  } catch (error) {
    return failedRow(file, error);
  }
}

function workflowRows(project) {
  const files = project.files().filter((file) => WORKFLOW.test(file));
  return files.length > 0
    ? files.map((file) => workflowRow(project, file))
    : [nothing('No workflows', 'There is nothing in .github/workflows')];
}

function alertGroup(context) {
  const [found] = areaGroups(context, ['Alerts about unsafe packages']);
  return (
    found ??
    group('Alerts about unsafe packages', '', () => [
      nothing('No alerts', 'Neither Dependabot nor Renovate is set up in the project'),
    ])
  );
}

export function githubGroups(context) {
  const servers = areaGroups(context, ['Checks on a server']).map(({ rows, ...other }) => ({
    ...other,
    rows: rows.filter(({ name }) => name !== SHOWN_AS_FILES),
  }));
  return [
    group('Workflows on GitHub', 'this page cannot see if they pass, or if GitHub protects the main branch', () =>
      workflowRows(context.project),
    ),
    ...servers.filter(({ rows }) => rows.length > 0),
    alertGroup(context),
  ];
}
