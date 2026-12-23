import { isSplitProject } from '../../typescript.mjs';
import { ON } from '../rows.mjs';

const BY_HAND = 'Runs only when someone starts node checks/check.mjs';

const isOn = ({ noslop }, hook) => noslop().some(({ name, state }) => name === hook && state === ON);

function sentence(context, moments) {
  const found = Object.entries(moments)
    .filter(([hook]) => isOn(context, hook))
    .map(([, moment]) => moment);
  return found.length > 0 ? `Runs ${found.join(' and ')}` : BY_HAND;
}

const FOR_A_PUSH = { 'check-push': 'in the check that every push needs' };

export const whenCommandsRun = (context) => sentence(context, FOR_A_PUSH);

export const whenToolsRun = (context, check) =>
  check === 'typescript' && isSplitProject(context.project.folder)
    ? whenCommandsRun(context)
    : sentence(context, { 'check-commit': 'at every commit', ...FOR_A_PUSH });
