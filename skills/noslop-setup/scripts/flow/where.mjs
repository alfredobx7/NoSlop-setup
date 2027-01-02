import { existsSync } from 'node:fs';
import { Repository } from '../../templates/shared/checks/git.mjs';
import { readOrForget, start } from './change.mjs';
import { createDraft } from './draft.mjs';
import { firstBroken } from './proofs.mjs';
import { readSetup, saveSetup } from './record.mjs';
import { nextStep } from './steps.mjs';

const PLACES = {
  shared: `In the project, for everyone. The hooks, the sandbox and the reviewer are saved in files that git sends.
            Good for a team that wants the same rules. Everyone who opens the project gets your hooks.`,
  personal: `In the project, only on this computer. Git never sends your hooks, sandbox and reviewer.
            The folder checks/ and the rules in AGENTS.md are still files of the project. The hooks for the agents work in this folder, not in another worktree.`,
  copy: `In a separate copy on this computer. The project, its hooks and its remotes are not touched.
            You work in the copy. It does not protect the original folder. The copy follows main by itself: a new task starts from the newest code, and the rules stay the same.`,
  both: `In the project, only on this computer, and in a separate copy too.
            The questions are asked once. Each place is proven on its own, so it takes about twice as long.`,
};

export const whereQuestion = () =>
  [
    'Where should the environment be? Show the user all four, and wait for the answer:',
    '',
    ...Object.entries(PLACES).map(([name, text]) => `  ${name.padEnd(9)} ${text}`),
    '',
    'Recommend personal when others can see the project, because nothing of the user is sent to them.',
    'The checks are the same in every place.',
    'With the gatekeeper in the project, main on GitHub must already have the folder checks/. Otherwise recommend copy.',
    '',
    'Then: where --use <shared, personal, copy or both> --answer "<the exact answer of the user>"',
  ].join('\n');

function demandNothingStarted(repository, again) {
  const old = again ? readOrForget(repository) : readSetup(repository);
  if (old?.draft) throw new Error('This is a private copy. Choose the place in the original project.');
  if (old && nextStep(old) !== null && !again) {
    throw new Error(
      'A setup has already started here. Go on with flow.mjs status, or start over with where --use <place> --again after a yes.',
    );
  }
}

function saveWhere(repository, setup, more) {
  const placed = { ...setup, ...more };
  saveSetup(repository, placed);
  return placed;
}

export function chooseWhere(repository, { use, answer, again, main }) {
  if (!Object.hasOwn(PLACES, use)) throw new Error('Choose shared, personal, copy or both with --use.');
  const words = answer?.trim();
  if (!words) throw new Error('Give the exact answer of the user with --answer.');
  const where = { use, words };
  if (use !== 'copy' || readOrForget(repository)?.draft) demandNothingStarted(repository, again);
  const draft = ['copy', 'both'].includes(use) ? createDraft(repository) : null;
  if (draft) {
    const copied = saveWhere(new Repository(draft.draft.folder), draft, { where: { use: 'copy', words } });
    if (use === 'copy') return copied;
  }
  const started = start(repository, { again, main });
  return saveWhere(repository, started, { where, copy: draft?.draft.folder });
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

export function brokenCopy(setup) {
  const problem = setup.copy && nextStep(setup) === null ? problemWithCopy(setup.copy) : null;
  return problem ? { name: 'copy', problem } : null;
}
