import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { withFolder } from '../code-copy.mjs';
import { copyFiles } from '../files.mjs';
import { run } from '../process.mjs';
import { outputOf } from '../results.mjs';
import { SettingsError } from '../settings.mjs';
import { isRealFile } from './tar.mjs';

const LISTS_OF_PACKAGES =
  /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml|\.pnpmfile\.cjs|yarn\.lock|\.yarnrc\.yml|bun\.lockb?|\.npmrc|pyproject\.toml|uv\.lock|poetry\.lock|\.python-version|requirements[^/]*\.txt|requirements\/[^/]+\.txt)$|(^|\/)(patches|\.yarn\/(patches|plugins|releases))\//;
export const OUTSIDE_THE_PROJECT = dirname(process.execPath);
const MOST_LINES = 20;

const recipeFor = ({ image, setup, install }) =>
  [
    `FROM ${image}`,
    'ENTRYPOINT []',
    'LABEL noslop-sandbox=image',
    'USER root',
    'RUN mkdir -p /project /home/sandbox && chown 1000:1000 /project /home/sandbox',
    ...(setup ? [`RUN ${setup}`] : []),
    'ENV HOME=/home/sandbox COREPACK_ENABLE_DOWNLOAD_PROMPT=0 UV_NO_SYNC=1 pnpm_config_verify_deps_before_run=false',
    'ENV PATH=/project/.venv/bin:/home/sandbox/.local/bin:$PATH',
    'WORKDIR /project',
    'COPY --chown=1000:1000 lists /lists',
    'USER 1000:1000',
    'COPY --chown=1000:1000 project/ /project/',
    ...(install ? [`RUN ${install}`] : []),
    'RUN xargs -0 rm -f -- < /lists',
    '',
  ].join('\n');

const HOW_TO_CHANGE =
  'The user chose this sandbox, so nothing of the project runs outside it. To choose again, the user says so, and you run flow.mjs sandbox in the skill noslop-setup.';

export async function checkProgram({ program }) {
  const isDocker = program === 'docker';
  const args = ['info', ...(isDocker ? ['--format', '{{.OSType}}'] : [])];
  const { startError, exitCode, stdout } = await run(program, args, { folder: OUTSIDE_THE_PROJECT });
  if (startError) {
    throw new SettingsError(
      `${program} was not found. Install it, or open a new terminal if it was installed just now. ${HOW_TO_CHANGE}`,
    );
  }
  if (exitCode !== 0) {
    throw new SettingsError(
      `${program} is not running. Start it, such as Docker Desktop, and try again. ${HOW_TO_CHANGE}`,
    );
  }
  if (isDocker && stdout.trim() !== 'linux') {
    throw new SettingsError(`Docker runs Windows containers now. Switch it to Linux containers. ${HOW_TO_CHANGE}`);
  }
}

function nameFor(recipe, folder, lists) {
  const hash = createHash('sha256').update(recipe);
  for (const file of lists) {
    hash.update(`\0${file}\0`).update(readFileSync(join(folder, file)));
  }
  return `noslop-sandbox:${hash.digest('hex').slice(0, 24)}`;
}

export async function imageFor(sandbox, { folder, files }) {
  const lists = files.filter((file) => LISTS_OF_PACKAGES.test(file) && isRealFile(join(folder, file))).sort();
  const recipe = recipeFor(sandbox);
  const name = nameFor(recipe, folder, lists);
  const found = await run(sandbox.program, ['image', 'inspect', name], { folder: OUTSIDE_THE_PROJECT });
  if (found.exitCode === 0) {
    return name;
  }
  return withFolder(async (context) => {
    mkdirSync(join(context, 'project'));
    copyFiles(folder, join(context, 'project'), lists);
    writeFileSync(join(context, 'lists'), lists.join('\0'));
    writeFileSync(join(context, 'Dockerfile'), recipe);
    const built = await run(sandbox.program, ['build', '--tag', name, context], { folder: OUTSIDE_THE_PROJECT });
    if (built.exitCode !== 0) {
      const lines = outputOf(built).trim().split('\n').slice(-MOST_LINES).join('\n');
      throw new SettingsError(
        `The sandbox could not be made. Correct "sandbox" in checks/settings.json: "setup" runs as root, and "install" installs the packages.\n${lines}`,
      );
    }
    return name;
  });
}
