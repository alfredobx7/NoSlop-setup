import { basename } from 'node:path';
import { agentFileGroups } from './agents/agent-files.mjs';
import { envFileGroups } from './agents/env-files.mjs';
import { githubGroups } from './agents/github.mjs';
import { readCheckSettings } from './check-settings.mjs';
import { withoutSecrets } from './hide-secrets.mjs';
import { agentGroups, ourAgents, readAgents } from './hooks/agent-hooks.mjs';
import { readGitHookFiles } from './hooks/git-hook-files.mjs';
import { gitHookRows } from './hooks/git-hooks.mjs';
import { noslopHookRows, noslopHooks } from './hooks/noslop-hooks.mjs';
import { hookToolGroups, otherCheckGroups, readOtherCommands } from './other-commands/other-commands.mjs';
import { readCheckTools } from './packages/check-tools.mjs';
import { readNodePackages } from './packages/node-packages.mjs';
import { packageGroups } from './packages/package-rows.mjs';
import { readPythonPackages } from './packages/python-packages.mjs';
import { namesToAsk, programGroups } from './programs/program-rows.mjs';
import { PROGRAM_NAMES, runPrograms } from './programs/run-programs.mjs';
import { Project } from './project.mjs';
import { failedRow, group, groupsOf, once } from './rows.mjs';
import { readRunningSandboxes } from './sandbox/running/running-sandboxes.mjs';
import { sandboxGroups } from './sandbox/sandbox-rows.mjs';
import { ownRuleGroups } from './tools/own-rules.mjs';
import { settingGroups } from './tools/settings-in-force.mjs';
import { readAreas } from './tools/tool-areas.mjs';
import { areaGroups, codeToolGroups } from './tools/tool-rows.mjs';

const SECTIONS = [
  {
    id: 'hooks',
    title: 'Hooks',
    about: 'What starts by itself when git or an agent does something.',
    readers: [
      (context) => [
        group('Git hooks', 'the files that git really runs', () => gitHookRows(context)),
        group('NoSlop hooks', 'what is chosen in checks/settings.json', () => noslopHookRows(context)),
      ],
      ({ agents }) => agentGroups(agents),
      (context) =>
        areaGroups(context, ['Git hooks']).map((found) => ({ ...found, title: 'Tools that set up git hooks' })),
      hookToolGroups,
    ],
  },
  {
    id: 'tools',
    title: 'Lint, formatting, types, tests and secrets',
    about: 'The tools that look at the code. The version to the right is the one that is installed.',
    readers: [codeToolGroups, otherCheckGroups, ownRuleGroups, settingGroups],
  },
  {
    id: 'packages',
    title: 'Dependencies',
    about: 'What the project asks for, and what is really installed.',
    readers: [packageGroups],
  },
  {
    id: 'programs',
    title: 'Programs on this computer',
    about: 'What is installed on this computer, outside the project.',
    readers: [programGroups],
  },
  {
    id: 'sandbox',
    title: 'Sandbox',
    about: 'If the build and the tests run in a closed container, such as Docker.',
    readers: [({ running }) => running, sandboxGroups],
  },
  {
    id: 'agents',
    title: 'Agents and GitHub',
    about: 'What agents read, what GitHub runs, and the files with secrets.',
    readers: [agentFileGroups, githubGroups, envFileGroups],
  },
];

function contextFor(project) {
  const context = {
    project,
    agents: readAgents(project),
    settings: once(() => readCheckSettings(project)),
    gitHooks: once(() => readGitHookFiles(project)),
    node: once(() => readNodePackages(project)),
    python: once(() => readPythonPackages(project)),
    otherCommands: once(() => readOtherCommands(project)),
    checkTools: once(() => readCheckTools(project)),
  };
  return {
    ...context,
    ourAgents: () => ourAgents(context.agents),
    noslop: once(() => noslopHooks({ ...context, ourAgents: () => ourAgents(context.agents) })),
    tools: once(() => readAreas(project, context.settings())),
  };
}

export async function readEnvironment(repository) {
  const project = new Project(repository);
  const known = contextFor(project);
  const [programs, running] = await Promise.all([
    runPrograms(project, namesToAsk(known, PROGRAM_NAMES)),
    readRunningSandboxes(project).catch((error) => [
      group('Sandboxes on this computer', '', () => [failedRow('Sandboxes', error)]),
    ]),
  ]);
  const branch = project.repository.tryGit('branch', '--show-current') || 'no branch';
  const context = { ...known, programs, running };
  const read = SECTIONS.map(({ readers, ...section }) => ({
    ...section,
    groups: readers.flatMap((reader) => groupsOf(section.title, () => reader(context))),
  }));
  const { sections, problem } = await withoutSecrets(project.repository, read);
  return {
    project: basename(project.folder),
    folder: project.folder,
    branch,
    readAt: new Date(),
    secretsProblem: problem,
    sections,
  };
}
