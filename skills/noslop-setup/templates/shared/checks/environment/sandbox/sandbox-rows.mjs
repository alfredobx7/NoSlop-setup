import { SETTINGS_FILE } from '../../settings.mjs';
import { detail, group, nothing, OFF, ON, PROBLEM, row, UNKNOWN } from '../rows.mjs';

const PROGRAMS = {
  docker: { title: 'Docker', engine: 'dockerEngine' },
  podman: { title: 'Podman', engine: 'podmanEngine' },
};
const FILES = [
  {
    pattern:
      /^(?!.*\.(dockerignore|md)$)(.*\/)?((Dockerfile|Containerfile)(\.[^/]+)?|[^/]+\.(Dockerfile|Containerfile))$/i,
    about: 'How a container is built',
  },
  { pattern: /(^|\/)(docker-)?compose(\.[^/]+)?\.ya?ml$/i, about: 'Starts one or several containers together' },
  { pattern: /(^|\/)\.devcontainer(\/([^/]+\/)?devcontainer)?\.json$/, about: 'A container to write the code in' },
];

const INSTALLED_AND_RUNNING = 'Installed and running';
const WINDOWS_CONTAINERS = /^windows\//;

function statusOf(name, programs) {
  const program = programs[name];
  const engine = programs[PROGRAMS[name].engine];
  if (program.isMissing) {
    return { state: OFF, text: 'Not installed on this computer' };
  }
  if (!program.version) {
    return { state: UNKNOWN, text: program.problem };
  }
  if (WINDOWS_CONTAINERS.test(engine.answer)) {
    return { state: OFF, text: 'It runs Windows containers now. The sandbox needs Linux containers' };
  }
  if (engine.isTooSlow) {
    return { state: UNKNOWN, text: `Installed, but not known if it is running. ${engine.problem}` };
  }
  return engine.version
    ? { state: ON, text: INSTALLED_AND_RUNNING }
    : { state: OFF, text: `Installed, but not running. ${engine.problem}` };
}

function sandboxRow({ settings, programs }) {
  const { settings: known, isThere, problem } = settings();
  if (!known && isThere) {
    return row('Not known', UNKNOWN, { summary: problem, source: SETTINGS_FILE });
  }
  if (!known?.sandbox) {
    return nothing(
      'No sandbox',
      known
        ? 'The build and the tests run directly on this computer. Ask the agent to change the sandbox if you want them closed off'
        : `This project has no ${SETTINGS_FILE}, so the NoSlop checks are not set up`,
      SETTINGS_FILE,
    );
  }
  const { program, image, setup, install } = known.sandbox;
  const { state, text } = statusOf(program, programs);
  const chosen = `The build, the tests and the own checks run closed off, in ${image}`;
  return row(PROGRAMS[program].title, state === OFF ? PROBLEM : state, {
    summary: { [ON]: chosen, [UNKNOWN]: `${chosen}. ${text}`, [OFF]: `The checks stop until this is solved. ${text}` }[
      state
    ],
    source: SETTINGS_FILE,
    details: [
      detail('Image', image),
      detail('Prepared with', setup ?? 'Nothing'),
      detail('Packages are installed with', install ?? 'Nothing'),
      detail('What is closed off', 'No network, no rights on the computer, and only a copy of the code'),
    ],
  });
}

const programRow = (programs) => (name) => {
  const { state, text } = statusOf(name, programs);
  return row(PROGRAMS[name].title, state, {
    version: programs[name].version ?? null,
    summary: text,
    source: programs[PROGRAMS[name].engine].asked,
  });
};

function fileRows(project) {
  const found = project.files().flatMap((file) => {
    const kind = FILES.find(({ pattern }) => pattern.test(file));
    return kind ? [row(file, ON, { summary: kind.about, source: file })] : [];
  });
  return found.length > 0
    ? found
    : [nothing('No container files', 'There is no Dockerfile, compose file or dev container in the project')];
}

export const sandboxGroups = (context) => [
  group('Sandbox of the checks', `what is chosen in ${SETTINGS_FILE}`, () => [sandboxRow(context)]),
  group('Programs that can run a sandbox', 'what is installed on this computer', () =>
    Object.keys(PROGRAMS).map(programRow(context.programs)),
  ),
  group('Container files in the project', 'files that build or start containers', () => fileRows(context.project)),
];
