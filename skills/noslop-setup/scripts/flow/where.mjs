import { existsSync } from 'node:fs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { start } from './change.mjs';
import { createDraft } from './draft.mjs';
import { firstBroken } from './proofs.mjs';
import { readOrForget, readSetup, saveSetup } from './record.mjs';
import { nextStep } from './steps.mjs';
import { problemWithHooks } from '../project-side/project-hooks.mjs';
import { forgetPlace, placeInUse, problemWithProject } from '../project-side/project-side.mjs';

const PLACES = {
  shared: `In the project, for everyone. The hooks, the sandbox and the reviewer are saved in files that git sends.
            Good for a team that wants the same rules. Everyone who opens the project gets your hooks.`,
  personal: `Only on this computer, and the agent works in the project folder as usual.
            The rules are kept in a locked folder outside the project. Only the code of the project reaches git.`,
  copy: `Only on this computer, in a separate folder. You open that folder and work with the agent there.
            No agent is guarded in the project folder. Its git hooks still stop code that was not approved, when the user chose them.`,
  both: `Only on this computer, and the agent may work in the project folder or in the separate folder.
            Both use the same locked rules, so the setup is done once.`,
};

export const whereQuestion = () =>
  [
    'Where should the environment be? Show the user all four, and wait for the answer:',
    '',
    ...Object.entries(PLACES).map(([name, text]) => `  ${name.padEnd(9)} ${text}`),
    '',
    'Recommend personal when others can see the project, because nothing of the user is sent to them.',
    'The checks are the same in every place. personal, copy and both never send anything of the environment to GitHub.',
    'With shared and an agent, main on GitHub must already have the folder checks/.',
    '',
    'Then: where --use <shared, personal, copy or both> --answer "<the exact answer of the user>"',
  ].join('\n');

function demandNoPlaceInUse(repository) {
  const copy = placeInUse(repository)?.copy;
  if (!copy || !existsSync(copy)) return;
  throw new Error(
    `This project already has a setup in ${copy}. Go on there with flow.mjs status, or start over with where --use <place> --again after a yes.`,
  );
}

function demandNothingStarted(repository, again) {
  const old = again ? readOrForget(repository) : readSetup(repository);
  if (old?.draft) throw new Error('This is a private copy. Choose the place in the original project.');
  if (old && nextStep(old) !== null && !again) {
    throw new Error(
      'A setup has already started here. Go on with flow.mjs status, or start over with where --use <place> --again after a yes.',
    );
  }
}

export function chooseWhere(repository, { use, answer, again, main }) {
  if (!Object.hasOwn(PLACES, use)) throw new Error('Choose shared, personal, copy or both with --use.');
  const words = answer?.trim();
  if (!words) throw new Error('Give the exact answer of the user with --answer.');
  const where = { use, words };
  if (use !== 'copy' || readOrForget(repository)?.draft) demandNothingStarted(repository, again);
  if (!again) demandNoPlaceInUse(repository);
  if (use !== 'shared') return createDraft(repository, { where });
  const placed = { ...start(repository, { again, main }), where };
  saveSetup(repository, placed);
  forgetPlace(repository);
  return placed;
}

function problemWithCopy(copy) {
  if (!existsSync(copy)) {
    return `The copy ${copy} is gone. Ask the user: make a new one with where --use both --again, or keep only the project with where --use personal --again.`;
  }
  const repository = new Repository(copy);
  const setup = readSetup(repository);
  if (!setup) return `The file setup.json is missing in ${copy}. Make a new copy with where --use both --again.`;
  const next = nextStep(setup);
  if (next) return `The project is done, but the copy is not. Go on in ${copy}, from the step ${next}.`;
  const broken = firstBroken(repository, setup, { isFinished: true });
  return broken ? `The copy ${copy} no longer holds, because of ${broken.name}. ${broken.problem}` : null;
}

export function brokenPlace(setup) {
  if (nextStep(setup) !== null) return null;
  const inCopy = setup.copy ? problemWithCopy(setup.copy) : null;
  if (inCopy) return { name: 'copy', problem: inCopy };
  const inProject = problemWithProject(setup);
  if (inProject) return { name: 'project', problem: inProject };
  const inHooks = problemWithHooks(setup);
  return inHooks ? { name: 'project', problem: inHooks } : null;
}
