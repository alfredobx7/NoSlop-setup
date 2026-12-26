import { textOf } from './shape.mjs';

const FOLDER_LABELS = ['noslop-project', 'devcontainer.local_folder', 'com.docker.compose.project.working_dir'];
const OF_CHECKS = { label: 'noslop-sandbox', value: 'container' };
const OTHER_STATE = /^(?!(exited|created|dead)$)[a-z]+$/i;
const shownState = (state) => (OTHER_STATE.test(state) ? state[0].toUpperCase() + state.slice(1) : undefined);

export const containerOf = ({ name, labels, entry, made }) => ({
  name: textOf(name),
  isRunning: entry.State === 'running',
  state: shownState(textOf(entry.State)),
  image: textOf(entry.Image),
  folders: [textOf(FOLDER_LABELS.map((label) => labels[label]).find(Boolean))],
  isOfChecks: labels[OF_CHECKS.label] === OF_CHECKS.value,
  made,
});
