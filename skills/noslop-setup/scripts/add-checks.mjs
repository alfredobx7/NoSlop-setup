import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { Repository } from '../templates/shared/checks/git.mjs';
import { personalChoices } from '../templates/shared/checks/personal-settings.mjs';
import { readSetup } from './flow/record.mjs';
import { GIT, HOOK_NAMES, hooksIn } from '../templates/shared/checks/hooks/catalog.mjs';
import { KINDS } from './programs.mjs';
import { chooseTools, usesRuff } from './chosen-tools.mjs';
import { AGENT_NAMES, dashboardNote } from './agent-hooks.mjs';
import { demandLock, keepGuardsOutOfGit } from './early-lock/early-lock.mjs';
import { readConsent, readConsentOr } from './consent.mjs';
import { forTheProject, isPersonal, savePersonalSandbox } from './personal-choices.mjs';
import {
  hasPrivateTools,
  ignoreInCopy,
  needsOwnRuff,
  planFiles,
  settingsElsewhere,
  writeFiles,
} from './project-files.mjs';
import { CHECKS, filesInChecks, olderChecks } from './update/check-files.mjs';
import { addToList } from './update/installed-files.mjs';

const HELP = `Usage: node add-checks.mjs --for web,typescript,python --tests "<command>" --test-file "<command>" [options]

Adds the NoSlop checks to a project. Files that already exist are never changed, except for added lines.
It adds only the hooks and agents that the user said yes to in the step "consent" of flow.mjs, and stops before that.

  --for <kinds>           What the project has: ${KINDS.join(', ')}. "web" is JavaScript, CSS and HTML.
  --tests <command>       Runs every test, such as "node --test".
  --test-file <command>   Runs one test file when its name is added, such as "node --test".
  --build <command>       Builds the project.
  --project <folder>      The default is the current folder.
  --base <branch>         What changes are compared with. The default is origin/main.
  --github                Also check every pull request on GitHub: lint, tests, and a warning above 400 lines of code. Ask the user first.
  --tools <names>         Only the tools the user said yes to: biome, typescript, ruff, pyright, ast-grep, gitleaks,
                          biome-format, ruff-format, or none.
                          Without it, every tool for --for is added.
  --own-check <n>=<c>     A lint command the project already has: "Project lint=npm run lint". Can be repeated.
  --own-hooks <folder>    The project's own git hooks, such as .githooks. They run before ours.
  --list                  Only show what would be added, extended or left alone. Works before the yes, and then shows every hook.
  --sandbox-image <name>  The image of the sandbox, such as node:22. The usual one for the lock file is the default.
  --sandbox-setup <c>     Runs once as root in the image, such as "apt-get update && apt-get install -y git".
  --sandbox-install <c>   Installs the packages in the image, such as "npm ci".
  --screenshots           Visible changes need images. Try node checks/screenshot.mjs --test first.`;

function isOwnCopy(project) {
  const setup = readSetup(new Repository(project));
  return Boolean(setup?.draft && setup.where);
}

const EVERYTHING = { hooks: HOOK_NAMES, agents: AGENT_NAMES, sandbox: 'docker' };

function readOptions() {
  const { values } = parseArgs({
    options: {
      for: { type: 'string' },
      tools: { type: 'string' },
      tests: { type: 'string' },
      'test-file': { type: 'string' },
      build: { type: 'string' },
      project: { type: 'string', default: '.' },
      base: { type: 'string' },
      github: { type: 'boolean' },
      'own-check': { type: 'string', multiple: true, default: [] },
      list: { type: 'boolean' },
      'own-hooks': { type: 'string' },
      'sandbox-image': { type: 'string' },
      'sandbox-setup': { type: 'string' },
      'sandbox-install': { type: 'string' },
      screenshots: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  const kinds = values.for?.split(',') ?? [];
  const unknown = kinds.filter((kind) => !KINDS.includes(kind));
  if (values.help || kinds.length === 0 || !values.tests || !values['test-file'] || unknown.length > 0) {
    throw new Error(unknown.length > 0 ? `Unknown: ${unknown.join(', ')}\n\n${HELP}` : HELP);
  }
  const project = resolve(values.project);
  if (!existsSync(resolve(project, '.git'))) {
    throw new Error(`${project} is not the top folder of a git repository. Run git init there first.`);
  }
  const tools = chooseTools(kinds, values.tools);
  if (tools.length === 0 && values['own-check'].length === 0) {
    throw new Error(
      'With "--tools none", at least one --own-check is needed. Without any check, every push would be green.',
    );
  }
  return {
    ...values,
    ...(values.list ? readConsentOr(EVERYTHING, project) : readConsent(project)),
    kinds,
    project,
    isCopy: isOwnCopy(project),
    tools,
    toolsAreChosen: values.tools !== undefined,
  };
}

const INSTALL = {
  'package-lock.json': 'npm install',
  'yarn.lock': 'yarn install',
  'bun.lock': 'bun install',
  'bun.lockb': 'bun install',
};

const installCommand = (project) =>
  INSTALL[Object.keys(INSTALL).find((file) => existsSync(resolve(project, file)))] ?? 'pnpm install';

function nextSteps(options) {
  const { project, tools } = options;
  const versions = JSON.parse(readFileSync(new URL('../templates/versions.json', import.meta.url), 'utf8'));
  return [
    ...(existsSync(resolve(project, 'package.json')) ? [installCommand(project)] : []),
    ...(hasPrivateTools(options) ? ['node checks/install-tools.mjs'] : []),
    ...(usesRuff(tools) && !needsOwnRuff(options)
      ? [
          `${existsSync(resolve(project, 'poetry.lock')) ? 'poetry add --group dev' : 'uv add --dev'} ruff==${versions.python.ruff}`,
        ]
      : []),
    ...(hooksIn(options.hooks, GIT).length > 0 ? ['node checks/hooks/turn-on.mjs'] : []),
    ...(tools.some((name) => name.endsWith('-format')) ? ['node checks/format.mjs'] : []),
    'node checks/screenshot.mjs --test',
  ]
    .map((command) => `  ${command}`)
    .join('\n')
    .concat(`\n\nRun them in ${project}.`);
}

function keepSandboxHere({ project, sandbox, ...options }) {
  const repository = new Repository(project);
  const { records } = readSetup(repository);
  const isNew = !records.checks && !records.consent.ownSandbox;
  const given = {
    image: options['sandbox-image'],
    setup: options['sandbox-setup'],
    install: options['sandbox-install'],
  };
  savePersonalSandbox(repository, sandbox, given, isNew ? undefined : personalChoices(repository).sandbox);
}

function shortList(files) {
  const inChecks = files.filter((file) => file.startsWith('checks/'));
  return [
    ...files.filter((file) => !inChecks.includes(file)),
    ...(inChecks.length > 0 ? [`checks/ (${inChecks.length} files)`] : []),
  ]
    .map((file) => `  ${file}`)
    .join('\n');
}

try {
  const options = readOptions();
  if (!options.list) demandLock(new Repository(options.project));
  const { added, extended, kept } = writeFiles(options.project, planFiles(forTheProject(options)), options.list);
  console.log(
    `${options.list ? 'Would add' : 'Added'} ${added.length} files${options.list ? `:\n${shortList(added)}` : ''}\n${options.list ? 'Would add lines to' : 'Added lines to'}: ${extended.join(', ') || 'nothing'}`,
  );
  console.log(dashboardNote(options));
  const elsewhere = settingsElsewhere(options);
  if (elsewhere.length > 0) {
    console.log(
      `\nThe project has its own settings for these tools, so ours were not added:\n${elsewhere.map(({ file, own }) => `  ${own} (instead of ${file})`).join('\n')}`,
    );
  }
  if (kept.length > 0) {
    console.log(
      `\nThese files already existed with other content and were not changed. Compare them with the templates and ask the user:\n${kept.map((file) => `  ${file}`).join('\n')}`,
    );
  }
  if (!options.list) {
    if (options.isCopy) ignoreInCopy(new Repository(options.project));
    if (isPersonal(options)) keepSandboxHere(options);
    const isThere = (file) => existsSync(resolve(options.project, file));
    addToList({
      project: options.project,
      folder: CHECKS,
      next: filesInChecks(isThere, options.tools),
      older: olderChecks(),
    });
    keepGuardsOutOfGit(new Repository(options.project));
    console.log(`\nNext, in this order:\n${nextSteps(options)}`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
