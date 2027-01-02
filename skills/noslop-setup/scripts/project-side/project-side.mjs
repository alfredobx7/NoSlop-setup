import { existsSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeWhole } from '../../templates/shared/checks/files.mjs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { hookFiles } from '../agent-hooks.mjs';
import { hideFromGit } from '../hidden-files.mjs';
import { readTemplate } from '../project-files.mjs';
import { readToExtend, writeInside } from '../stay-inside.mjs';

const WORKS_IN_PROJECT = ['personal', 'both'];

const placeOf = ({ commonFolder }) => join(commonFolder, 'noslop', 'place.json');
const isInGit = (repository, file) => repository.tryGit('ls-files', '--error-unmatch', '--', file) !== null;

export const worksInProject = (setup) => WORKS_IN_PROJECT.includes(setup.where?.use) && Boolean(setup.draft);

export function placeInUse(project) {
  const file = placeOf(project);
  if (!existsSync(file)) return null;
  const place = readJson(file);
  if (place?.copy && place.where?.use) return place;
  throw new Error(
    `place.json is damaged: ${file}. Tell the user, and start over with: node flow.mjs where --use <place> --again`,
  );
}

export function whereItIs({ copy, where }) {
  return existsSync(copy)
    ? `The environment of this project is kept in ${copy}. Run flow.mjs status there. To start over, ask the user and run where --use <place> --again here.`
    : `The environment of this project was kept in ${copy}, and that folder is gone. Ask the user, and make a new one with where --use ${where.use} --again.`;
}

function filesFor(project, agents, copy) {
  const read = (file) => readToExtend(project.folder, file);
  const consent = { agents, hooks: [], agentMode: 'gatekeeper', choices: 'personal' };
  return hookFiles(consent, readTemplate, read, copy);
}

const changesFor = (project, agents, copy) =>
  filesFor(project, agents, copy)
    .filter(({ file }) => !isInGit(project, file))
    .map(({ file, change }) => {
      const before = readToExtend(project.folder, file);
      return { file, before, text: change(before) };
    });

const sharedInGit = (project, agents, copy) =>
  filesFor(project, agents, copy)
    .filter(({ file, isChosen }) => isChosen && isInGit(project, file))
    .map(({ file }) => file);

export function demandProjectSide(project, { agents }, { folder }) {
  if (agents.length === 0) {
    throw new Error(
      'Nothing was saved. This place guards the project folder for an agent, and the user chose none. Ask the user: run where --use copy --again or where --use shared --again in the project, or choose an agent.',
    );
  }
  const shared = sharedInGit(project, agents, folder);
  if (shared.length > 0) {
    throw new Error(
      `Nothing was changed. ${shared.join(' and ')} is in git, so everyone in the project shares it, and a local setup never changes it. Ask the user to take it out of git, or to run where --use copy --again in the project.`,
    );
  }
  changesFor(project, agents, folder);
}

export function savePlace(project, where, copy) {
  writeWhole(placeOf(project), `${JSON.stringify({ where, copy }, null, 2)}\n`);
}

export const forgetPlace = (project) => rmSync(placeOf(project), { force: true });

const setupOf = ({ commonFolder }) => join(commonFolder, 'noslop', 'setup.json');

const isConnected = (project, { draft, records: { consent } }) =>
  !existsSync(setupOf(project)) &&
  sharedInGit(project, consent.agents, draft.folder).length === 0 &&
  changesFor(project, consent.agents, draft.folder).every(({ before, text }) => before === text);

export function problemWithProject(setup) {
  if (!worksInProject(setup) || !existsSync(setup.draft.source)) return null;
  const project = new Repository(setup.draft.source);
  if (placeInUse(project)?.copy !== setup.draft.folder) {
    return `The project ${project.folder} uses another setup now, so this one is not in force there. Run flow.mjs status in the project.`;
  }
  return isConnected(project, setup)
    ? null
    : `The project ${project.folder} is not guarded and connected. Run flow.mjs status here, which does it again.`;
}

export function connectProject(project, setup) {
  if (placeInUse(project)?.copy !== setup.draft.folder || isConnected(project, setup)) return;
  const { consent } = setup.records;
  demandProjectSide(project, consent, setup.draft);
  const files = changesFor(project, consent.agents, setup.draft.folder);
  hideFromGit(
    project,
    files.map(({ file }) => file),
  );
  writeInside(project.folder, files);
  const earlier = setupOf(project);
  if (existsSync(earlier)) renameSync(earlier, `${earlier}.before-${Date.now()}`);
  console.log(
    `The project folder uses the environment now. Ask the user to close this chat and to start a new one in ${project.folder}. In Codex the user approves the hooks with /hooks first.`,
  );
}
