import { PersonalSettingsError, settingsWithPersonal } from '../personal-settings.mjs';
import { SETTINGS_FILE } from '../settings.mjs';
import { reviewerIn } from './reviewer-settings.mjs';
import { NotJudged } from './stop.mjs';

const ATTEMPTS = 3;
const MOST_ATTEMPTS = 10;
const BRANCH_ON_ORIGIN = /^origin\/(\w[\w./@+#-]*)$/;

function attemptsIn({ gatekeeper }) {
  const attempts = gatekeeper?.attempts ?? ATTEMPTS;
  if (!Number.isInteger(attempts) || attempts < 1 || attempts > MOST_ATTEMPTS) {
    throw new Error(`"attempts" in "gatekeeper" must be a whole number from 1 to ${MOST_ATTEMPTS}`);
  }
  return attempts;
}

function branchIn({ base }) {
  const [, branch] = BRANCH_ON_ORIGIN.exec(base) ?? [];
  if (!branch) {
    throw new Error('"base" must be a branch on origin, such as origin/main');
  }
  return branch;
}

export function readBaseSettings(repository, commit) {
  try {
    const settings = settingsWithPersonal(repository, repository.read(commit, SETTINGS_FILE));
    return { settings, baseBranch: branchIn(settings), attempts: attemptsIn(settings), reviewer: reviewerIn(settings) };
  } catch (error) {
    if (error instanceof PersonalSettingsError) {
      throw new NotJudged(`Nothing was judged: ${error.message} A person corrects it on this computer.`);
    }
    throw new NotJudged(
      `Nothing was judged: the gatekeeper cannot use ${SETTINGS_FILE} on the main branch of origin (${error.message}). A person corrects it there.`,
    );
  }
}
