import { existsSync } from 'node:fs';
import { join } from 'node:path';

const SCRIPT = join('skills', 'noslop-setup', 'scripts', 'flow.mjs');

function scriptOf(project) {
  const found = [project.folder, project.home]
    .flatMap((folder) => ['.claude', '.agents'].map((agent) => join(folder, agent, SCRIPT)))
    .find((path) => existsSync(path));
  return found?.replaceAll('\\', '/');
}

export function howToTurnOn(project, name, agents) {
  const script = scriptOf(project);
  const used = agents.filter(({ isThere }) => isThere);
  const keys = (used.length > 0 ? used : agents).map(({ key }) => key).join(',');
  return script
    ? `Run node "${script}" hooks --on ${name} --agents ${keys} --answer "Turn it on"`
    : `Ask your agent to turn on the hook ${name} with noslop-setup`;
}
